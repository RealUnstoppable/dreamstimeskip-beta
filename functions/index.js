const { onRequest } = require("firebase-functions/v2/https");
const functions = require("firebase-functions/v1");
const {onDocumentUpdated} = require("firebase-functions/v2/firestore");
const {AggregateField} = require("firebase-admin/firestore");
const admin = require("firebase-admin");
const cors = require("cors")({origin: true});

admin.initializeApp();

// Fallback "placeholder" string to stop Firebase Analyzer from
// crashing during deployment
const stripeKey = process.env.STRIPE_SECRET || process.env.STRIPE_SECRET_KEY;
if (!stripeKey) {
  console.warn("Manager info: STRIPE_SECRET or STRIPE_SECRET_KEY environment variable is missing.");
}
const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

async function authenticateRequest(req, res, adminInstance = admin) {
  if (req.method === "OPTIONS") {
    res.status(204).send("");
    return null;
  }
  if (req.method !== "POST") {
    res.status(405).send("Method Not Allowed");
    return null;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).send("Unauthorized");
    return null;
  }

  const token = authHeader.split("Bearer ")[1];
  try {
    return await adminInstance.auth().verifyIdToken(token);
  } catch (err) {
    console.error("Manager info: Auth Error:", err);
    res.status(401).send("Unauthorized");
    return null;
  }
}
const stripe = stripeKey ? require("stripe")(stripeKey) : null;

// 🛡️ Shared Utils
function getUserDocRef(uid) {
  return admin.firestore().collection("users").doc(uid);
}


// 🔹 Create Checkout Session

// 🛡️ Admin Action Proxy
exports.adminAction = onRequest((req, res) => {
  cors(req, res, async () => {
    const decodedToken = await authenticateRequest(req, res, admin);
    if (!decodedToken) return;


    try {
      const adminDoc = await getUserDocRef(decodedToken.uid).get();
      if (!adminDoc.exists || !adminDoc.data().isAdmin) {
        return res.status(403).send("Forbidden: Admins only");
      }

      if (JSON.stringify(req.body).length > 15000) {
        return res.status(413).send("Payload too large");
      }

      const {action, collection, docId, data} = req.body;
      if (!action || !collection || !docId) {
        return res.status(400).send("Missing required fields");
      }

      if (typeof docId !== "string" || typeof collection !== "string") {
        return res.status(400).send("Invalid parameter types");
      }

      // Allowed collections for admin actions via this endpoint
      const allowedCollections = ["users", "bookings", "quotes", "feature_requests", "support_tickets", "promo_codes", "products"];
      if (!allowedCollections.includes(collection)) {
        return res.status(400).send("Invalid collection");
      }

      const db = admin.firestore();

      // Special action: Sync or list products with Stripe & Firestore
      if (action === "sync_stripe_products" || action === "list_stripe_products") {
        const defaultStoreProducts = [
          { id: "unstoppable-hoodie", name: "Unstoppable Hoodie", price: 59.99, originalPrice: 80.99, salePrice: 60.74, description: "Heavyweight 400 GSM black fleece hoodie with embroidered brand crest and double-lined hood.", imageUrl: "/images/UnstoppableHoodieModel300x300.png", category: "apparel", sourceSite: "unstoppable" },
          { id: "dts-model-tee", name: "DTS Model Tee", price: 24.99, originalPrice: 33.74, salePrice: 25.30, description: "100% combed ring-spun cotton tee with screenprinted Dreams TimeSkip character graphics.", imageUrl: "/images/dreams-lobby.jpg", category: "apparel", sourceSite: "dreamstimeskip" },
          { id: "harmonytunes-shirt", name: "HarmonyTunes Cap", price: 24.99, originalPrice: 33.74, salePrice: 25.30, description: "Low-profile 6-panel unstructured black cotton cap with embroidered soundwave emblem and adjustable brass strap.", imageUrl: "/images/medixly-logo.png", category: "accessories", sourceSite: "harmonytunes" },
          { id: "unstoppable-mousepad", name: "Unstoppable Mousepad", price: 19.99, originalPrice: 26.99, salePrice: 20.24, description: "Micro-weave gaming desk mat with precision anti-fray stitched borders and non-slip rubber backing.", imageUrl: "/images/MugAllBrands300x300.png", category: "accessories", sourceSite: "unstoppable" },
          { id: "dts-ceramic-mug", name: "Unstoppable Ceramic Mug", price: 14.99, originalPrice: 20.24, salePrice: 15.18, description: "11oz matte black ceramic coffee mug with heat-set brand insignia. Dishwasher safe.", imageUrl: "/images/MugAllBrands300x300.png", category: "accessories", sourceSite: "dreamstimeskip" },
          { id: "harmonytunes-vinyl", name: "HarmonyTunes Vinyl LP", price: 34.99, originalPrice: 47.24, salePrice: 35.43, description: "180g heavyweight collector's vinyl pressed on black wax with full-color gatefold artwork.", imageUrl: "/images/legacy_cover.jpg", category: "music", sourceSite: "harmonytunes" },
          { id: "isabel-larosa-poster", name: "Isabel LaRosa Art Print", price: 19.99, originalPrice: 26.99, salePrice: 20.24, description: "Official 18x24 archival exhibition print on 300 GSM metallic pearl paper.", imageUrl: "/images/isabel_larosa_cover.jpg", category: "art", sourceSite: "harmonytunes" },
          { id: "un250-heritage-tee", name: "UN 250 Heritage Special Tee", price: 29.99, originalPrice: 40.49, salePrice: 30.36, description: "Heavyweight vintage-wash cotton tee with woven USA flag emblem and distressed hem tag.", imageUrl: "/images/un250-flag.png", category: "apparel", sourceSite: "unstoppable" },
          { id: "dts-membership-premium", name: "Dreams TimeSkip Premium Membership", price: 10.86, originalPrice: 14.49, salePrice: 10.86, description: "Full themes access, 25% merch store discount, exclusive badge, Discord roles & monthly loot boxes", category: "membership", sourceSite: "dreamstimeskip" },
          { id: "dts-membership-ultimate", name: "Dreams TimeSkip Ultimate Membership", price: 14.13, originalPrice: 18.84, salePrice: 14.13, description: "Ad-free experience, custom theme creator, supporter status & badge, 8 mystery boxes/month", category: "membership", sourceSite: "dreamstimeskip" },
        ];

        const syncedProducts = [];
        for (const item of defaultStoreProducts) {
          const pDoc = await db.collection("products").doc(item.id).get();
          if (!pDoc.exists) {
            let stripeProductId = null;
            let stripePriceId = null;
            if (stripe) {
              try {
                const sprod = await stripe.products.create({
                  name: item.name,
                  description: item.description,
                  metadata: { productId: item.id, sourceSite: item.sourceSite },
                });
                const sprice = await stripe.prices.create({
                  product: sprod.id,
                  unit_amount: Math.round(item.price * 100),
                  currency: "usd",
                });
                stripeProductId = sprod.id;
                stripePriceId = sprice.id;
              } catch (sErr) {
                console.warn("Notice: Stripe product sync notice: [" + sErr.message + "]");
              }
            }

            const pRecord = {
              ...item,
              active: true,
              stripeProductId,
              stripePriceId,
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            };
            await db.collection("products").doc(item.id).set(pRecord);
            syncedProducts.push({ id: item.id, ...pRecord });
          } else {
            syncedProducts.push({ id: item.id, ...pDoc.data() });
          }
        }
        return res.status(200).json({ success: true, count: syncedProducts.length, products: syncedProducts });
      }

      // Special action: Sync or list promo codes implemented from Stripe
      if (action === "sync_stripe_promo_codes" || action === "list_stripe_promo_codes") {
        const syncedCodes = [];
        if (stripe) {
          try {
            const stripePromos = await stripe.promotionCodes.list({
              limit: 100,
              expand: ["data.coupon"],
            });
            for (const item of stripePromos.data) {
              const code = (item.code || "").toUpperCase();
              const discount = item.coupon && item.coupon.percent_off ?
                item.coupon.percent_off :
                (item.coupon && item.coupon.amount_off ? item.coupon.amount_off / 100 : 0);
              const promoRecord = {
                discount,
                active: Boolean(item.active),
                source: "stripe",
                stripePromoId: item.id,
                stripeCouponId: item.coupon ? item.coupon.id : null,
                timesRedeemed: item.times_redeemed || 0,
                duration: item.coupon ? item.coupon.duration : "forever",
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              };
              await db.collection("promo_codes").doc(code).set(promoRecord, {merge: true});
              syncedCodes.push({code, ...promoRecord});
            }
          } catch (stripeErr) {
            console.warn("Manager info: Stripe promotionCodes list notice: [" + stripeErr.message + "]");
          }
        }

        // Seed default implemented Stripe promo codes if not already present
        const defaultStripeCodes = [
          {code: "BLACKFRIDAY25", discount: 25, active: true, source: "stripe", description: "Black Friday Storewide Sale (25% Off)"},
          {code: "CYBERMONDAY30", discount: 30, active: true, source: "stripe", description: "Cyber Monday Flash Sale (Starts 12 PM EST — 30% Off)"},
          {code: "HOLIDAY15", discount: 15, active: true, source: "stripe", description: "12 Days of Christmas Teaser Early-Bird (15% Off)"},
          {code: "12DAYS25", discount: 25, active: true, source: "stripe", description: "12 Days of Christmas Storewide Pass (25% Off)"},
          {code: "TEST10", discount: 10, active: true, source: "stripe", description: "Stripe Test Card Promo (10% Off)"},
          {code: "DTS10", discount: 10, active: true, source: "stripe", description: "Dreams TimeSkip Community Promo (10% Off)"},
          {code: "SUMMER20", discount: 20, active: true, source: "stripe", description: "Seasonal Archive Promo (20% Off)"},
          {code: "UNSTOPPABLE", discount: 15, active: true, source: "stripe", description: "Unstoppable Member Promo (15% Off)"},
        ];

        for (const def of defaultStripeCodes) {
          const docSnap = await db.collection("promo_codes").doc(def.code).get();
          if (!docSnap.exists) {
            const defData = {
              discount: def.discount,
              active: def.active,
              source: def.source,
              description: def.description,
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            };
            await db.collection("promo_codes").doc(def.code).set(defData);
            syncedCodes.push({code: def.code, ...defData});
          }
        }

        return res.status(200).json({success: true, count: syncedCodes.length, promoCodes: syncedCodes});
      }

      const docRef = db.collection(collection).doc(docId);

      if (action === "update") {
        if (typeof data !== "object" || data === null) {
          return res.status(400).send("Invalid update data");
        }
        if (data.createdAt === "SERVER_TIMESTAMP") {
          data.createdAt = admin.firestore.FieldValue.serverTimestamp();
        }
        if (data.updatedAt === "SERVER_TIMESTAMP") {
          data.updatedAt = admin.firestore.FieldValue.serverTimestamp();
        }

        // If updating a promo code with Stripe integration
        if (collection === "promo_codes" && stripe && data.active !== undefined) {
          try {
            const existing = await docRef.get();
            const existingData = existing.exists ? existing.data() : {};
            if (existingData.stripePromoId) {
              await stripe.promotionCodes.update(existingData.stripePromoId, {active: data.active});
            }
          } catch (stripeErr) {
            console.warn("Notice: Stripe promo status update warning: [" + stripeErr.message + "]");
          }
        }

        await docRef.set(data, { merge: true });
      } else if (action === "create") {
        if (typeof data !== "object" || data === null) {
          return res.status(400).send("Invalid create data");
        }
        if (data.createdAt === 'SERVER_TIMESTAMP') {
          data.createdAt = admin.firestore.FieldValue.serverTimestamp();
        }
        if (data.updatedAt === "SERVER_TIMESTAMP") {
          data.updatedAt = admin.firestore.FieldValue.serverTimestamp();
        }

        // If creating promo code and Stripe is configured, create coupon & promotion code in Stripe
        if (collection === "promo_codes" && stripe && data.source !== "firestore_only") {
          try {
            const coupon = await stripe.coupons.create({
              percent_off: Number(data.discount),
              duration: data.duration || "forever",
              name: `${data.discount}% Off (${docId})`,
            });
            const promo = await stripe.promotionCodes.create({
              coupon: coupon.id,
              code: docId,
            });
            data.stripeCouponId = coupon.id;
            data.stripePromoId = promo.id;
            data.source = "stripe";
          } catch (stripeErr) {
            console.warn("Notice: Stripe promo creation failed, saving to Firestore: [" + stripeErr.message + "]");
            if (!data.source) data.source = "stripe";
          }
        } else if (collection === "promo_codes" && !data.source) {
          data.source = "stripe";
        }

        await docRef.set(data);
      } else if (action === "delete") {
        if (collection === "promo_codes" && stripe) {
          try {
            const existing = await docRef.get();
            if (existing.exists && existing.data().stripeCouponId) {
              await stripe.coupons.del(existing.data().stripeCouponId);
            }
          } catch (stripeErr) {
            console.warn("Notice: Stripe coupon delete notice: [" + stripeErr.message + "]");
          }
        }
        await docRef.delete();
      } else {
        return res.status(400).send("Invalid action");
      }

      res.status(200).json({success: true});
    } catch (err) {
      console.error("Manager info: Admin Action Error: [" + err.message + "]");
      res.status(500).json({error: err.message});
    }
  });
});

