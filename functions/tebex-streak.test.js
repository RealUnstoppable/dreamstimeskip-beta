const crypto = require("crypto");

process.env.STRIPE_SECRET = "sk_test_mock";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_mock";
process.env.MINECRAFT_SERVER_API_KEY = "test-mc-server-key-2026";
process.env.TEBEX_WEBHOOK_SECRET = "tebex-webhook-secret-test";

const mockUsersStore = {};
const mockLinksStore = {};
const mockStreaksStore = {};
const mockOrdersStore = {};
const mockRewardTxs = [];

function mockMakeDocRef(storeMap, docId) {
  return {
    get: jest.fn(async () => ({
      exists: Boolean(storeMap[docId]),
      data: () => storeMap[docId]
    })),
    set: jest.fn(async (data, opts) => {
      storeMap[docId] = opts?.merge ? { ...(storeMap[docId] || {}), ...data } : { ...data };
    }),
    update: jest.fn(async (data) => {
      storeMap[docId] = { ...(storeMap[docId] || {}), ...data };
    })
  };
}

jest.mock("firebase-admin", () => {
  const collectionMock = jest.fn((name) => {
    if (name === "users") {
      return { doc: (id) => mockMakeDocRef(mockUsersStore, id) };
    }
    if (name === "minecraft_links") {
      return { doc: (id) => mockMakeDocRef(mockLinksStore, id) };
    }
    if (name === "minecraft_login_streaks") {
      return { doc: (id) => mockMakeDocRef(mockStreaksStore, id) };
    }
    if (name === "tebex_orders") {
      return { doc: (id) => mockMakeDocRef(mockOrdersStore, id) };
    }
    if (name === "reward_transactions") {
      return {
        doc: () => ({
          _id: `tx_${mockRewardTxs.length + 1}`
        })
      };
    }
    return {
      doc: (id) => mockMakeDocRef({}, id || "default"),
      where: jest.fn(() => ({ limit: jest.fn(() => ({ get: jest.fn(async () => ({ docs: [] })) })) }))
    };
  });

  const firestoreObj = {
    collection: collectionMock,
    runTransaction: jest.fn(async (cb) => {
      const tx = {
        get: async (ref) => ref.get(),
        set: (ref, data, opts) => {
          if (ref._id) {
            mockRewardTxs.push({ id: ref._id, ...data });
            return;
          }
          ref.set(data, opts);
        }
      };
      return cb(tx);
    })
  };

  return {
    initializeApp: jest.fn(),
    auth: jest.fn(() => ({ verifyIdToken: jest.fn() })),
    firestore: Object.assign(jest.fn(() => firestoreObj), {
      FieldValue: {
        serverTimestamp: jest.fn(() => "SERVER_TS")
      }
    })
  };
});

jest.mock("stripe", () => jest.fn(() => ({ checkout: { sessions: { create: jest.fn() } } })));
jest.mock("firebase-functions/v2/https", () => ({
  onRequest: jest.fn((optsOrCb, maybeCb) => (typeof optsOrCb === "function" ? optsOrCb : maybeCb))
}));
jest.mock("firebase-functions/v2/firestore", () => ({
  onDocumentUpdated: jest.fn(),
  onDocumentCreated: jest.fn()
}));

const {
  createTebexCheckout,
  tebexWebhook,
  recordMinecraftLogin,
  getMinecraftLoginStreak
} = require("./index.js");

function mockReq(overrides = {}) {
  return { method: "POST", headers: {}, body: {}, query: {}, ...overrides };
}

function mockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    setHeader: jest.fn((k, v) => { res.headers[k] = v; }),
    getHeader: jest.fn((k) => res.headers[k]),
    status: jest.fn((code) => { res.statusCode = code; return res; }),
    json: jest.fn((payload) => { res.body = payload; return res; }),
    send: jest.fn((payload) => { res.body = payload; return res; })
  };
  return res;
}

