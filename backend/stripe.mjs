// Stripe catalog, checkout, portal and webhook for Pitch Changer.
// Amounts are the ones the pricing page already shows (the owner set them):
// Pro $4.99/mo with a $1 first month for new customers, Studio $12/mo.
// Preview charges the test key; production charges the live key.
// Never the other way around.

const PLANS = {
  pro: { amount: 499, interval: "month", name: "Pro", intro: 100 },
  "pro-annual": { amount: 4900, interval: "year", name: "Pro yearly" },
  studio: { amount: 1200, interval: "month", name: "Studio" },
  "studio-annual": { amount: 11900, interval: "year", name: "Studio yearly" },
  "pack-3": { amount: 399, interval: null, name: "3-Export Pack" },
  "pack-10": { amount: 999, interval: null, name: "10-Export Pack" },
};

const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "charge.refunded",
  "invoice.paid",
  "customer.subscription.updated",
  "customer.subscription.deleted",
];

export function paymentKey(env) {
  return env.SHIPSITE_ENVIRONMENT === "production"
    ? String(env.PAYMENT_SECRET_KEY || "")
    : String(env.PAYMENT_TEST_SECRET_KEY || "");
}

export function paymentMode(key) {
  return key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : "test";
}

export function projectId(env) {
  return String(env.SHIPSITE_PROJECT_ID || "").trim();
}

export function planOf(id) {
  return PLANS[id] || null;
}

export function planIds() {
  return Object.keys(PLANS);
}

function formBody(params, prefix = "") {
  const parts = [];
  for (const [key, value] of Object.entries(params)) {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (item && typeof item === "object") parts.push(formBody(item, `${name}[${index}]`));
        else parts.push(`${encodeURIComponent(`${name}[${index}]`)}=${encodeURIComponent(String(item))}`);
      });
    } else if (typeof value === "object") {
      parts.push(formBody(value, name));
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.filter(Boolean).join("&");
}

