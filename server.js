import dotenv from "dotenv";
dotenv.config({ path: [".env.local", ".env"] });

import express from "express";
import crypto from "crypto";
import cors from "cors";
import Stripe from "stripe";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs/promises";
import { handleTelemetryIngest, handleConsentRecord, handleAdminPerformanceMetrics } from "./dist/lib/telemetry-server.js";
import { getExportableAudienceCohort } from "./dist/lib/google-ads-sync.js";
import { createMedixlyCheckoutSession, handleMedixlyWebhookEvent } from "./backend/medixly-stripe-handler.js";
import { adminDb, admin, FieldValue } from "./dist/lib/firebase-admin.js";
import { STRIPE_PRODUCTS, getStripePriceId } from "./js/stripe-config.js";
import { validateSeasonalPromoCode } from "./js/holiday-promo.js";
import { getTebexPackageBySlug, buildTebexPackageUrl, isValidMinecraftIgn } from "./js/tebex-store.js";
import {
  MC_SERVER_IP,
  getEasternDateString,
  isHoliday2xWindow,
  getRewardForStreakDay,
  computeMinecraftLoginStreakUpdate
} from "./js/minecraft-streak-utils.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());

// Cross-Origin Isolation headers for SharedArrayBuffer and AudioWorklet support
app.use((req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  next();
});

app.use(express.json({
  limit: "64kb",
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));

// Explicit ads.txt route for Google AdSense crawler verification
app.get('/ads.txt', (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(__dirname, 'ads.txt'));
});

// Explicit sitemap.xml route for search engine & AdSense indexing
app.get('/sitemap.xml', (req, res) => {
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(__dirname, 'sitemap.xml'));
});

// Explicit robots.txt route
app.get('/robots.txt', (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(__dirname, 'robots.txt'));
});