// 📦 Create / Sync Product (Unstoppable Store Architecture)
exports.createProduct = onRequest((req, res) => {
  cors(req, res, async () => {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method Not Allowed" });
    }

    // 1. Verify Secret API Key from other sites or admin token
    const apiKey = req.headers["x-unstoppable-api-key"];
    const configuredKey = process.env.STORE_API_KEY || "unstoppable-store-secret-2026";
    let isAuthorized = Boolean(apiKey && apiKey === configuredKey);

    if (!isAuthorized) {
      // Check Bearer token for admin authorization
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith("Bearer ")) {
        try {
          const token = authHeader.split("Bearer ")[1];
          const decoded = await admin.auth().verifyIdToken(token);
          const userDoc = await getUserDocRef(decoded.uid).get();
          if (userDoc.exists && userDoc.data().isAdmin) {
            isAuthorized = true;
          }
        } catch (_) {}
      }
    }

    if (!isAuthorized) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const {
      id,
      name,
      price,
      originalPrice,
      salePrice,
      description,
      imageUrl,
      extraImages,
      category,
      sourceSite,
      active = true,
      stripePriceId,
      stripeProductId,
    } = req.body || {};

    if (!id || !name || price == null) {
      return res.status(400).json({ error: "Missing required fields (id, name, price)" });
    }

    try {
      const db = admin.firestore();
      const productRef = db.collection("products").doc(id);

      // Optional Stripe product sync if stripe is initialized and no priceId given
      let resolvedStripePriceId = stripePriceId || null;
      let resolvedStripeProductId = stripeProductId || null;

      if (stripe && !resolvedStripePriceId) {
        try {
          const stripeProd = await stripe.products.create({
            name: name,
            description: description || undefined,
            images: (imageUrl && imageUrl.startsWith("http")) ? [imageUrl] : undefined,
            metadata: { productId: id, sourceSite: sourceSite || "external" },
          });
          const stripePrice = await stripe.prices.create({
            product: stripeProd.id,
            unit_amount: Math.round(Number(price) * 100),
            currency: "usd",
          });
          resolvedStripeProductId = stripeProd.id;
          resolvedStripePriceId = stripePrice.id;
        } catch (sErr) {
          console.warn("Notice: Stripe product creation notice: [" + sErr.message + "]");
        }
      }

      const numPrice = Number(price);
      const productRecord = {
        id,
        name,
        price: numPrice,
        originalPrice: originalPrice != null ? Number(originalPrice) : Number((numPrice * 1.35).toFixed(2)),
        salePrice: salePrice != null ? Number(salePrice) : Number(price),
        description: description || "",
        imageUrl: imageUrl || "",
        extraImages: Array.isArray(extraImages) ? extraImages : (imageUrl ? [imageUrl] : []),
        category: category || "general",
        sourceSite: sourceSite || "external",
        active: active !== false,
        stripeProductId: resolvedStripeProductId,
        stripePriceId: resolvedStripePriceId,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      await productRef.set(productRecord, { merge: true });
      return res.status(200).json({ success: true, productId: id, product: productRecord });
    } catch (error) {
      console.error("Manager info: createProduct error: [" + error.message + "]");
      return res.status(500).json({ error: error.message });
    }
  });
});

// Authoritative Stripe Product & Price Catalog Mapping
const STRIPE_CATALOG_PRICES = {
  // Merchandise (One-Time)
  'unstoppable-hoodie': {
    test: 'price_1UVuf2Bp2C5GdKaKQIFlTxWS',
    live: 'price_1UW1JXBmfNp1AIykVW0NRe5A'
  },
  'dts-model-tee': {
    test: 'price_1UVuf8Bp2C5GdKaKbDbKL49h',
    live: 'price_1UW1JaBmfNp1AIykrrtfOtPN'
  },
  'harmonytunes-shirt': {
    test: 'price_1UW1FABp2C5GdKaKi3LT0P3i',
    live: 'price_1UW1JdBmfNp1AIykpYOfCE5c'
  },
  'unstoppable-mousepad': {
    test: 'price_1UW1FBBp2C5GdKaKAV7XbGGN',
    live: 'price_1UW1JhBmfNp1AIykli2Bt3Mu'
  },
  'dts-ceramic-mug': {
    test: 'price_1UW1FDBp2C5GdKaKAHEQRyHd',
    live: 'price_1UW1JmBmfNp1AIykLOO13VkG'
  },
  'harmonytunes-vinyl': {
    test: 'price_1UW1FEBp2C5GdKaKuqKUX0Uf',
    live: 'price_1UW1MuBmfNp1AIykS4enpssw'
  },
  'isabel-larosa-poster': {
    test: 'price_1UW1FGBp2C5GdKaK1VCn8EKP',
    live: 'price_1UW1MyBmfNp1AIykaZj4zktC'
  },
  'un250-heritage-tee': {
    test: 'price_1UW1FHBp2C5GdKaK9zrsWTyL',
    live: 'price_1UW1N4BmfNp1AIykMgSpSTev'
  },
  // Memberships (Recurring Monthly)
  'dts-membership-premium': {
    test: 'price_1UW1GaBp2C5GdKaKPXdGnGFq',
    live: 'price_1UW1NBBmfNp1AIyk1eR6xFyQ'
  },
  'dts-membership-ultimate': {
    test: 'price_1UW1GcBp2C5GdKaKm5lG0dzc',
    live: 'price_1UW1NEBmfNp1AIyknbvhS9fC'
  },
  'medixly-membership-premium': {
    test: 'price_1UW1GdBp2C5GdKaKk6tNF74b',
    live: 'price_1UW1NIBmfNp1AIykNrX2wMsy'
  },
  'medixly-membership-ultra': {
    test: 'price_1UW1GeBp2C5GdKaK0RIeiioY',
    live: 'price_1UW1NNBmfNp1AIyk5zIh9Srz'
  }
};

function getCatalogPriceId(productId, isLiveMode) {
  const item = STRIPE_CATALOG_PRICES[productId];
  if (!item) return null;
  return isLiveMode ? item.live : item.test;
}

function getSeasonalPromoDiscountPercentServer(rawCode, now = new Date()) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return 0;

  // Resolve current EST (UTC-5) calendar year and milestone boundaries
  const est = new Date(now.getTime() - 5 * 3600 * 1000);
  const year = est.getUTCFullYear();
  const nov1Day = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const thanksgivingDay = 1 + ((4 - nov1Day + 7) % 7) + 21;

  const bfStart = Date.UTC(year, 10, thanksgivingDay + 1, 5, 0, 0);
  const cmStart = Date.UTC(year, 10, thanksgivingDay + 4, 17, 0, 0); // 12:00 PM EST
  const cmEnd = Date.UTC(year, 10, thanksgivingDay + 5, 5, 0, 0);   // Midnight EST
  const xmasStart = Date.UTC(year, 11, 14, 5, 0, 0);
  const xmasEnd = Date.UTC(year, 11, 26, 5, 0, 0);
  const nowMs = now.getTime();

  if (code === "BLACKFRIDAY25" && nowMs >= bfStart && nowMs < cmStart) return 25;
  if ((code === "CYBERMONDAY30" || code === "CYBER30") && nowMs >= cmStart && nowMs < cmEnd) return 30;
  if (code === "HOLIDAY15" && nowMs >= cmEnd && nowMs < xmasEnd) return 15;
  if (code === "12DAYS25" && nowMs >= xmasStart && nowMs < xmasEnd) return 25;

  const m = code.match(/^XMASDAY(\d{1,2})$/);
  if (m && nowMs >= xmasStart && nowMs < xmasEnd) {
    const dayNum = parseInt(m[1], 10);
    const currentDay = Math.min(12, Math.max(1, Math.floor((nowMs - xmasStart) / 86400000) + 1));
    if (dayNum >= 1 && dayNum <= currentDay) {
      if (dayNum <= 3) return 20;
      if (dayNum <= 7) return 25;
      if (dayNum <= 11) return 30;
      return 35;
    }
  }
  return 0;
}