async function stripe(key, method, path, params) {
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2026-02-25.clover",
    },
    body: params ? formBody(params) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || `stripe_${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.stripe = data;
    throw error;
  }
  return data;
}

export function stripeGet(key, path, params) {
  const query = params ? `?${formBody(params)}` : "";
  return stripe(key, "GET", `${path}${query}`, null);
}

export function stripePost(key, path, params) {
  return stripe(key, "POST", path, params);
}

async function listAll(key, path, params) {
  const out = [];
  let startingAfter = "";
  for (let page = 0; page < 20; page += 1) {
    const data = await stripeGet(key, path, { limit: 100, ...params, ...(startingAfter ? { starting_after: startingAfter } : {}) });
    const rows = Array.isArray(data.data) ? data.data : [];
    out.push(...rows);
    if (!data.has_more || rows.length === 0) break;
    startingAfter = rows[rows.length - 1].id;
  }
  return out;
}

function metaMatch(item, project, tier) {
  const meta = item?.metadata || {};
  return meta.shipsite_project_id === project && (!tier || meta.shipsite_tier_id === tier);
}

async function findOrCreateProduct(key, project, planId, plan) {
  const products = await listAll(key, "/products", { active: "true" });
  const found = products.find((item) => metaMatch(item, project, planId));
  if (found) return found;
  return stripePost(key, "/products", {
    name: `Pitch Changer ${plan.name}`,
    metadata: { shipsite_project_id: project, shipsite_tier_id: planId },
  });
}

function priceMatches(price, plan) {
  if (!price?.active || price.currency !== "usd" || Number(price.unit_amount) !== plan.amount) return false;
  if (plan.interval) return price.recurring?.interval === plan.interval;
  return !price.recurring;
}

async function findOrCreatePrice(key, project, planId, plan, productId) {
  const prices = await listAll(key, "/prices", { product: productId, active: "true" });
  const found = prices.find((item) => priceMatches(item, plan) && metaMatch(item, project, planId));
  if (found) return found;
  const body = {
    product: productId,
    currency: "usd",
    unit_amount: plan.amount,
    metadata: { shipsite_project_id: project, shipsite_tier_id: planId, amount_usd: (plan.amount / 100).toFixed(2) },
  };
  if (plan.interval) body.recurring = { interval: plan.interval };
  return stripePost(key, "/prices", body);
}

async function findOrCreateIntro(key, project, planId, plan, price) {
  if (!plan.intro) return null;
  const couponId = `ss_${project.replace(/[^a-zA-Z0-9]/g, "")}_${planId}_${plan.amount - plan.intro}`;
  let coupon = null;
  try {
    coupon = await stripeGet(key, `/coupons/${encodeURIComponent(couponId)}`);
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  if (!coupon || !coupon.valid || Number(coupon.amount_off) !== plan.amount - plan.intro) {
    coupon = await stripePost(key, "/coupons", {
      id: couponId,
      amount_off: plan.amount - plan.intro,
      currency: "usd",
      duration: "once",
      name: `First month $${(plan.intro / 100).toFixed(2)}`,
      metadata: { shipsite_project_id: project, shipsite_tier_id: planId, intro_usd: (plan.intro / 100).toFixed(2) },
    });
  }
  const promos = await listAll(key, "/promotion_codes", { active: "true" });
  let promo = promos.find((item) => metaMatch(item, project, planId) && item.restrictions?.first_time_transaction === true);
  if (!promo) {
    promo = await stripePost(key, "/promotion_codes", {
      promotion: { type: "coupon", coupon: coupon.id },
      code: `FIRST${plan.intro}${project.slice(-6).replace(/[^a-zA-Z0-9]/g, "").toUpperCase()}`,
      restrictions: { first_time_transaction: "true" },
      metadata: { shipsite_project_id: project, shipsite_tier_id: planId, offer: "intro_first_month" },
    });
  }
  return { couponId: coupon.id, promoId: promo.id, priceId: price.id };
}

export async function ensureCatalog(key, project) {
  const catalog = {};
  for (const [planId, plan] of Object.entries(PLANS)) {
    const product = await findOrCreateProduct(key, project, planId, plan);
    const price = await findOrCreatePrice(key, project, planId, plan, product.id);
    const intro = await findOrCreateIntro(key, project, planId, plan, price);
    catalog[planId] = { productId: product.id, priceId: price.id, promoId: intro?.promoId || null, couponId: intro?.couponId || null };
  }
  return catalog;
}

export async function productIds(key, project) {
  const catalog = await ensureCatalog(key, project);
  const products = {};
  for (const [planId, entry] of Object.entries(catalog)) products[planId] = entry.productId;
  return products;
}

function originOf(url, env) {
  const configured = String(env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  if (configured) return configured;
  return url.origin;
}

export async function createCheckoutSession(key, project, planId, { origin, accountId, email, returnPath, sid }) {
  const plan = PLANS[planId];
  if (!plan) throw new Error("unknown_plan");
  const catalog = await ensureCatalog(key, project);
  const entry = catalog[planId];
  const back = returnPath && returnPath.startsWith("/") && !returnPath.startsWith("//") && !returnPath.includes("\\") ? returnPath : "/pricing/";
  const success = `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`;
  const cancel = `${origin}${back}${back.includes("?") ? "&" : "?"}checkout=canceled&plan=${encodeURIComponent(planId)}`;
  const metadata = {
    shipsite_project_id: project,
    shipsite_tier_id: planId,
    ...(accountId ? { account_id: accountId } : {}),
    amount_usd: (plan.amount / 100).toFixed(2),
    return_path: back,
    sid: sid || "",
  };
  if (plan.intro) metadata.offer = "intro_first_month";
  const body = {
    mode: plan.interval ? "subscription" : "payment",
    client_reference_id: accountId || "",
    success_url: success,
    cancel_url: cancel,
    metadata,
    line_items: [{ price: entry.priceId, quantity: 1 }],
    after_expiration: { recovery: { enabled: "true" } },
    // Recovery emails need a consent state to read; a session left open should not stay recoverable for a day.
    consent_collection: { promotions: "auto" },
    expires_at: Math.floor(Date.now() / 1000) + 7200,
  };
  if (email) body.customer_email = email;
  if (plan.interval) body.subscription_data = { metadata };
  if (entry.promoId && !(await priorPaid(key, email))) {
    body.discounts = [{ promotion_code: entry.promoId }];
  }
  return stripePost(key, "/checkout/sessions", body);
}

async function priorPaid(key, email) {
  if (!email) return false;
  const customers = await stripeGet(key, "/customers", { email, limit: 10 });
  for (const customer of customers.data || []) {
    const charges = await stripeGet(key, "/charges", { customer: customer.id, limit: 5 });
    if ((charges.data || []).some((charge) => charge.paid && !charge.refunded)) return true;
    const invoices = await stripeGet(key, "/invoices", { customer: customer.id, status: "paid", limit: 1 });
    if ((invoices.data || []).length > 0) return true;
  }
  return false;
}

export async function retrieveCheckoutSession(key, sessionId) {
  return stripeGet(key, `/checkout/sessions/${encodeURIComponent(sessionId)}`, { expand: ["subscription", "customer"] });
}

export async function createPortalSession(key, { origin, customerId }) {
  return stripePost(key, "/billing_portal/sessions", {
    customer: customerId,
    return_url: `${origin}/pricing/`,
  });
}

export async function ensureLiveWebhook(key, project, siteUrl) {
  if (!key.startsWith("sk_live_") && !key.startsWith("rk_live_")) return null;
  const endpoint = `${siteUrl.replace(/\/$/, "")}/api/pay/webhook`;
  const hooks = await listAll(key, "/webhook_endpoints");
  const ours = hooks.filter((item) => (item.metadata || {}).shipsite_project_id === project);
  const current = ours.find((item) => item.url === endpoint && item.status === "enabled");
  if (current) return { id: current.id, created: false };
  const created = await stripePost(key, "/webhook_endpoints", {
    url: endpoint,
    enabled_events: WEBHOOK_EVENTS,
    metadata: { shipsite_project_id: project },
    description: "Pitch Changer payments",
  });
  return { id: created.id, secret: created.secret, created: true };
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret, payload) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyStripeSignature(payload, header, secret) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((part) => {
    const index = part.indexOf("=");
    return [part.slice(0, index), part.slice(index + 1)];
  }));
  const timestamp = parts.t;
  const expected = parts.v1;
  if (!timestamp || !expected) return false;
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 300) return false;
  const digest = await hmacHex(secret, `${timestamp}.${payload}`);
  return timingSafeEqual(digest, expected);
}