// First-Party Telemetry & Consent Pipeline Endpoints
app.post("/api/v1/telemetry", handleTelemetryIngest);
app.post("/api/v1/consent", handleConsentRecord);
app.get("/api/v1/admin/performance", handleAdminPerformanceMetrics);
app.get("/api/v1/audiences/:segment", async (req, res) => {
  try {
    const cohort = await getExportableAudienceCohort(req.params.segment);
    if (req.query.format === "csv") {
      res.setHeader("Content-Type", "text/csv");
      res.send(cohort.csv);
    } else {
      res.json(cohort);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Helper to parse cookies
function parseCookies(request) {
    const list = {};
    const cookieHeader = request.headers?.cookie;
    if (!cookieHeader) return list;

    cookieHeader.split(`;`).forEach(function(cookie) {
        let [ name, ...rest] = cookie.split(`=`);
        name = name?.trim();
        if (!name) return;
        const value = rest.join(`=`).trim();
        if (!value) return;
        list[name] = decodeURIComponent(value);
    });
    return list;
}

// Middleware to serve HTML files and strip ads for premium users
app.use(async (req, res, next) => {
  let reqPath = req.path;
  if (reqPath === '/') reqPath = '/index.html';
  if (reqPath === '/dts') reqPath = '/dts.html';
  if (reqPath === '/store') reqPath = '/store.html';

  // Medixly Membership & Pricing routes
  if (reqPath === '/medixly' || reqPath === '/medixly/') {
    if (req.query && (req.query.player === 'true' || req.query.stream === 'true')) {
      reqPath = '/medixly.html';
    } else {
      reqPath = '/medixly-pricing.html';
    }
  }
  if (reqPath === '/medixly/pricing' || reqPath === '/medixly-pricing' || reqPath === '/pricing') {
    reqPath = '/medixly-pricing.html';
  }
  if (reqPath === '/medixly/player' || reqPath === '/medixly/stream' || reqPath === '/medixly/app') {
    reqPath = '/medixly.html';
  }
  if (reqPath === '/medixly/hits') {
    reqPath = '/medixly-hits.html';
  }
  if (reqPath === '/medixly/artists') {
    reqPath = '/medixly-artists.html';
  }

  // Medixly For Editors Workspace routes
  if (reqPath === '/editors' || reqPath === '/for-editors' || reqPath === '/medixly/editors' || reqPath === '/medixly-editors') {
    reqPath = '/medixly-editors.html';
  }

  // Medixly Desktop Native App Download Routes
  if (reqPath === '/download/mac' || reqPath === '/download/macos') {
    const dmgPath = path.join(__dirname, 'dist-desktop', 'Medixly-1.1.0-arm64.dmg');
    res.download(dmgPath, 'Medixly-1.1.0-arm64.dmg', (err) => {
      if (err && !res.headersSent) {
        res.redirect('/dist-desktop/Medixly-1.1.0-arm64.dmg');
      }
    });
    return;
  }
  if (reqPath === '/download/windows' || reqPath === '/download/win') {
    const exePath = path.join(__dirname, 'dist-desktop', 'Medixly-Setup.exe');
    res.download(exePath, 'Medixly-Setup.exe', (err) => {
      if (err && !res.headersSent) {
        res.redirect('/dist-desktop/Medixly-1.1.0-arm64.dmg');
      }
    });
    return;
  }

  // Internal Ad Screen-Recording Preview Scene routes
  if (reqPath === '/ad-preview' || reqPath === '/ad-preview/') {
    reqPath = '/ad-preview.html';
  }
  if (reqPath === '/ad-preview-1' || reqPath === '/ad-preview-1/') {
    reqPath = '/ad-preview-1.html';
  }
  if (reqPath === '/ad-preview-2' || reqPath === '/ad-preview-2/') {
    reqPath = '/ad-preview-2.html';
  }
  if (reqPath === '/ad-preview-3' || reqPath === '/ad-preview-3/') {
    reqPath = '/ad-preview-3.html';
  }
  if (reqPath === '/ad-preview-4' || reqPath === '/ad-preview-4/') {
    reqPath = '/ad-preview-4.html';
  }
  if (reqPath === '/ad-preview-5' || reqPath === '/ad-preview-5/') {
    reqPath = '/ad-preview-5.html';
  }
  if (reqPath === '/ad-preview-6' || reqPath === '/ad-preview-6/') {
    reqPath = '/ad-preview-6.html';
  }
  if (reqPath === '/ad-preview-7' || reqPath === '/ad-preview-7/') {
    reqPath = '/ad-preview-7.html';
  }
  if (reqPath === '/ad-preview-8' || reqPath === '/ad-preview-8/') {
    reqPath = '/ad-preview-8.html';
  }
  if (reqPath === '/ad-preview-9' || reqPath === '/ad-preview-9/') {
    reqPath = '/ad-preview-9.html';
  }
  if (reqPath === '/ad-preview-showcase' || reqPath === '/ad-preview-showcase/' || reqPath === '/ad-preview-10' || reqPath === '/ad-preview-10/') {
    reqPath = '/ad-preview.html';
  }
  
  if (reqPath.endsWith('.html')) {
    try {
      // Security: prevent directory traversal
      // Express req.path is generally decoded, but try-catch decodeURIComponent for extra safety against encoded malicious payloads like %2f
      let decodedPath = reqPath;
      try {
        decodedPath = decodeURIComponent(reqPath);
      } catch (e) {
        // Fallback to original reqPath if it contains invalid URI sequences like % that can't be decoded
      }

      if (decodedPath.indexOf('\0') !== -1) return res.status(400).send('Bad Request');

      // Convert to relative path by stripping leading slashes or prepending dot so path.resolve uses __dirname correctly
      const relativePath = '.' + (decodedPath.startsWith('/') ? decodedPath : '/' + decodedPath);
      const filePath = path.resolve(__dirname, relativePath);

      // Ensure the resolved path stays within the base directory
      if (!filePath.startsWith(__dirname + path.sep) && filePath !== __dirname) {
        return res.status(403).send('Forbidden');
      }

      let html = await fs.readFile(filePath, 'utf8');
      
      const cookies = parseCookies(req);
      const isPremium = cookies['tier'] === 'premium';
      
      if (isPremium) {
        // Strip Google AdSense script tags
        html = html.replace(/<script[^>]*adsbygoogle[^>]*><\/script>/gi, '');
        // Strip custom ad slot blocks defined by comments
        html = html.replace(/<!-- AD_SLOT_START -->[\s\S]*?<!-- AD_SLOT_END -->/g, '');
        // Strip ad containers class (safe greedy regex matching)
        html = html.replace(/<div[^>]*class="[^"]*ad-container[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '');
      }
      
      res.send(html);
      return;
    } catch (err) {
      // If file not found or other error, fallback to express.static
      return next();
    }
  }
  next();
});

// Serve static files from the root directory to fix absolute paths in HTML files
app.use(express.static(__dirname));

if (!process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET) {
  console.warn("WARNING: STRIPE_SECRET_KEY / STRIPE_SECRET environment variable is missing.");
}
const stripeSecretKey = process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET || 'sk_test_mock';
const stripe = new Stripe(stripeSecretKey);

app.post(["/create-checkout-session", "/api/create-checkout-session"], async (req, res) => {
  const { plan, project, billingCycle, mode, successUrl, cancelUrl, email, uid, cart, orderDetails } = req.body || {};
  const origin = req.headers.origin || (req.headers.host ? `${req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${req.headers.host}` : 'https://realunstoppable.store');
  const isLive = Boolean(stripeSecretKey && stripeSecretKey.startsWith("sk_live_"));

  // Check if this is a shop cart order
  const isShopOrder = Boolean(cart && typeof cart === "object" && Object.keys(cart).length > 0);

  // 1. Shop Cart Checkout (Merchandise / Physical Gear)
  if (isShopOrder) {
    try {
      const lineItems = [];
      for (const [productId, quantity] of Object.entries(cart)) {
        const qty = Math.max(1, parseInt(quantity, 10) || 1);
        const mappedPriceId = getStripePriceId(productId, isLive);

        if (mappedPriceId) {
          lineItems.push({
            price: mappedPriceId,
            quantity: qty,
          });
        } else {
          // Fallback to price_data
          lineItems.push({
            price_data: {
              currency: "usd",
              product_data: {
                name: productId,
                images: ["https://realunstoppable.store/images/UnstoppableHoodieModel300x300.png"],
              },
              unit_amount: 2000,
            },
            quantity: qty,
          });
        }
      }

      const sessionPayload = {
        mode: "payment",
        customer_email: (email || orderDetails?.email) && (email || orderDetails?.email).includes("@") ? (email || orderDetails?.email) : undefined,
        line_items: lineItems,
        allow_promotion_codes: true,
        success_url: successUrl || `${origin}/success.html?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: cancelUrl || `${origin}/cart.html?canceled=true`,
        metadata: {
          uid: uid || "guest",
          orderType: "shop",
          project: project || "unstoppable",
          cart: JSON.stringify(cart),
          orderDetails: JSON.stringify(orderDetails || {}),
        },
      };

      const rawPromo = (orderDetails && orderDetails.appliedPromo ? String(orderDetails.appliedPromo) : "").trim().toUpperCase();
      if (rawPromo && stripeSecretKey !== "sk_test_mock") {
        try {
          const existingPromos = await stripe.promotionCodes.list({ code: rawPromo, active: true, limit: 1 });
          if (existingPromos && existingPromos.data && existingPromos.data.length > 0) {
            sessionPayload.discounts = [{ promotion_code: existingPromos.data[0].id }];
            delete sessionPayload.allow_promotion_codes;
          } else {
            const seasonal = validateSeasonalPromoCode(rawPromo);
            if (seasonal.isSeasonal && seasonal.valid && seasonal.discountPercent > 0) {
              const coupon = await stripe.coupons.create({
                percent_off: seasonal.discountPercent,
                duration: "once",
                name: `${rawPromo} (${seasonal.discountPercent}% Off)`
              });
              sessionPayload.discounts = [{ coupon: coupon.id }];
              delete sessionPayload.allow_promotion_codes;
            }
          }
        } catch (promoErr) {
          console.warn("Notice: Skipping automatic Stripe discount attachment:", promoErr.message);
        }
      }

      // Frictionless: Apple Pay, Google Pay, Link, and Cards enabled automatically
      const session = await stripe.checkout.sessions.create(sessionPayload);

      return res.json({ url: session.url, sessionId: session.id });
    } catch (err) {
      console.error("Shop checkout session error:", err.message);
      return res.status(500).json({ error: err.message });
    }
  }

  // 2. Medixly Membership Dynamic Promotion Checkout
  if (project === "medixly" || (plan && (plan.toLowerCase() === "premium" || plan.toLowerCase() === "ultra") && project !== "dreamstimeskip")) {
    try {
      const result = await createMedixlyCheckoutSession({
        plan,
        billingCycle,
        mode,
        uid,
        email,
        successUrl,
        cancelUrl,
        origin,
        stripeClient: stripe
      });
      return res.json({ url: result.url, sessionId: result.sessionId, lockedPrice: result.lockedPrice });
    } catch (err) {
      console.error("Medixly checkout error:", err.message);
      return res.status(500).json({ error: err.message });
    }
  }

  // 3. Dreams TimeSkip Memberships (Premium / Ultimate)
  if (project === "dreamstimeskip") {
    try {
      const normPlan = (plan || "premium").toLowerCase();
      const priceId = normPlan === "ultimate"
        ? (getStripePriceId('dts-membership-ultimate', isLive) || (isLive ? 'price_1UW1NEBmfNp1AIyknbvhS9fC' : 'price_1UW1GcBp2C5GdKaKm5lG0dzc'))
        : (getStripePriceId('dts-membership-premium', isLive) || (isLive ? 'price_1UW1NBBmfNp1AIyk1eR6xFyQ' : 'price_1UW1GaBp2C5GdKaKPXdGnGFq'));

      let effectiveUid = uid;
      let effectiveEmail = email;

      const authHeader = req.headers.authorization;
      if ((!effectiveUid || !effectiveEmail) && authHeader && authHeader.startsWith("Bearer ")) {
        try {
          const decoded = await admin.auth().verifyIdToken(authHeader.split("Bearer ")[1]);
          if (decoded) {
            effectiveUid = effectiveUid || decoded.uid;
            effectiveEmail = effectiveEmail || decoded.email;
          }
        } catch (_) {}
      }

      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer_email: effectiveEmail && effectiveEmail.includes("@") ? effectiveEmail : undefined,
        client_reference_id: effectiveUid && effectiveUid !== "unknown" && effectiveUid !== "guest" ? effectiveUid : undefined,
        line_items: [{ price: priceId, quantity: 1 }],
        allow_promotion_codes: true,
        success_url: successUrl || `${origin}/success.html?session_id={CHECKOUT_SESSION_ID}&plan=${normPlan}`,
        cancel_url: cancelUrl || `${origin}/cart.html?canceled=true`,
        metadata: {
          uid: effectiveUid || "unknown",
          planName: normPlan === "ultimate" ? "Ultimate" : "Premium",
          project: "dreamstimeskip",
        },
      });

      return res.json({ url: session.url, sessionId: session.id });
    } catch (err) {
      console.error("DTS checkout session error:", err.message);
      return res.status(500).json({ error: err.message });
    }
  }

  // 4. Default / Generic Subscriptions
  try {
    const priceId =
      plan === "Business Pro"
        ? (isLive ? "price_1UJifEBmfNp1AIykML2Y8VLE" : "price_1THHbVBp2C5GdKaKvCVoMf1X")
        : (isLive ? "price_1UJifGBmfNp1AIykFdVlMS1x" : "price_1THHYPBp2C5GdKaKxNpqndNE");

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer_email: email && email.includes("@") ? email : undefined,
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      success_url: successUrl || `${origin}?success=true`,
      cancel_url: cancelUrl || `${origin}?canceled=true`,
      metadata: {
        uid: uid || "unknown",
        planName: plan || "Pro",
        project: project || "ezmanage",
      },
    });

    res.json({ url: session.url, sessionId: session.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Comprehensive Stripe Webhook Handler (Shop orders, Medixly, DTS Memberships)
app.post(["/stripe-webhook", "/api/stripe-webhook"], async (req, res) => {
  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  let event;

  try {
    if (webhookSecret && sig && req.rawBody) {
      event = stripe.webhooks.constructEvent(req.rawBody, sig, webhookSecret);
    } else {
      event = req.body;
    }
  } catch (err) {
    console.error("Webhook signature verification failed:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    const eventType = event.type;
    const session = event.data?.object;
    const metadata = session?.metadata || {};

    // 1. If Medixly event, let Medixly handler process it
    if (metadata.project === "medixly") {
      const result = await handleMedixlyWebhookEvent({
        event,
        adminDb: typeof adminDb !== "undefined" ? adminDb : null,
        FieldValue: typeof FieldValue !== "undefined" ? FieldValue : null,
        stripeClient: stripe
      });
      return res.json({ received: true, ...result });
    }

    // 2. Shop Order Processing
    if (eventType === "checkout.session.completed" && (metadata.orderType === "shop" || metadata.cart)) {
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
        userId: metadata.uid || "guest",
        userEmail: session.customer_details?.email || session.customer_email || orderDetails.email || "",
        items: cart,
        status: "Paid",
        total: total,
        shippingInfo: orderDetails.shippingInfo || session.shipping_details || {},
        paymentStatus: "Paid via Stripe Checkout (" + (session.payment_intent || session.id) + ")",
        stripeSessionId: session.id,
        appliedPromo: orderDetails.appliedPromo || "",
        earnedPoints: Math.floor(total * 10),
        sourceSite: metadata.project || "unstoppable",
      };

      if (typeof adminDb !== "undefined" && adminDb) {
        const orderDocRef = adminDb.collection("orders").doc(`${metadata.uid || "guest"}_${Date.now()}`);
        await orderDocRef.set({
          ...fullOrder,
          orderDate: FieldValue ? FieldValue.serverTimestamp() : new Date(),
        });

        // Update product stock / ordered counts
        for (const [productId, quantity] of Object.entries(cart)) {
          const qty = parseInt(quantity, 10) || 1;
          const statRef = adminDb.collection("product_stats").doc(productId);
          await statRef.set({
            orderedCount: FieldValue ? FieldValue.increment(qty) : qty,
            lastUpdated: FieldValue ? FieldValue.serverTimestamp() : new Date(),
          }, { merge: true });
        }
      }

      console.log(`✓ Webhook recorded shop order ${orderId} ($${total.toFixed(2)})`);
      return res.json({ received: true, orderId });
    }

    // 3. Dreams TimeSkip Membership Processing
    if (eventType === "checkout.session.completed" && metadata.project === "dreamstimeskip") {
      const uid = metadata.uid;
      const planName = metadata.planName || "Premium";
      if (typeof adminDb !== "undefined" && adminDb && uid && uid !== "unknown" && uid !== "guest") {
        await adminDb.collection("users").doc(uid).set({
          membershipLevel: planName,
          plan: planName,
          subscription: {
            status: "active",
            customerId: session.customer || null,
            subscriptionId: session.subscription || null,
          }
        }, { merge: true });
      }
      return res.json({ received: true, project: "dreamstimeskip" });
    }

    return res.json({ received: true });
  } catch (err) {
    console.error("Webhook processing error:", err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ========================================================
// TEBEX STOREFRONT CHECKOUT BASKET & WEBHOOK ROUTES
// ========================================================
app.post("/api/tebex/checkout", async (req, res) => {
  try {
    const { packageSlug, ign = "", promoCode = "", origin = "" } = req.body || {};
    const pkg = getTebexPackageBySlug(packageSlug);
    if (!pkg) {
      return res.status(400).json({ error: "Invalid Tebex package slug." });
    }

    const cleanIgn = String(ign || "").trim();
    if (cleanIgn && !isValidMinecraftIgn(cleanIgn)) {
      return res.status(400).json({ error: "Invalid Minecraft username format." });
    }

    const fallbackUrl = buildTebexPackageUrl(pkg.slug, cleanIgn);
    const publicToken = (process.env.TEBEX_PUBLIC_TOKEN || "").trim();
    let packageIdMap = {};
    try {
      if (process.env.TEBEX_PACKAGE_IDS_JSON) {
        packageIdMap = JSON.parse(process.env.TEBEX_PACKAGE_IDS_JSON);
      }
    } catch (_) {}

    const packageId = packageIdMap[pkg.slug];
    if (publicToken && packageId) {
      const siteOrigin = origin || req.headers.origin || "https://realunstoppable.store";
      const basketResp = await fetch(`https://headless.tebex.io/api/accounts/${encodeURIComponent(publicToken)}/baskets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          complete_url: `${siteOrigin}/dts.html?tebex=complete`,
          cancel_url: `${siteOrigin}/dts.html?tebex=cancelled`,
          complete_auto_redirect: true,
          ...(cleanIgn ? { username: cleanIgn } : {})
        })
      });

      if (basketResp.ok) {
        const basketData = await basketResp.json();
        const ident = basketData?.data?.ident;
        if (ident) {
          await fetch(`https://headless.tebex.io/api/baskets/${encodeURIComponent(ident)}/packages`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ package_id: packageId, quantity: 1 })
          });
          if (promoCode) {
            const promoCheck = validateSeasonalPromoCode(promoCode);
            if (promoCheck.valid) {
              try {
                await fetch(`https://headless.tebex.io/api/accounts/${encodeURIComponent(publicToken)}/baskets/${encodeURIComponent(ident)}/coupons`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ coupon_code: promoCheck.code })
                });
              } catch (_) {}
            }
          }
          return res.json({
            mode: "embedded",
            ident,
            checkoutUrl: basketData?.data?.links?.checkout || fallbackUrl,
            fallbackUrl,
            package: pkg
          });
        }
      }
    }

    return res.json({
      mode: "hosted",
      url: fallbackUrl,
      package: pkg
    });
  } catch (err) {
    console.error("Tebex checkout error:", err.message);
    return res.status(500).json({ error: err.message });
  }
});