exports.createCheckoutSession = onRequest((req, res) => {
  cors(req, res, async () => {
    if (req.method !== "POST") {
      return res.status(405).send("Method Not Allowed");
    }

    let uid = "guest";
    let email = (req.body && req.body.email) || (req.body && req.body.orderDetails && req.body.orderDetails.email) || "";

    // Optional Authentication: Allow logged-in users while enabling frictionless guest checkout
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      try {
        const decodedToken = await admin.auth().verifyIdToken(authHeader.split("Bearer ")[1]);
        if (decodedToken) {
          uid = decodedToken.uid;
          email = decodedToken.email || email;
        }
      } catch (authErr) {
        console.warn("Notice: Optional token verification notice:", authErr.message);
      }
    }

    const {plan, project, cart, orderDetails, successUrl, cancelUrl} = req.body || {};
    const isLive = Boolean(stripeKey && stripeKey.startsWith("sk_live_"));

    // Check if this is a shop cart order
    const isShopOrder = Boolean(cart && typeof cart === "object" && Object.keys(cart).length > 0);

    // Determine Price ID based on project
    let priceId;
    if (project === "dreamstimeskip") {
      const normPlan = (plan || "premium").toLowerCase();
      if (normPlan === "ultimate") {
        priceId = getCatalogPriceId("dts-membership-ultimate", isLive) || (isLive ? "price_1UW1NEBmfNp1AIyknbvhS9fC" : "price_1UW1GcBp2C5GdKaKm5lG0dzc");
      } else {
        priceId = getCatalogPriceId("dts-membership-premium", isLive) || (isLive ? "price_1UW1NBBmfNp1AIyk1eR6xFyQ" : "price_1UW1GaBp2C5GdKaKPXdGnGFq");
      }
    } else {
      // Default to ezManage logic
      priceId = plan === "Business Pro" ?
        "price_1THHbVBp2C5GdKaKvCVoMf1X" : "price_1THHYPBp2C5GdKaKxNpqndNE";
    }

    try {
      if (!stripe) throw new Error("Stripe is not configured.");

      const isDts = project === "dreamstimeskip";
      const defaultSuccess = isDts ?
        "https://realunstoppable.store/success.html?success=true" :
        "https://realunstoppable.store/success.html";
      const defaultCancel = isDts ?
        "https://realunstoppable.store/cart.html?canceled=true" :
        "https://realunstoppable.store/cart.html";

      let sessionConfig;

      if (isShopOrder) {
        const db = admin.firestore();
        const lineItems = [];

        for (const [productId, quantity] of Object.entries(cart)) {
          const qty = Math.max(1, parseInt(quantity, 10) || 1);
          const mappedPrice = getCatalogPriceId(productId, isLive);

          if (mappedPrice) {
            lineItems.push({
              price: mappedPrice,
              quantity: qty,
            });
          } else {
            let productName = productId;
            let unitAmount = 2000;
            let images = [];

            try {
              const pDoc = await db.collection("products").doc(productId).get();
              if (pDoc.exists) {
                const pData = pDoc.data();
                productName = pData.name || productId;
                unitAmount = Math.round(Number(pData.price || 20) * 100);
                if (pData.imageUrl && pData.imageUrl.startsWith("http")) {
                  images = [pData.imageUrl];
                }
              }
            } catch (_) {}

            lineItems.push({
              price_data: {
                currency: "usd",
                product_data: {
                  name: productName,
                  images: images.length > 0 ? images : undefined,
                },
                unit_amount: unitAmount,
              },
              quantity: qty,
            });
          }
        }

        // Frictionless Checkout: Apple Pay, Google Pay, Link & Cards enabled automatically
        sessionConfig = {
          mode: "payment",
          customer_email: email && email.includes("@") ? email : undefined,
          line_items: lineItems,
          allow_promotion_codes: true,
          success_url: successUrl || (defaultSuccess + "?session_id={CHECKOUT_SESSION_ID}"),
          cancel_url: cancelUrl || defaultCancel,
          metadata: {
            uid: uid || "unknown",
            orderType: "shop",
            project: project || "unstoppable",
            cart: JSON.stringify(cart),
            orderDetails: JSON.stringify(orderDetails || {}),
          },
        };

        const rawPromo = (orderDetails && orderDetails.appliedPromo ? String(orderDetails.appliedPromo) : "").trim().toUpperCase();
        if (rawPromo && stripe && typeof stripe.promotionCodes?.list === "function") {
          try {
            const existingPromos = await stripe.promotionCodes.list({code: rawPromo, active: true, limit: 1});
            if (existingPromos && existingPromos.data && existingPromos.data.length > 0) {
              sessionConfig.discounts = [{promotion_code: existingPromos.data[0].id}];
              delete sessionConfig.allow_promotion_codes;
            } else {
              const pct = getSeasonalPromoDiscountPercentServer(rawPromo);
              if (pct > 0 && typeof stripe.coupons?.create === "function") {
                const coupon = await stripe.coupons.create({
                  percent_off: pct,
                  duration: "once",
                  name: `${rawPromo} (${pct}% Off)`,
                });
                sessionConfig.discounts = [{coupon: coupon.id}];
                delete sessionConfig.allow_promotion_codes;
              }
            }
          } catch (promoErr) {
            console.warn("Manager info: Skipping Stripe discount lookup:", promoErr.message);
          }
        }
      } else if (project === "medixly") {
        const normTier = (plan || "premium").toLowerCase();
        const tierTitle = normTier === "ultra" ? "Ultra" : "Premium";
        const isYearly = req.body.billingCycle === "yearly";
        const isOneTime = req.body.mode === "payment";

        // Daily Escalation Logic: starts at $1.00 on Oct 28 2026, +$1.00 each day at midnight UTC
        const promoStart = new Date(process.env.MEDIXLY_PROMO_START_DATE || "2026-10-28T00:00:00Z");
        const now = new Date();
        const nowUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
        const startUTC = Date.UTC(promoStart.getUTCFullYear(), promoStart.getUTCMonth(), promoStart.getUTCDate());
        const dayIndex = Math.max(0, Math.floor((nowUTC - startUTC) / (1000 * 60 * 60 * 24)));
        const cap = normTier === "ultra" ? 12.99 : 6.99;
        const dailyPrice = Math.min(cap, Math.round((1.00 + dayIndex * 1.00) * 100) / 100);
        const finalPrice = isYearly ? Math.round(dailyPrice * 10 * 100) / 100 : dailyPrice;
        const unitAmount = Math.round(finalPrice * 100);

        const defaultMdxSuccess = "https://realunstoppable.store/medixly-pricing.html?status=success&session_id={CHECKOUT_SESSION_ID}";
        const defaultMdxCancel = "https://realunstoppable.store/medixly-pricing.html?status=cancelled";

        sessionConfig = {
          mode: isOneTime ? "payment" : "subscription",
          customer_email: email && email.includes("@") ? email : undefined,
          client_reference_id: uid && uid !== "unknown" && uid !== "guest" ? uid : undefined,
          line_items: [{
            price_data: {
              currency: "usd",
              product_data: {
                name: `Medixly ${tierTitle} Membership (${isYearly ? "Yearly Lock" : "Monthly Lock"})`,
                description: `Locked promotional rate for Medixly ${tierTitle} - Lifetime Guarantee`,
                images: ["https://realunstoppable.store/images/medixly-logo.png"],
              },
              unit_amount: unitAmount,
              ...(!isOneTime ? { recurring: { interval: isYearly ? "year" : "month" } } : {})
            },
            quantity: 1,
          }],
          allow_promotion_codes: true,
          success_url: successUrl || defaultMdxSuccess,
          cancel_url: cancelUrl || defaultMdxCancel,
          metadata: {
            uid: uid || "unknown",
            email: email || "",
            project: "medixly",
            plan: normTier,
            tier: normTier,
            planName: `Medixly ${tierTitle}`,
            billingCycle: isYearly ? "yearly" : "monthly",
            lockedPrice: finalPrice.toString(),
            orderType: isOneTime ? "one_time_lock" : "subscription"
          }
        };
      } else {
        sessionConfig = {
          mode: "subscription",
          customer_email: email && email.includes("@") ? email : undefined,
          client_reference_id: uid && uid !== "unknown" && uid !== "guest" ? uid : undefined,
          line_items: [{price: priceId, quantity: 1}],
          subscription_data: {trial_period_days: 7}, // ✅ FREE TRIAL
          allow_promotion_codes: true, // ✅ Support promo codes implemented from Stripe

          // Use URLs passed from frontend, fallback to hardcoded if missing
          success_url: successUrl || defaultSuccess,
          cancel_url: cancelUrl || defaultCancel,
          metadata: {
            uid: uid || "unknown",
            planName: plan || "Pro",
            project: project || "dreamstimeskip",
          },
        };
      }

      let session;
      try {
        session = await stripe.checkout.sessions.create(sessionConfig);
      } catch (stripeErr) {
        // If error was caused by trial_period_days on this customer or price, retry without trial
        if (sessionConfig.subscription_data && sessionConfig.subscription_data.trial_period_days) {
          delete sessionConfig.subscription_data.trial_period_days;
          if (Object.keys(sessionConfig.subscription_data).length === 0) {
            delete sessionConfig.subscription_data;
          }
          session = await stripe.checkout.sessions.create(sessionConfig);
        } else {
          throw stripeErr;
        }
      }

      res.status(200).json({url: session.url});
    } catch (err) {
      console.error("Manager info: Checkout Error: [" + err.message + "]");
      res.status(500).json({error: `Checkout Error. [${err.message}]`});
    }
  });
});

// 🔔 Notification on Support Ticket Update
exports.onSupportTicketUpdate = onDocumentUpdated("support_tickets/{ticketId}", async (event) => {
  const beforeData = event.data.before.data();
  const afterData = event.data.after.data();

  // Check if adminReply was newly added or changed
  if (afterData.adminReply && afterData.adminReply !== beforeData.adminReply) {
    try {
      const db = admin.firestore();
      await db.collection("notifications").add({
        userId: afterData.userId,
        title: "Support Ticket Reply",
        message: `An admin has replied to your ticket: "${afterData.subject}"`,
        isRead: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        link: "account.html#support",
        type: "ticket_reply",
      });
    } catch (error) {
      console.error("Manager info: Error creating notification: [" + error.message + "]");
    }
  }
});

// 📊 Aggregate Ratings on Review Write
exports.onReviewWrite = functions.firestore
    .document("reviews/{reviewId}")
    .onWrite(async (change, context) => {
      const reviewData = change.after.exists ? change.after.data() : change.before.data();
      const productId = reviewData.productId;

      if (!productId) {
        return null;
      }

      const db = admin.firestore();
      const reviewsRef = db.collection("reviews");

      try {
        const snapshot = await reviewsRef.where("productId", "==", productId).aggregate({
          count: AggregateField.count(),
          averageRating: AggregateField.average("rating"),
        }).get();

        const count = snapshot.data().count;
        const averageRating = snapshot.data().averageRating || 0;

        await db.collection("product_stats").doc(productId).set({
          averageRating: averageRating,
          reviewCount: count,
          lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
        }, {merge: true});

        return null;
      } catch (error) {
        console.error("Manager info: Error aggregating ratings: [" + error.message + "]");
        return null;
      }
    });