describe("Cloud Functions: Tebex & Live Minecraft Login Streak", () => {
  beforeEach(() => {
    Object.keys(mockUsersStore).forEach((k) => delete mockUsersStore[k]);
    Object.keys(mockLinksStore).forEach((k) => delete mockLinksStore[k]);
    Object.keys(mockStreaksStore).forEach((k) => delete mockStreaksStore[k]);
    Object.keys(mockOrdersStore).forEach((k) => delete mockOrdersStore[k]);
    mockRewardTxs.length = 0;
  });

  test("createTebexCheckout builds hosted package URL with validated IGN", async () => {
    const req = mockReq({ body: { packageSlug: "champion", ign: "Alex_OG" } });
    const res = mockRes();
    await new Promise((resolve) => {
      res.json.mockImplementation((p) => { res.body = p; resolve(); });
      createTebexCheckout(req, res);
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.mode).toBe("hosted");
    expect(res.body.url).toBe("https://dreamstimeskip.tebex.io/package/champion?ign=Alex_OG");
  });

  test("tebexWebhook validates HMAC-SHA256 signature and records completed order for linked player", async () => {
    mockLinksStore["alex_og"] = { uid: "user_alex", minecraftUsername: "Alex_OG" };
    mockUsersStore["user_alex"] = { pointsBalance: 100 };

    const eventPayload = {
      id: "evt_1",
      type: "payment.completed",
      subject: {
        transaction_id: "tbx_tx_99",
        customer: { username: { username: "Alex_OG" } },
        price: { amount: 24.99, currency: "USD" },
        products: [{ name: "Champion Rank" }]
      }
    };
    const rawStr = JSON.stringify(eventPayload);
    const bodyHash = crypto.createHash("sha256").update(rawStr).digest("hex");
    const validSig = crypto.createHmac("sha256", process.env.TEBEX_WEBHOOK_SECRET).update(bodyHash).digest("hex");

    const req = mockReq({
      headers: { "x-signature": validSig },
      body: eventPayload,
      rawBody: Buffer.from(rawStr, "utf8")
    });
    const res = mockRes();
    await new Promise((resolve) => {
      res.json.mockImplementation((p) => { res.body = p; resolve(); });
      tebexWebhook(req, res);
    });

    expect(res.statusCode).toBe(200);
    expect(mockOrdersStore["tbx_tx_99"].minecraftUsername).toBe("Alex_OG");
    expect(mockUsersStore["user_alex"].pointsBalance).toBe(349); // 100 + floor(24.99 * 10)
    expect(mockUsersStore["user_alex"].tebexLastTransactionId).toBe("tbx_tx_99");
  });

  test("recordMinecraftLogin updates consecutive login streaks, syncs linked user, and returns via getMinecraftLoginStreak", async () => {
    mockLinksStore["steve_og"] = { uid: "uid_steve", minecraftUsername: "Steve_OG" };
    mockUsersStore["uid_steve"] = { pointsBalance: 50, membershipLevel: "free" };

    // Day 1 login on Dec 3 (2X Holiday active)
    const req1 = mockReq({
      headers: { "x-mc-server-key": "test-mc-server-key-2026" },
      body: { ign: "Steve_OG", loginDate: "2026-12-03" }
    });
    const res1 = mockRes();
    await new Promise((resolve) => {
      res1.json.mockImplementation((p) => { res1.body = p; resolve(); });
      recordMinecraftLogin(req1, res1);
    });

    expect(res1.statusCode).toBe(200);
    expect(res1.body.currentStreak).toBe(1);
    expect(res1.body.isHoliday2x).toBe(true);
    expect(res1.body.pointsAwarded).toBe(40);
    expect(res1.body.commands).toEqual(["give Steve_OG minecraft:iron_ingot 10"]);
    expect(mockUsersStore["uid_steve"].pointsBalance).toBe(90);

    // Day 2 consecutive login on Dec 4
    const req2 = mockReq({
      headers: { "x-mc-server-key": "test-mc-server-key-2026" },
      body: { ign: "Steve_OG", loginDate: "2026-12-04" }
    });
    const res2 = mockRes();
    await new Promise((resolve) => {
      res2.json.mockImplementation((p) => { res2.body = p; resolve(); });
      recordMinecraftLogin(req2, res2);
    });

    expect(res2.statusCode).toBe(200);
    expect(res2.body.currentStreak).toBe(2);
    expect(res2.body.pointsAwarded).toBe(50); // 25 * 2x

    // Query streak via GET endpoint
    const reqGet = mockReq({
      method: "GET",
      query: { ign: "Steve_OG" }
    });
    const resGet = mockRes();
    await new Promise((resolve) => {
      resGet.json.mockImplementation((p) => { resGet.body = p; resolve(); });
      getMinecraftLoginStreak(reqGet, resGet);
    });

    expect(resGet.statusCode).toBe(200);
    expect(resGet.body.ign).toBe("Steve_OG");
    expect(resGet.body.linked).toBe(true);
    expect(resGet.body.currentStreak).toBe(2);
    expect(resGet.body.totalLogins).toBe(2);
  });
});