app.post("/api/tebex/webhook", async (req, res) => {
  try {
    const webhookSecret = (process.env.TEBEX_WEBHOOK_SECRET || "").trim();
    const signature = req.headers["x-signature"];
    const rawStr = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body || {});

    if (webhookSecret) {
      if (!signature) {
        return res.status(401).json({ error: "Missing Tebex signature." });
      }
      const bodyHash = crypto.createHash("sha256").update(rawStr).digest("hex");
      const expectedSig = crypto.createHmac("sha256", webhookSecret).update(bodyHash).digest("hex");
      const a = Buffer.from(String(signature), "utf8");
      const b = Buffer.from(expectedSig, "utf8");
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ error: "Invalid Tebex webhook signature." });
      }
    }

    const payload = req.body || {};
    if (payload.type === "validation.webhook" && payload.id) {
      return res.json({ id: payload.id });
    }

    if (typeof adminDb !== "undefined" && adminDb && (payload.type === "payment.completed" || payload.type === "recurring-payment.renewed")) {
      const txId = String(payload.subject?.transaction_id || payload.id || `tebex_${Date.now()}`);
      const username = String(
        payload.subject?.customer?.username?.username ||
        payload.subject?.player?.name ||
        ""
      ).trim();
      const amount = Number(payload.subject?.price?.amount || 0);
      const normalizedIgn = username.toLowerCase();

      await adminDb.collection("tebex_orders").doc(txId).set({
        transactionId: txId,
        type: payload.type,
        minecraftUsername: username,
        amount,
        currency: payload.subject?.price?.currency || "USD",
        products: payload.subject?.products || [],
        receivedAt: FieldValue ? FieldValue.serverTimestamp() : new Date()
      }, { merge: true });

      if (normalizedIgn) {
        const linkSnap = await adminDb.collection("minecraft_links").doc(normalizedIgn).get();
        const linkedUid = linkSnap.exists ? linkSnap.data()?.uid : null;
        if (linkedUid) {
          const pts = Math.max(0, Math.floor(amount * 10));
          await adminDb.collection("users").doc(linkedUid).set({
            tebexLastPurchaseAt: FieldValue ? FieldValue.serverTimestamp() : new Date(),
            tebexLastTransactionId: txId,
            ...(pts > 0 && FieldValue ? { pointsBalance: FieldValue.increment(pts) } : {})
          }, { merge: true });
        }
      }
    }

    return res.json({ received: true });
  } catch (err) {
    console.error("Tebex webhook error:", err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ========================================================
// LIVE MINECRAFT SERVER LOGIN STREAK API ROUTES
// ========================================================
app.post("/api/minecraft/login", async (req, res) => {
  try {
    const serverKey = (process.env.MINECRAFT_SERVER_API_KEY || "").trim();
    const providedKey = String(
      req.headers["x-mc-server-key"] ||
      (req.headers.authorization?.startsWith("Server ") ? req.headers.authorization.slice(7) : "")
    ).trim();

    if (!serverKey) {
      return res.status(503).json({ error: "MINECRAFT_SERVER_API_KEY is not configured on the backend." });
    }
    const a = Buffer.from(providedKey, "utf8");
    const b = Buffer.from(serverKey, "utf8");
    if (!providedKey || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: "Unauthorized Minecraft server key." });
    }

    const { ign = "", uuid = "", serverHost = MC_SERVER_IP, loginDate = "" } = req.body || {};
    const cleanIgn = String(ign).trim();
    if (!isValidMinecraftIgn(cleanIgn)) {
      return res.status(400).json({ error: "Valid Minecraft IGN (1-16 chars) is required." });
    }
    if (!adminDb) {
      return res.status(503).json({ error: "Firestore Admin SDK unavailable." });
    }

    const normalizedIgn = cleanIgn.toLowerCase();
    const todayStr = /^\d{4}-\d{2}-\d{2}$/.test(String(loginDate)) ? String(loginDate) : getEasternDateString();

    const result = await adminDb.runTransaction(async (tx) => {
      const streakRef = adminDb.collection("minecraft_login_streaks").doc(normalizedIgn);
      const linkRef = adminDb.collection("minecraft_links").doc(normalizedIgn);
      const [streakSnap, linkSnap] = await Promise.all([tx.get(streakRef), tx.get(linkRef)]);

      const prevData = streakSnap.exists ? streakSnap.data() : {};
      const linkData = linkSnap.exists ? linkSnap.data() : null;
      const linkedUid = linkData?.uid || null;

      let userRef = null;
      let userData = null;
      let rankMultiplier = 1;
      if (linkedUid) {
        userRef = adminDb.collection("users").doc(linkedUid);
        const userSnap = await tx.get(userRef);
        userData = userSnap.exists ? userSnap.data() : {};
        const level = String(userData?.membershipLevel || userData?.plan || "").toLowerCase();
        if (level.includes("elite") || level.includes("ultimate")) rankMultiplier = 2;
        else if (level.includes("club") || level.includes("premium")) rankMultiplier = 1.5;
      }

      const update = computeMinecraftLoginStreakUpdate({
        prevStreak: prevData.currentStreak || userData?.minecraftLoginStreak?.currentStreak || 0,
        bestStreak: prevData.bestStreak || userData?.minecraftLoginStreak?.bestStreak || 0,
        totalLogins: prevData.totalLogins || 0,
        lastLoginDate: prevData.lastLoginDate || userData?.minecraftLoginStreak?.lastLoginDate || "",
        todayStr,
        rankMultiplier,
        ign: cleanIgn
      });

      const streakPayload = {
        ign: cleanIgn,
        normalizedIgn,
        uuid: uuid || prevData.uuid || null,
        uid: linkedUid,
        serverHost,
        currentStreak: update.currentStreak,
        bestStreak: update.bestStreak,
        totalLogins: update.totalLogins,
        lastLoginDate: update.lastLoginDate,
        lastRewardName: update.reward?.name || null,
        lastRewardDay: update.currentStreak,
        isHoliday2x: update.isHoliday2x,
        updatedAt: FieldValue ? FieldValue.serverTimestamp() : new Date()
      };

      tx.set(streakRef, streakPayload, { merge: true });

      if (linkSnap.exists) {
        tx.set(linkRef, {
          minecraftLoginStreak: {
            currentStreak: update.currentStreak,
            bestStreak: update.bestStreak,
            lastLoginDate: update.lastLoginDate,
            totalLogins: update.totalLogins,
            serverHost,
            isHoliday2x: update.isHoliday2x
          }
        }, { merge: true });
      }

      if (userRef && userData) {
        const nextPoints = (Number(userData.pointsBalance) || 0) + (update.pointsAwarded || 0);
        tx.set(userRef, {
          pointsBalance: nextPoints,
          minecraftLoginStreak: {
            ign: cleanIgn,
            currentStreak: update.currentStreak,
            bestStreak: update.bestStreak,
            totalLogins: update.totalLogins,
            lastLoginDate: update.lastLoginDate,
            lastRewardName: update.reward?.name || null,
            serverHost,
            isHoliday2x: update.isHoliday2x,
            syncedAt: new Date().toISOString()
          }
        }, { merge: true });

        if (update.pointsAwarded > 0) {
          const txRef = adminDb.collection("reward_transactions").doc();
          tx.set(txRef, {
            userId: linkedUid,
            amount: update.pointsAwarded,
            reason: `Minecraft Server Login Streak (Day ${update.currentStreak}${update.isHoliday2x ? " • 2X Holiday" : ""})`,
            source: "minecraft_server",
            createdAt: FieldValue ? FieldValue.serverTimestamp() : new Date()
          });
        }
      }

      return {
        success: true,
        ign: cleanIgn,
        linked: Boolean(linkedUid),
        ...update
      };
    });

    return res.json(result);
  } catch (err) {
    console.error("Minecraft login streak error:", err.message);
    return res.status(500).json({ error: err.message });
  }
});