// 🔐 STRIPE WEBHOOK (SECURE)
exports.stripeWebhook = onRequest(async (req, res) => {
  const sig = req.headers["stripe-signature"];
  let event;

  try {
    if (!stripe) throw new Error("Stripe is not configured.");
    event = stripe.webhooks.constructEvent(req.rawBody, sig, endpointSecret);
  } catch (err) {
    console.error("Manager info: Webhook Error: [" + err.message + "]");
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // 🎯 Handle Events
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const metadata = session.metadata || {};
    const uid = metadata.uid;
    const planName = metadata.planName || "Pro";
    const project = metadata.project || "ezmanage";
    const isShopOrder = metadata.orderType === "shop" || Boolean(metadata.cart);

    if (isShopOrder) {
      try {
        let cart = {};
        let orderDetails = {};
        if (metadata.cart) {
          try { cart = JSON.parse(metadata.cart); } catch (_) {}
        }
        if (metadata.orderDetails) {
          try { orderDetails = JSON.parse(metadata.orderDetails); } catch (_) {}
        }
        const orderId = "ORD-" + Math.random().toString(36).substring(2, 8).toUpperCase();
        const total = session.amount_total ? session.amount_total / 100 : (orderDetails.total || 0);

        const fullOrder = {
          orderId,
          userId: uid || "guest",
          userEmail: session.customer_details?.email || session.customer_email || orderDetails.email || "",
          items: cart,
          orderDate: admin.firestore.FieldValue.serverTimestamp(),
          status: "Paid",
          total: total,
          shippingInfo: orderDetails.shippingInfo || session.shipping_details || {},
          paymentStatus: "Paid via Stripe Checkout (" + (session.payment_intent || session.id) + ")",
          stripeSessionId: session.id,
          appliedPromo: orderDetails.appliedPromo || "",
          earnedPoints: Math.floor(total * 10),
          sourceSite: metadata.project || "unstoppable",
        };

        const db = admin.firestore();
        await db.collection("orders").doc(`${uid || "guest"}_${Date.now()}`).set(fullOrder);

        // Update product ordered counts
        for (const [productId, quantity] of Object.entries(cart)) {
          const qty = parseInt(quantity, 10) || 1;
          const statRef = db.collection("product_stats").doc(productId);
          await statRef.set({
            orderedCount: admin.firestore.FieldValue.increment(qty),
            lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
        }

        // If user is authenticated, award loyalty points & clear cart
        if (uid && uid !== "unknown" && uid !== "guest") {
          const userRef = getUserDocRef(uid);
          const earnedPts = Math.floor(total * 10);
          await userRef.set({
            pointsBalance: admin.firestore.FieldValue.increment(earnedPts),
            loyaltyPoints: admin.firestore.FieldValue.increment(earnedPts),
          }, { merge: true });

          await db.collection("carts").doc(uid).set({ items: {} });

          await db.collection("loyalty_transactions").add({
            userId: uid,
            description: `Order Purchase #${orderId} 🛍️`,
            points: earnedPts,
            type: "earned",
            orderId: orderId,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      } catch (err) {
        console.error("Manager info: Error saving shop order from stripe webhook: [" + err.message + "]");
      }
    } else if (metadata.project === "medixly") {
      try {
        const tier = (metadata.tier || metadata.plan || "premium").toLowerCase();
        const tierTitle = tier === "ultra" ? "Ultra" : "Premium";
        const billingCycle = metadata.billingCycle || "monthly";
        const lockedPrice = parseFloat(metadata.lockedPrice || "1.00");
        const orderType = metadata.orderType || "subscription";
        let targetUid = uid;

        const customerEmail = session.customer_details?.email || session.customer_email || metadata.userEmail || "";
        const db = admin.firestore();

        if ((!targetUid || targetUid === "unknown" || targetUid === "guest") && customerEmail) {
          const userSnap = await db.collection("users").where("email", "==", customerEmail).limit(1).get();
          if (!userSnap.empty) {
            targetUid = userSnap.docs[0].id;
          }
        }

        const durationMs = billingCycle === "yearly" ? (365 * 24 * 60 * 60 * 1000) : (30 * 24 * 60 * 60 * 1000);
        const expiresAt = new Date(Date.now() + durationMs);

        const subscriptionRecord = {
          status: "active",
          tier: tier,
          plan: `Medixly ${tierTitle}`,
          planName: `Medixly ${tierTitle}`,
          billingCycle: billingCycle,
          lockedPrice: lockedPrice,
          currency: "usd",
          orderType: orderType,
          customerId: session.customer || null,
          subscriptionId: session.subscription || null,
          sessionId: session.id,
          paymentIntentId: session.payment_intent || null,
          paymentStatus: session.payment_status || "paid",
          startedAt: admin.firestore.FieldValue.serverTimestamp(),
          expiresAt: expiresAt,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        };

        if (targetUid && targetUid !== "unknown" && targetUid !== "guest") {
          await getUserDocRef(targetUid).set({
            membershipLevel: tier,
            tier: tier,
            plan: `Medixly ${tierTitle}`,
            medixlySubscription: subscriptionRecord,
            subscription: {
              status: "active",
              customerId: session.customer || null,
              subscriptionId: session.subscription || null,
              tier: tier
            }
          }, { merge: true });

          await db.collection("notifications").add({
            userId: targetUid,
            title: `Medixly ${tierTitle} Activated! 🎶`,
            message: `Your promotional rate of $${lockedPrice.toFixed(2)} is locked in! Enjoy uninterrupted streaming.`,
            isRead: false,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            link: "medixly.html",
            type: "membership_upgrade"
          });
        }

        await db.collection("membership_orders").doc(session.id).set({
          orderId: "MDX-" + Math.random().toString(36).substring(2, 8).toUpperCase(),
          project: "medixly",
          userId: targetUid || "guest",
          userEmail: customerEmail,
          tier: tier,
          billingCycle: billingCycle,
          lockedPrice: lockedPrice,
          totalAmount: session.amount_total ? session.amount_total / 100 : lockedPrice,
          stripeSessionId: session.id,
          stripeCustomerId: session.customer || null,
          stripeSubscriptionId: session.subscription || null,
          status: "paid",
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
      } catch (err) {
        console.error("Manager info: Error saving Medixly order from stripe webhook: [" + err.message + "]");
      }
    } else if (uid && uid !== "unknown") {
      try {
        const updateData = {
          plan: planName, // Original ezManage field
          subscription: {
            status: "active",
            customerId: session.customer,
          },
        };

        if (project === "dreamstimeskip") {
          updateData.membershipLevel = planName; // Dreamstimeskip specific field
        }

        await getUserDocRef(uid).set(updateData, {merge: true});
      } catch (error) {
        console.error("Manager info: Error processing checkout.session.completed: [" + error.message + "]");
      }
    }
  }

  if (event.type === "customer.subscription.deleted") {
    const sub = event.data.object;

    try {
      const snapshot = await admin.firestore()
          .collection("users")
          .where("subscription.customerId", "==", sub.customer)
          .get();

      const updates = snapshot.docs.map((doc) => {
        return doc.ref.update({
          "plan": "free",
          "membershipLevel": "free", // Ensures dreamstimeskip also reverts
          "subscription.status": "canceled",
          "medixlySubscription.status": "canceled"
        });
      });
      await Promise.all(updates);
    } catch (error) {
      console.error("Manager info: Error processing customer.subscription.deleted: [" + error.message + "]");
    }
  }

  if (event.type === "customer.subscription.updated") {
    const sub = event.data.object;

    try {
      const snapshot = await admin.firestore()
          .collection("users")
          .where("subscription.customerId", "==", sub.customer)
          .get();

      const isStillActive = sub.status === "active";
      const updates = snapshot.docs.map((doc) => {
        return doc.ref.update({
          ...(isStillActive ? {} : { "plan": "free", "membershipLevel": "free" }),
          "subscription.status": sub.status,
          "medixlySubscription.status": sub.status,
          "medixlySubscription.currentPeriodEnd": new Date(sub.current_period_end * 1000)
        });
      });
      await Promise.all(updates);
    } catch (error) {
      console.error("Manager info: Error processing customer.subscription.updated: [" + error.message + "]");
    }
  }

  if (event.type === "invoice.payment_failed") {
    const invoice = event.data.object;

    try {
      const snapshot = await admin.firestore()
          .collection("users")
          .where("subscription.customerId", "==", invoice.customer)
          .get();

      const updates = snapshot.docs.map((doc) => {
        return Promise.all([
          doc.ref.update({
            "medixlySubscription.status": "past_due",
            "subscription.status": "past_due"
          }),
          admin.firestore().collection("notifications").add({
            userId: doc.id,
            title: "Medixly Payment Issue ⚠️",
            message: "Your recent membership payment failed to process. Please update your payment method to keep your locked price.",
            isRead: false,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            link: "account.html",
            type: "payment_failed"
          })
        ]);
      });
      await Promise.all(updates);
    } catch (error) {
      console.error("Manager info: Error processing invoice.payment_failed: [" + error.message + "]");
    }
  }

  res.json({received: true});
});

// 🔻 Cancel Subscription Manually
exports.cancelSubscription = onRequest((req, res) => {
  cors(req, res, async () => {
    if (req.method !== "POST") {
      return res.status(405).send("Method Not Allowed");
    }

    const decodedToken = await authenticateRequest(req, res, admin);
    if (!decodedToken) return;

    try {
      const uid = decodedToken.uid;

      const userDoc = await getUserDocRef(uid).get();
      if (!userDoc.exists) {
        return res.status(404).send("User not found");
      }

      const userData = userDoc.data();
      const customerId = userData.subscription ?
          userData.subscription.customerId : null;

      if (!customerId) {
        return res.status(400).send("No active subscription found");
      }

      if (!stripe) throw new Error("Stripe is not configured.");
      const subs = await stripe.subscriptions.list({customer: customerId});
      const cancelPromises = subs.data.map((sub) =>
        stripe.subscriptions.cancel(sub.id),
      );
      await Promise.all(cancelPromises);
      res.status(200).json({success: true});
    } catch (err) {
      console.error("Manager info: Cancel Error: [" + err.message + "]");
      res.status(500).json({error: err.message});
    }
  });
});
// ⭐️ Update Product Stats on New Review
const {onDocumentCreated} = require("firebase-functions/v2/firestore");


// 🏆 Shared Utility: Get Points Update Data
function getPointsUpdateData(userDoc, rewardPoints, loyaltyPoints) {
  let currentRewardPoints = 0;
  let currentLoyaltyPoints = 0;

  if (userDoc.exists) {
    const data = userDoc.data();
    if (typeof data.pointsBalance === "number") currentRewardPoints = data.pointsBalance;
    if (typeof data.loyaltyPoints === "number") currentLoyaltyPoints = data.loyaltyPoints;
  }

  const updateData = {};
  if (rewardPoints > 0) updateData.pointsBalance = currentRewardPoints + rewardPoints;
  if (loyaltyPoints > 0) updateData.loyaltyPoints = currentLoyaltyPoints + loyaltyPoints;

  return updateData;
}

// ⭐️ Update Points on New Review
exports.onReviewCreated = onDocumentCreated("product_reviews/{reviewId}", async (event) => {
  const snap = event.data;
  const newReview = snap.data();
  const productId = newReview.productId;
  const rating = newReview.rating;
  const userId = newReview.userId;

  // Validate rating
  if (typeof rating !== "number" || rating < 1 || rating > 5) {
    console.error("Manager info: Invalid rating:", rating);
    return null;
  }

  const db = admin.firestore();
  const productStatsRef = db.collection("product_stats").doc(productId);
  const userRef = db.collection("users").doc(userId);
  const transactionRef = db.collection("reward_transactions").doc();

  try {
    return await db.runTransaction(async (transaction) => {
      // 1. Update Product Stats
      const statsDoc = await transaction.get(productStatsRef);
      let reviewCount = 0;
      let averageRating = 0;

      if (statsDoc.exists) {
        const data = statsDoc.data();
        reviewCount = data.reviewCount || 0;
        averageRating = data.averageRating || 0;
      }

      const newReviewCount = reviewCount + 1;
      const newAverageRating = ((averageRating * reviewCount) + rating) / newReviewCount;

      transaction.set(productStatsRef, {
        reviewCount: newReviewCount,
        averageRating: newAverageRating,
      }, {merge: true});

      // 2. Award Points
      if (userId) {
        const pointsToAward = 50;
        const userDoc = await transaction.get(userRef);
        const updateData = getPointsUpdateData(userDoc, pointsToAward, 0);
        transaction.set(userRef, updateData, {merge: true});

        transaction.set(transactionRef, {
          userId: userId,
          amount: pointsToAward,
          reason: "Product Review",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    });
  } catch (error) {
    console.error("Manager info: Error updating product stats or awarding points [" + error.message + "]");
    return null;
  }
});

// 🛍️ Award Points and 🎁 Loyalty Points on Order Creation
exports.onOrderCreated = onDocumentCreated("orders/{orderId}", async (event) => {
  const snap = event.data;
  if (!snap) return null;
  const newOrder = snap.data();
  const userId = newOrder.userId;
  const subtotal = newOrder.subtotal || 0;
  const items = newOrder.items;

  if (!userId) return null;

  const db = admin.firestore();

  // 10 points per $1 spent
  const rewardPointsToAward = subtotal > 0 ? Math.floor(subtotal * 10) : 0;

  // 10 loyalty points per item quantity
  let loyaltyPointsEarned = 0;
  if (items) {
    for (const item of Object.values(items)) {
      const quantity = typeof item === "object" && item.quantity !== undefined ? item.quantity : item;
      loyaltyPointsEarned += (parseInt(quantity) || 0) * 10;
    }
  }

  if (rewardPointsToAward <= 0 && loyaltyPointsEarned <= 0) return null;

  const userRef = db.collection("users").doc(userId);

  try {
    return await db.runTransaction(async (transaction) => {
      const userDoc = await transaction.get(userRef);
      const updateData = getPointsUpdateData(userDoc, rewardPointsToAward, loyaltyPointsEarned);

      if (rewardPointsToAward > 0) {
        const rewardTxRef = db.collection("reward_transactions").doc();
        transaction.set(rewardTxRef, {
          userId: userId,
          amount: rewardPointsToAward,
          reason: "Purchase Reward",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }

      if (loyaltyPointsEarned > 0) {
        const loyaltyTxRef = db.collection("loyalty_transactions").doc();
        transaction.set(loyaltyTxRef, {
          userId: userId,
          points: loyaltyPointsEarned,
          orderId: event.params.orderId,
          description: `Earned points from Order #${event.params.orderId.split("_")[1] || event.params.orderId}`,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }

      const notificationRef = db.collection("notifications").doc();
      transaction.set(notificationRef, {
        userId: userId,
        title: "Points Earned!",
        message: `You earned ${rewardPointsToAward} Reward Points and ${loyaltyPointsEarned} Loyalty Points from your recent order.`,
        isRead: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        link: "account.html#rewards",
        type: "reward",
      });

      if (Object.keys(updateData).length > 0) {
        transaction.set(userRef, updateData, {merge: true});
      }
    });
  } catch (error) {
    console.error("Manager info: Error updating order points: [" + error.message + "]");
    return null;
  }
});

exports.processOrderTransaction = onRequest((req, res) => {
  cors(req, res, async () => {
    try {
      const decodedToken = await authenticateRequest(req, res, admin);
      if (!decodedToken) return;

      if (JSON.stringify(req.body).length > 15000) {
        return res.status(413).send("Payload too large");
      }

      const uid = decodedToken.uid;
      const {cart, orderDetails, pointsToRedeem = 0} = req.body;

      if (!cart || !orderDetails || typeof cart !== "object" || typeof orderDetails !== "object") {
        return res.status(400).send("Invalid or missing cart/orderDetails");
      }

      // Fix: Securely override userId with authenticated user's id
      orderDetails.userId = uid;
      // Do not accept timestamps from the client, assign server-side
      orderDetails.orderDate = admin.firestore.FieldValue.serverTimestamp();

      const db = admin.firestore();

      await db.runTransaction(async (transaction) => {
        const userRef = db.collection("users").doc(uid);
        const userDoc = await transaction.get(userRef);

        let currentPoints = 0;
        if (userDoc.exists) {
          currentPoints = userDoc.data().pointsBalance || 0;
        }

        if (pointsToRedeem > currentPoints) {
          throw new Error(`Not enough points. You have ${currentPoints} but tried to redeem ${pointsToRedeem}`);
        }

        const productIds = Object.keys(cart);
        const statRefs = productIds.map((id) => db.collection("product_stats").doc(id));
        const statDocs = await Promise.all(statRefs.map((ref) => transaction.get(ref)));

        const currentStats = {};
        statDocs.forEach((statDoc, index) => {
          const productId = productIds[index];
          currentStats[productId] = statDoc;
        });

        const newOrderRef = db.collection("orders").doc(`${uid}_${Date.now()}`);
        transaction.set(newOrderRef, orderDetails);

        for (const [productId, quantity] of Object.entries(cart)) {
          const productStatRef = db.collection("product_stats").doc(productId);
          const statDoc = currentStats[productId];

          if (!statDoc.exists) {
            transaction.set(productStatRef, {orderedCount: quantity});
          } else {
            const newCount = (statDoc.data().orderedCount || 0) + quantity;
            transaction.update(productStatRef, {orderedCount: newCount});
          }
        }

        const userCartRef = db.collection("carts").doc(uid);
        transaction.update(userCartRef, {items: {}});

        // Deduct points
        if (pointsToRedeem > 0) {
          transaction.update(userRef, {pointsBalance: currentPoints - pointsToRedeem});

          const rewardTxRef = db.collection("reward_transactions").doc();
          transaction.set(rewardTxRef, {
            userId: uid,
            points: -pointsToRedeem,
            reason: "Redeemed points at checkout",
            timestamp: admin.firestore.FieldValue.serverTimestamp(),
            orderId: newOrderRef.id,
          });
        }
      });

      res.status(200).send({success: true});
    } catch (error) {
      console.error("Manager info: Error processing order transaction [" + error.message + "]");
      res.status(500).send("Internal Server Error");
    }
  });
});


// 📅 Daily Check-in Rewards
exports.claimDailyCheckIn = onRequest({ cors: true, invoker: "public" }, (req, res) => {
  cors(req, res, async () => {
    if (req.method === "OPTIONS") {
      return res.status(204).send("");
    }
    if (req.method !== "POST") {
      return res.status(405).send("Method Not Allowed");
    }

    const decodedToken = await authenticateRequest(req, res, admin);
    if (!decodedToken) return;

    const uid = decodedToken.uid;
    const db = admin.firestore();
    const userRef = db.collection("users").doc(uid);
    const transactionRef = db.collection("reward_transactions").doc();

    try {
      return await db.runTransaction(async (transaction) => {
        const userDoc = await transaction.get(userRef);
        if (!userDoc.exists) {
          throw new Error("User not found");
        }

        const data = userDoc.data();
        let lastCheckIn = data.lastCheckIn;
        let streak = data.checkInStreak || 0;
        let points = data.pointsBalance || 0;

        const now = admin.firestore.Timestamp.now();
        const nowDate = now.toDate();
        // Use client local date if provided, otherwise UTC fallback YYYY-MM-DD
        const todayStr = (req.body && typeof req.body.clientDate === 'string' && req.body.clientDate.length === 10)
            ? req.body.clientDate
            : nowDate.toISOString().split('T')[0];

        let lastCheckInStr = "";
        let isConsecutive = false;

        if (data.lastClaimDate) {
            lastCheckInStr = data.lastClaimDate;
        } else if (lastCheckIn) {
            const lastDate = lastCheckIn.toDate();
            lastCheckInStr = lastDate.toISOString().split('T')[0];
        }

        if (lastCheckInStr) {
            if (todayStr === lastCheckInStr) {
                // Already checked in today
                return res.status(200).json({ success: true, message: "Already checked in today", currentStreak: streak });
            }

            // Check if it's consecutive (exactly 1 day diff)
            const parts1 = todayStr.split('-').map(Number);
            const parts2 = lastCheckInStr.split('-').map(Number);
            const utc1 = Date.UTC(parts1[0], parts1[1] - 1, parts1[2]);
            const utc2 = Date.UTC(parts2[0], parts2[1] - 1, parts2[2]);
            const diffDays = Math.round((utc1 - utc2) / (1000 * 60 * 60 * 24));

            if (diffDays === 1) {
                isConsecutive = true;
            }
        }

        let newStreak = (req.body && typeof req.body.streak === 'number' && req.body.streak > 0)
            ? req.body.streak
            : (isConsecutive ? streak + 1 : 1);

        // Base reward
        let rewardPoints = 20;
        let isStreakBonus = false;

        // 7-day bonus
        if (newStreak > 0 && newStreak % 7 === 0) {
            rewardPoints += 50;
            isStreakBonus = true;
        }

        const newPoints = points + rewardPoints;

        const updatePayload = {
            pointsBalance: newPoints,
            lastCheckIn: now,
            lastClaimDate: todayStr,
            checkInStreak: newStreak
        };

        if (req.body && req.body.checkinData && typeof req.body.checkinData === 'object') {
            updatePayload.dailyCheckin = req.body.checkinData;
        }

        transaction.set(userRef, updatePayload, { merge: true });

        const reason = isStreakBonus ? "Daily Check-in (7-Day Bonus!)" : "Daily Check-in";

        transaction.set(transactionRef, {
            userId: uid,
            amount: rewardPoints,
            reason: reason,
            createdAt: now
        });

        res.status(200).json({ success: true, pointsEarned: rewardPoints, currentStreak: newStreak, totalPoints: newPoints });
      });
    } catch (error) {
      console.error("Manager info: Check-in Error: [" + error.message + "]");
      res.status(500).json({ error: error.message });
    }
  });
});

// 👍 Toggle Feature Upvote
exports.toggleFeatureUpvote = onRequest((req, res) => {
  cors(req, res, async () => {
    if (req.method !== "POST") {
      return res.status(405).send("Method Not Allowed");
    }

    const decodedToken = await authenticateRequest(req, res, admin);
    if (!decodedToken) return;

    const uid = decodedToken.uid;
    const {requestId} = req.body;

    if (!requestId) {
      return res.status(400).send("Missing requestId");
    }

    const db = admin.firestore();
    const requestRef = db.collection("feature_requests").doc(requestId);
    const upvoteRef = requestRef.collection("upvotes").doc(uid);

    try {
      await db.runTransaction(async (transaction) => {
        const upvoteDoc = await transaction.get(upvoteRef);
        const requestDoc = await transaction.get(requestRef);

        if (!requestDoc.exists) {
          throw new Error("Feature request not found");
        }

        const currentUpvotes = requestDoc.data().upvotes || 0;

        if (upvoteDoc.exists) {
          // User already upvoted, remove it
          transaction.delete(upvoteRef);
          transaction.update(requestRef, {upvotes: currentUpvotes - 1});
        } else {
          // Add upvote
          transaction.set(upvoteRef, {createdAt: admin.firestore.FieldValue.serverTimestamp()});
          transaction.update(requestRef, {upvotes: currentUpvotes + 1});
        }
      });

      res.status(200).json({success: true});
    } catch (error) {
      console.error("Manager info: Toggle Upvote Error: [" + error.message + "]");
      res.status(500).json({error: error.message});
    }
  });
});



// 🎮 Minecraft Username Availability & Uniqueness Check
exports.checkMinecraftLink = onRequest((req, res) => {
  cors(req, res, async () => {
    if (req.method !== "POST" && req.method !== "GET") {
      return res.status(405).json({error: "Method Not Allowed"});
    }

    try {
      const username = (req.method === "POST" ? req.body && req.body.username : req.query && req.query.username) || "";
      const currentUid = (req.method === "POST" ? req.body && req.body.currentUid : req.query && req.query.currentUid) || null;

      const trimmed = (typeof username === "string" ? username : "").trim();
      if (!trimmed) {
        return res.status(400).json({available: false, error: "Username is required"});
      }

      const normalizedKey = trimmed.toLowerCase();
      const db = admin.firestore();

      // 1. Check primary registry: minecraft_links collection
      const linkDoc = await db.collection("minecraft_links").doc(normalizedKey).get();
      if (linkDoc.exists) {
        const linkData = linkDoc.data() || {};
        if (linkData.uid && linkData.uid !== currentUid) {
          return res.status(200).json({
            available: false,
            linkedToOther: true,
            ownerUid: linkData.uid,
            message: "This Minecraft username is already linked to a different account. If you think this is a mistake, contact us."
          });
        }
      }

      // 2. Check users collection for existing linked profile
      const userMatches = await db.collection("users")
        .where("minecraftUsername", "==", trimmed)
        .limit(2)
        .get();

      for (const uDoc of userMatches.docs) {
        if (uDoc.id !== currentUid) {
          return res.status(200).json({
            available: false,
            linkedToOther: true,
            ownerUid: uDoc.id,
            message: "This Minecraft username is already linked to a different account. If you think this is a mistake, contact us."
          });
        }
      }

      // 3. Check dts_waitlist collection
      const waitlistMatches = await db.collection("dts_waitlist")
        .where("minecraftUsername", "==", trimmed)
        .limit(2)
        .get();

      for (const wDoc of waitlistMatches.docs) {
        const wData = wDoc.data() || {};
        const ownerUid = wData.uid || wDoc.id;
        if (ownerUid !== currentUid) {
          return res.status(200).json({
            available: false,
            linkedToOther: true,
            ownerUid: ownerUid,
            message: "This Minecraft username is already linked to a different account. If you think this is a mistake, contact us."
          });
        }
      }

      return res.status(200).json({
        available: true,
        message: "Username is available."
      });
    } catch (error) {
      console.error("Manager info: Check Minecraft Link Error: [" + error.message + "]");
      return res.status(500).json({error: error.message});
    }
  });
});

// 🏆 Process Referral
exports.processReferral = functions.https.onCall(async (data, context) => {
    if (!context.auth) {
        throw new functions.https.HttpsError('unauthenticated', 'Endpoint requires authentication!');
    }

    const newUserId = context.auth.uid;
    const { referrerUid } = data;

    if (!referrerUid) {
      throw new functions.https.HttpsError('invalid-argument', 'Missing referrerUid');
    }

    if (referrerUid === newUserId) {
        throw new functions.https.HttpsError('invalid-argument', 'Cannot refer yourself');
    }

    const db = admin.firestore();
    const referrerRef = db.collection("users").doc(referrerUid);
    const refereeRef = db.collection("users").doc(newUserId);

    try {
      await db.runTransaction(async (transaction) => {
        const referrerDoc = await transaction.get(referrerRef);
        const refereeDoc = await transaction.get(refereeRef);

        if (refereeDoc.exists && refereeDoc.data().referredBy) {
            throw new Error("User has already used a referral code");
        }

        if (!referrerDoc.exists) {
            // Referrer not found, safely ignore
            return;
        }

        if (!refereeDoc.exists) {
            throw new Error("Referee not found");
        }

        const referrerPoints = referrerDoc.data().loyaltyPoints || 0;
        const refereePoints = refereeDoc.data().loyaltyPoints || 0;

        const REFERRAL_BONUS = 50;

        // Update points
        transaction.update(referrerRef, { loyaltyPoints: referrerPoints + REFERRAL_BONUS });
        transaction.update(refereeRef, { loyaltyPoints: refereePoints + REFERRAL_BONUS, referredBy: referrerUid });

        // Record transactions
        const referrerTxRef = db.collection("loyalty_transactions").doc();
        transaction.set(referrerTxRef, {
            userId: referrerUid,
            amount: REFERRAL_BONUS,
            type: 'referral_bonus_given',
            description: 'Referral Bonus: You referred a new user!',
            timestamp: admin.firestore.FieldValue.serverTimestamp()
        });

        const refereeTxRef = db.collection("loyalty_transactions").doc();
        transaction.set(refereeTxRef, {
            userId: newUserId,
            amount: REFERRAL_BONUS,
            type: 'referral_bonus_received',
            description: 'Referral Bonus: You used a referral code!',
            timestamp: admin.firestore.FieldValue.serverTimestamp()
        });
      });

      return { success: true };
    } catch (error) {
      console.error("Manager info: Process Referral Error: [" + error.message + "]");
      throw new functions.https.HttpsError('internal', error.message);
    }
});


// --- SONG PROCESSING BACKEND FUNCTION ---
const fs = require("fs");
const ffmpeg = require("fluent-ffmpeg");
const ffmpegInstaller = require("@ffmpeg-installer/ffmpeg");
ffmpeg.setFfmpegPath(ffmpegInstaller.path);
const os = require("os");
const path = require("path");

exports.processUploadedSong = onDocumentCreated("artist_tracks/{trackId}", async (event) => {
    const snap = event.data;
    if (!snap) return;

    const data = snap.data();
    if (!data.audioUrl) return;

    const trackId = event.params.trackId;
    console.log(`Processing audio for track: ${trackId}`);

    const tempFilePath = path.join(os.tmpdir(), `${trackId}.tmp`);

    try {
        // 1. Download the file
        const response = await fetch(data.audioUrl);
        if (!response.ok) throw new Error(`Failed to fetch audio: ${response.statusText}`);
        
        const buffer = await response.arrayBuffer();
        fs.writeFileSync(tempFilePath, Buffer.from(buffer));

        // 2. Process with ffmpeg to find inmixPoint
        // We use silencedetect filter: -af silencedetect=noise=-50dB:d=0.1
        const startOffset = await new Promise((resolve, reject) => {
            let detectedOffset = 0;
            ffmpeg(tempFilePath)
                .audioFilters('silencedetect=noise=-40dB:d=0.1')
                .format('null')
                .on('stderr', (line) => {
                    // ffmpeg outputs silencedetect results to stderr
                    const match = line.match(/silence_end: ([0-9.]+)/);
                    if (match && detectedOffset === 0) {
                        detectedOffset = parseFloat(match[1]);
                    }
                })
                .on('end', () => {
                    resolve(detectedOffset);
                })
                .on('error', (err) => {
                    console.error(`FFmpeg error for ${trackId}:`, err);
                    resolve(0); // fallback
                })
                .save('pipe:1'); // output to null
        });

        console.log(`Detected inmixPoint for ${trackId}: ${startOffset}`);

        // 3. Update the Firestore document
        await snap.ref.update({
            inmixPoint: startOffset || 0,
            processedAt: admin.firestore.FieldValue.serverTimestamp()
        });
        
        console.log(`Successfully processed and updated ${trackId}`);
    } catch (err) {
        console.error(`Error processing track ${trackId}:`, err);
    } finally {
        // Cleanup temp file
        if (fs.existsSync(tempFilePath)) {
            fs.unlinkSync(tempFilePath);
        }
    }
});

// 📊 First-Party Telemetry Ingest
exports.telemetry = onRequest({ cors: true, invoker: "public" }, (req, res) => {
  cors(req, res, async () => {
    if (req.method === "OPTIONS") {
      return res.status(204).send("");
    }
    if (req.method !== "POST") {
      return res.status(405).send("Method Not Allowed");
    }

    try {
      const payload = req.body || {};
      const uid = ((payload.uid || "guest").toString()).trim();
      const sessionId = ((payload.sessionId || "sess_" + Date.now()).toString()).trim();
      const events = Array.isArray(payload.events) ? payload.events : [];

      const db = admin.firestore();
      const batch = db.batch();

      if (uid && uid !== "guest") {
        const userRef = db.collection("users").doc(uid);
        batch.set(userRef, {
          lastSeenAt: admin.firestore.FieldValue.serverTimestamp(),
          totalEvents: admin.firestore.FieldValue.increment(events.length),
        }, { merge: true });
      }

      const sessionRef = db.collection("sessions").doc(sessionId);
      batch.set(sessionRef, {
        sessionId,
        uid,
        lastSeenAt: admin.firestore.FieldValue.serverTimestamp(),
        environment: payload.environment || {},
        attribution: payload.attribution || {},
      }, { merge: true });

      if (events.length > 0) {
        const batchRef = sessionRef.collection("eventBatches").doc();
        batch.set(batchRef, {
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          eventCount: events.length,
          events,
        });
      }

      await batch.commit();
      return res.status(200).json({ success: true, processedEvents: events.length });
    } catch (err) {
      console.error("Telemetry Ingest Error:", err);
      return res.status(500).json({ error: err.message });
    }
  });
});

// 🔒 Consent Record
exports.consent = onRequest({ cors: true, invoker: "public" }, (req, res) => {
  cors(req, res, async () => {
    if (req.method === "OPTIONS") {
      return res.status(204).send("");
    }
    if (req.method !== "POST") {
      return res.status(405).send("Method Not Allowed");
    }

    try {
      const { uid, consentState } = req.body || {};
      if (uid && uid !== "guest" && consentState) {
        const db = admin.firestore();
        await db.collection("users").doc(uid).set({
          consentState: {
            ...consentState,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          }
        }, { merge: true });
      }
      return res.status(200).json({ success: true });
    } catch (err) {
      console.error("Consent Record Error:", err);
      return res.status(500).json({ error: err.message });
    }
  });
});

// ========================================================
// TEBEX STOREFRONT & LIVE MINECRAFT LOGIN STREAK FUNCTIONS
// ========================================================
const crypto = require("crypto");

const DTS_TEBEX_PACKAGES = {
  vanguard: { slug: "vanguard", name: "Vanguard Rank", price: 9.99, category: "ranks" },
  champion: { slug: "champion", name: "Champion Rank", price: 24.99, category: "ranks" },
  overlord: { slug: "overlord", name: "Time Overlord Rank", price: 49.99, category: "ranks" },
  "dreams-club": { slug: "dreams-club", name: "Dreams Club", price: 7.99, category: "memberships" },
  "elite-pass": { slug: "elite-pass", name: "TimeSkip Elite", price: 14.99, category: "memberships" }
};

const MC_LOGIN_REWARDS_30 = [
  { day: 1, name: "10x Iron Ingots", rarity: "common", points: 20, mcItem: "minecraft:iron_ingot", qty: 10 },
  { day: 2, name: "15x Redstone Dust", rarity: "common", points: 25, mcItem: "minecraft:redstone", qty: 15 },
  { day: 3, name: "5x Diamonds", rarity: "legendary", points: 100, mcItem: "minecraft:diamond", qty: 5 },
  { day: 4, name: "20x Lapis Lazuli", rarity: "common", points: 30, mcItem: "minecraft:lapis_lazuli", qty: 20 },
  { day: 5, name: "8x Emeralds", rarity: "rare", points: 40, mcItem: "minecraft:emerald", qty: 8 },
  { day: 6, name: "1x Golden Apple", rarity: "rare", points: 50, mcItem: "minecraft:golden_apple", qty: 1 },
  { day: 7, name: "1x Enchanted Book", rarity: "legendary", points: 75, mcItem: "minecraft:enchanted_book", qty: 1 },
  { day: 8, name: "15x Iron Ingots", rarity: "common", points: 25, mcItem: "minecraft:iron_ingot", qty: 15 },
  { day: 9, name: "12x Gold Ingots", rarity: "common", points: 30, mcItem: "minecraft:gold_ingot", qty: 12 },
  { day: 10, name: "5x Diamonds", rarity: "legendary", points: 100, mcItem: "minecraft:diamond", qty: 5 },
  { day: 11, name: "5x Ender Pearls", rarity: "rare", points: 45, mcItem: "minecraft:ender_pearl", qty: 5 },
  { day: 12, name: "10x Emeralds", rarity: "rare", points: 50, mcItem: "minecraft:emerald", qty: 10 },
  { day: 13, name: "2x Golden Apples", rarity: "rare", points: 60, mcItem: "minecraft:golden_apple", qty: 2 },
  { day: 14, name: "1x Netherite Ingot", rarity: "mythic", points: 250, mcItem: "minecraft:netherite_ingot", qty: 1 },
  { day: 15, name: "20x Iron Ingots", rarity: "common", points: 30, mcItem: "minecraft:iron_ingot", qty: 20 },
  { day: 16, name: "16x Gold Ingots", rarity: "common", points: 35, mcItem: "minecraft:gold_ingot", qty: 16 },
  { day: 17, name: "5x Diamonds", rarity: "legendary", points: 100, mcItem: "minecraft:diamond", qty: 5 },
  { day: 18, name: "30x Redstone Dust", rarity: "common", points: 40, mcItem: "minecraft:redstone", qty: 30 },
  { day: 19, name: "12x Emeralds", rarity: "rare", points: 55, mcItem: "minecraft:emerald", qty: 12 },
  { day: 20, name: "1x Totem of Undying", rarity: "legendary", points: 80, mcItem: "minecraft:totem_of_undying", qty: 1 },
  { day: 21, name: "1x Enchanted Book (Mending)", rarity: "legendary", points: 90, mcItem: "minecraft:enchanted_book", qty: 1 },
  { day: 22, name: "25x Iron Ingots", rarity: "common", points: 35, mcItem: "minecraft:iron_ingot", qty: 25 },
  { day: 23, name: "20x Gold Ingots", rarity: "common", points: 40, mcItem: "minecraft:gold_ingot", qty: 20 },
  { day: 24, name: "5x Diamonds", rarity: "legendary", points: 100, mcItem: "minecraft:diamond", qty: 5 },
  { day: 25, name: "8x Ender Pearls", rarity: "rare", points: 50, mcItem: "minecraft:ender_pearl", qty: 8 },
  { day: 26, name: "15x Emeralds", rarity: "rare", points: 65, mcItem: "minecraft:emerald", qty: 15 },
  { day: 27, name: "3x Golden Apples", rarity: "rare", points: 70, mcItem: "minecraft:golden_apple", qty: 3 },
  { day: 28, name: "1x Netherite Ingot", rarity: "mythic", points: 250, mcItem: "minecraft:netherite_ingot", qty: 1 },
  { day: 29, name: "1x Nether Star", rarity: "legendary", points: 150, mcItem: "minecraft:nether_star", qty: 1 },
  { day: 30, name: "1x Elytra", rarity: "elytra", points: 500, mcItem: "minecraft:elytra", qty: 1 }
];

function getMcEasternDateString(nowDate = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(nowDate);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch (_) {}
  return nowDate.toISOString().split("T")[0];
}

function getMcDateDiffDays(todayStr, lastStr) {
  const p1 = String(todayStr || "").split("-").map(Number);
  const p2 = String(lastStr || "").split("-").map(Number);
  if (p1.length !== 3 || p2.length !== 3 || p1.some(Number.isNaN) || p2.some(Number.isNaN)) return null;
  return Math.round((Date.UTC(p1[0], p1[1] - 1, p1[2]) - Date.UTC(p2[0], p2[1] - 1, p2[2])) / (1000 * 60 * 60 * 24));
}

function isMcHoliday2x(dateStr) {
  const parts = String(dateStr || "").split("-").map(Number);
  return parts.length === 3 && parts[1] === 12 && parts[2] >= 1 && parts[2] <= 25;
}

exports.createTebexCheckout = onRequest({ cors: true, invoker: "public" }, (req, res) => {
  cors(req, res, async () => {
    if (req.method === "OPTIONS") return res.status(204).send("");
    if (req.method !== "POST") return res.status(405).json({ error: "Method Not Allowed" });

    try {
      const { packageSlug, ign = "", promoCode = "", origin = "" } = req.body || {};
      const pkg = DTS_TEBEX_PACKAGES[String(packageSlug || "").trim()];
      if (!pkg) return res.status(400).json({ error: "Invalid Tebex package slug." });

      const cleanIgn = String(ign || "").trim();
      if (cleanIgn && !/^[a-zA-Z0-9_]{1,16}$/.test(cleanIgn)) {
        return res.status(400).json({ error: "Invalid Minecraft username." });
      }

      const fallbackUrl = `https://dreamstimeskip.tebex.io/package/${pkg.slug}${cleanIgn ? `?ign=${encodeURIComponent(cleanIgn)}` : ""}`;
      const publicToken = (process.env.TEBEX_PUBLIC_TOKEN || "").trim();
      let pkgIds = {};
      try {
        if (process.env.TEBEX_PACKAGE_IDS_JSON) pkgIds = JSON.parse(process.env.TEBEX_PACKAGE_IDS_JSON);
      } catch (_) {}

      const packageId = pkgIds[pkg.slug];
      if (publicToken && packageId) {
        const siteOrigin = origin || req.headers.origin || "https://realunstoppable.store";
        const basketRes = await fetch(`https://headless.tebex.io/api/accounts/${encodeURIComponent(publicToken)}/baskets`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            complete_url: `${siteOrigin}/dts.html?tebex=complete`,
            cancel_url: `${siteOrigin}/dts.html?tebex=cancelled`,
            complete_auto_redirect: true,
            ...(cleanIgn ? { username: cleanIgn } : {})
          })
        });
        if (basketRes.ok) {
          const basketJson = await basketRes.json();
          const ident = basketJson?.data?.ident;
          if (ident) {
            await fetch(`https://headless.tebex.io/api/baskets/${encodeURIComponent(ident)}/packages`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ package_id: packageId, quantity: 1 })
            });
            if (promoCode) {
              try {
                await fetch(`https://headless.tebex.io/api/accounts/${encodeURIComponent(publicToken)}/baskets/${encodeURIComponent(ident)}/coupons`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ coupon_code: String(promoCode).trim().toUpperCase() })
                });
              } catch (_) {}
            }
            return res.status(200).json({
              mode: "embedded",
              ident,
              checkoutUrl: basketJson?.data?.links?.checkout || fallbackUrl,
              fallbackUrl,
              package: pkg
            });
          }
        }
      }

      return res.status(200).json({ mode: "hosted", url: fallbackUrl, package: pkg });
    } catch (err) {
      console.error("createTebexCheckout Error:", err);
      return res.status(500).json({ error: err.message });
    }
  });
});

exports.tebexWebhook = onRequest({ cors: true, invoker: "public" }, (req, res) => {
  cors(req, res, async () => {
    if (req.method === "OPTIONS") return res.status(204).send("");
    if (req.method !== "POST") return res.status(405).json({ error: "Method Not Allowed" });

    try {
      const secret = (process.env.TEBEX_WEBHOOK_SECRET || "").trim();
      const sig = req.headers["x-signature"];
      const rawStr = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body || {});
      if (secret) {
        if (!sig) return res.status(401).json({ error: "Missing Tebex signature." });
        const bodyHash = crypto.createHash("sha256").update(rawStr).digest("hex");
        const expected = crypto.createHmac("sha256", secret).update(bodyHash).digest("hex");
        const a = Buffer.from(String(sig), "utf8");
        const b = Buffer.from(expected, "utf8");
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          return res.status(401).json({ error: "Invalid Tebex webhook signature." });
        }
      }

      const payload = req.body || {};
      if (payload.type === "validation.webhook" && payload.id) {
        return res.status(200).json({ id: payload.id });
      }

      const db = admin.firestore();
      if (payload.type === "payment.completed" || payload.type === "recurring-payment.renewed") {
        const txId = String(payload.subject?.transaction_id || payload.id || `tebex_${Date.now()}`);
        const username = String(
          payload.subject?.customer?.username?.username ||
          payload.subject?.player?.name ||
          ""
        ).trim();
        const amount = Number(payload.subject?.price?.amount || 0);
        await db.collection("tebex_orders").doc(txId).set({
          transactionId: txId,
          type: payload.type,
          minecraftUsername: username,
          amount,
          currency: payload.subject?.price?.currency || "USD",
          products: payload.subject?.products || [],
          receivedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        if (username) {
          const linkSnap = await db.collection("minecraft_links").doc(username.toLowerCase()).get();
          const uid = linkSnap.exists ? linkSnap.data()?.uid : null;
          if (uid) {
            const userSnap = await db.collection("users").doc(uid).get();
            const currentPts = Number(userSnap.exists ? userSnap.data()?.pointsBalance : 0) || 0;
            const bonusPts = Math.max(0, Math.floor(amount * 10));
            await db.collection("users").doc(uid).set({
              tebexLastPurchaseAt: admin.firestore.FieldValue.serverTimestamp(),
              tebexLastTransactionId: txId,
              pointsBalance: currentPts + bonusPts
            }, { merge: true });
          }
        }
      }

      return res.status(200).json({ received: true });
    } catch (err) {
      console.error("tebexWebhook Error:", err);
      return res.status(500).json({ error: err.message });
    }
  });
});

exports.recordMinecraftLogin = onRequest({ cors: true, invoker: "public" }, (req, res) => {
  cors(req, res, async () => {
    if (req.method === "OPTIONS") return res.status(204).send("");
    if (req.method !== "POST") return res.status(405).json({ error: "Method Not Allowed" });

    try {
      const serverKey = (process.env.MINECRAFT_SERVER_API_KEY || "").trim();
      const providedKey = String(
        req.headers["x-mc-server-key"] ||
        (req.headers.authorization?.startsWith("Server ") ? req.headers.authorization.slice(7) : "")
      ).trim();

      if (!serverKey) {
        return res.status(503).json({ error: "MINECRAFT_SERVER_API_KEY is not configured." });
      }
      const a = Buffer.from(providedKey, "utf8");
      const b = Buffer.from(serverKey, "utf8");
      if (!providedKey || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ error: "Unauthorized Minecraft server key." });
      }

      const { ign = "", uuid = "", serverHost = "dts.realunstoppable.store", loginDate = "" } = req.body || {};
      const cleanIgn = String(ign).trim();
      if (!/^[a-zA-Z0-9_]{1,16}$/.test(cleanIgn)) {
        return res.status(400).json({ error: "Valid Minecraft IGN (1-16 chars) is required." });
      }

      const db = admin.firestore();
      const normalizedIgn = cleanIgn.toLowerCase();
      const todayStr = /^\d{4}-\d{2}-\d{2}$/.test(String(loginDate)) ? String(loginDate) : getMcEasternDateString();

      const result = await db.runTransaction(async (tx) => {
        const streakRef = db.collection("minecraft_login_streaks").doc(normalizedIgn);
        const linkRef = db.collection("minecraft_links").doc(normalizedIgn);
        const [streakSnap, linkSnap] = await Promise.all([tx.get(streakRef), tx.get(linkRef)]);
        const prev = streakSnap.exists ? streakSnap.data() : {};
        const link = linkSnap.exists ? linkSnap.data() : null;
        const linkedUid = link?.uid || null;

        let userRef = null;
        let userData = null;
        let rankMultiplier = 1;
        if (linkedUid) {
          userRef = db.collection("users").doc(linkedUid);
          const userSnap = await tx.get(userRef);
          userData = userSnap.exists ? userSnap.data() : {};
          const level = String(userData?.membershipLevel || userData?.plan || "").toLowerCase();
          if (level.includes("elite") || level.includes("ultimate")) rankMultiplier = 2;
          else if (level.includes("club") || level.includes("premium")) rankMultiplier = 1.5;
        }

        const prevStreak = Number(prev.currentStreak || userData?.minecraftLoginStreak?.currentStreak || 0);
        const bestStreak = Math.max(prevStreak, Number(prev.bestStreak || userData?.minecraftLoginStreak?.bestStreak || 0));
        const totalLogins = Number(prev.totalLogins || 0);
        const lastLoginDate = prev.lastLoginDate || userData?.minecraftLoginStreak?.lastLoginDate || "";
        const holiday2x = isMcHoliday2x(todayStr);
        const multiplier = rankMultiplier * (holiday2x ? 2 : 1);

        const alreadyLoggedToday = Boolean(lastLoginDate && lastLoginDate === todayStr);
        let newStreak = prevStreak || 1;
        let newBest = Math.max(bestStreak, newStreak);
        let pointsAwarded = 0;

        if (!alreadyLoggedToday) {
          const diff = lastLoginDate ? getMcDateDiffDays(todayStr, lastLoginDate) : null;
          newStreak = diff === 1 ? prevStreak + 1 : 1;
          newBest = Math.max(bestStreak, newStreak);
        }

        const reward = MC_LOGIN_REWARDS_30[(Math.max(1, newStreak) - 1) % MC_LOGIN_REWARDS_30.length];
        if (!alreadyLoggedToday) {
          const weeklyBonus = newStreak % 7 === 0 ? 50 : 0;
          pointsAwarded = Math.round(((reward?.points || 20) + weeklyBonus) * multiplier);
        }

        const commands = !alreadyLoggedToday && reward?.mcItem
          ? [`give ${cleanIgn} ${reward.mcItem} ${reward.qty || 1}`]
          : [];

        tx.set(streakRef, {
          ign: cleanIgn,
          normalizedIgn,
          uuid: uuid || prev.uuid || null,
          uid: linkedUid,
          serverHost,
          currentStreak: newStreak,
          bestStreak: newBest,
          totalLogins: totalLogins + 1,
          lastLoginDate: todayStr,
          lastRewardName: reward.name,
          isHoliday2x: holiday2x,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        if (linkSnap.exists) {
          tx.set(linkRef, {
            minecraftLoginStreak: {
              currentStreak: newStreak,
              bestStreak: newBest,
              totalLogins: totalLogins + 1,
              lastLoginDate: todayStr,
              serverHost,
              isHoliday2x: holiday2x
            }
          }, { merge: true });
        }

        if (userRef && userData) {
          tx.set(userRef, {
            pointsBalance: (Number(userData.pointsBalance) || 0) + pointsAwarded,
            minecraftLoginStreak: {
              ign: cleanIgn,
              currentStreak: newStreak,
              bestStreak: newBest,
              totalLogins: totalLogins + 1,
              lastLoginDate: todayStr,
              lastRewardName: reward.name,
              serverHost,
              isHoliday2x: holiday2x,
              syncedAt: new Date().toISOString()
            }
          }, { merge: true });

          if (pointsAwarded > 0) {
            tx.set(db.collection("reward_transactions").doc(), {
              userId: linkedUid,
              amount: pointsAwarded,
              reason: `Minecraft Server Login Streak (Day ${newStreak}${holiday2x ? " • 2X Holiday" : ""})`,
              source: "minecraft_server",
              createdAt: admin.firestore.FieldValue.serverTimestamp()
            });
          }
        }

        return {
          success: true,
          ign: cleanIgn,
          linked: Boolean(linkedUid),
          alreadyLoggedToday,
          previousStreak: prevStreak,
          currentStreak: newStreak,
          bestStreak: newBest,
          totalLogins: totalLogins + 1,
          lastLoginDate: todayStr,
          isHoliday2x: holiday2x,
          multiplier,
          pointsAwarded,
          reward,
          commands
        };
      });

      return res.status(200).json(result);
    } catch (err) {
      console.error("recordMinecraftLogin Error:", err);
      return res.status(500).json({ error: err.message });
    }
  });
});

exports.getMinecraftLoginStreak = onRequest({ cors: true, invoker: "public" }, (req, res) => {
  cors(req, res, async () => {
    if (req.method === "OPTIONS") return res.status(204).send("");
    if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "Method Not Allowed" });

    try {
      const db = admin.firestore();
      let cleanIgn = String((req.method === "POST" ? req.body?.ign : req.query?.ign) || "").trim();
      const todayStr = getMcEasternDateString();

      if (!cleanIgn && req.headers.authorization?.startsWith("Bearer ")) {
        const decoded = await admin.auth().verifyIdToken(req.headers.authorization.split("Bearer ")[1]);
        const userSnap = await db.collection("users").doc(decoded.uid).get();
        const userData = userSnap.exists ? userSnap.data() : {};
        cleanIgn = String(userData?.socials?.minecraft || userData?.minecraftUsername || "").trim();
        if (!cleanIgn) {
          return res.status(200).json({
            linked: false,
            ign: "",
            currentStreak: 0,
            bestStreak: 0,
            totalLogins: 0,
            todayStr,
            isHoliday2x: isMcHoliday2x(todayStr),
            nextReward: MC_LOGIN_REWARDS_30[0]
          });
        }
      }

      if (!/^[a-zA-Z0-9_]{1,16}$/.test(cleanIgn)) {
        return res.status(400).json({ error: "Provide valid Minecraft IGN or Bearer token." });
      }

      const key = cleanIgn.toLowerCase();
      const [streakSnap, linkSnap] = await Promise.all([
        db.collection("minecraft_login_streaks").doc(key).get(),
        db.collection("minecraft_links").doc(key).get()
      ]);

      const sData = streakSnap.exists ? streakSnap.data() : {};
      const lData = linkSnap.exists ? linkSnap.data() : {};
      const streak = Number(sData.currentStreak || lData?.minecraftLoginStreak?.currentStreak || 0);
      const bestStreak = Number(sData.bestStreak || lData?.minecraftLoginStreak?.bestStreak || streak);
      const totalLogins = Number(sData.totalLogins || lData?.minecraftLoginStreak?.totalLogins || 0);
      const lastLoginDate = sData.lastLoginDate || lData?.minecraftLoginStreak?.lastLoginDate || "";
      const nextDay = lastLoginDate === todayStr ? streak : streak + 1;

      return res.status(200).json({
        ign: lData.minecraftUsername || sData.ign || cleanIgn,
        linked: Boolean(lData.uid || sData.uid),
        currentStreak: streak,
        bestStreak,
        totalLogins,
        lastLoginDate,
        todayCompleted: lastLoginDate === todayStr,
        todayStr,
        serverHost: sData.serverHost || "dts.realunstoppable.store",
        isHoliday2x: isMcHoliday2x(todayStr),
        nextReward: MC_LOGIN_REWARDS_30[(Math.max(1, nextDay) - 1) % MC_LOGIN_REWARDS_30.length]
      });
    } catch (err) {
      console.error("getMinecraftLoginStreak Error:", err);
      return res.status(500).json({ error: err.message });
    }
  });
});