app.get("/api/minecraft/login-streak", async (req, res) => {
  try {
    if (!adminDb) {
      return res.status(503).json({ error: "Firestore Admin SDK unavailable." });
    }
    let cleanIgn = String(req.query.ign || "").trim();
    const todayStr = getEasternDateString();

    if (!cleanIgn && req.headers.authorization?.startsWith("Bearer ") && admin) {
      const token = req.headers.authorization.slice(7);
      const decoded = await admin.auth().verifyIdToken(token);
      const userSnap = await adminDb.collection("users").doc(decoded.uid).get();
      const userData = userSnap.exists ? userSnap.data() : {};
      cleanIgn = String(userData?.socials?.minecraft || userData?.minecraftUsername || "").trim();
      if (!cleanIgn) {
        return res.json({
          linked: false,
          ign: "",
          currentStreak: 0,
          bestStreak: 0,
          totalLogins: 0,
          todayStr,
          isHoliday2x: isHoliday2xWindow(todayStr),
          nextReward: getRewardForStreakDay(1)
        });
      }
    }

    if (!isValidMinecraftIgn(cleanIgn)) {
      return res.status(400).json({ error: "Provide ?ign=<MinecraftUsername> or a Bearer token." });
    }

    const normalizedIgn = cleanIgn.toLowerCase();
    const [streakSnap, linkSnap] = await Promise.all([
      adminDb.collection("minecraft_login_streaks").doc(normalizedIgn).get(),
      adminDb.collection("minecraft_links").doc(normalizedIgn).get()
    ]);

    const sData = streakSnap.exists ? streakSnap.data() : {};
    const lData = linkSnap.exists ? linkSnap.data() : {};
    const streak = Number(sData.currentStreak || lData?.minecraftLoginStreak?.currentStreak || 0);
    const bestStreak = Number(sData.bestStreak || lData?.minecraftLoginStreak?.bestStreak || streak);
    const totalLogins = Number(sData.totalLogins || lData?.minecraftLoginStreak?.totalLogins || 0);
    const lastLoginDate = sData.lastLoginDate || lData?.minecraftLoginStreak?.lastLoginDate || "";

    return res.json({
      ign: lData.minecraftUsername || sData.ign || cleanIgn,
      linked: Boolean(lData.uid || sData.uid),
      currentStreak: streak,
      bestStreak,
      totalLogins,
      lastLoginDate,
      todayCompleted: lastLoginDate === todayStr,
      todayStr,
      serverHost: sData.serverHost || MC_SERVER_IP,
      isHoliday2x: isHoliday2xWindow(todayStr),
      nextReward: getRewardForStreakDay(lastLoginDate === todayStr ? streak : streak + 1)
    });
  } catch (err) {
    console.error("Get MC login streak error:", err.message);
    return res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
});