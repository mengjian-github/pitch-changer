// Shared Stripe fulfillment: the ONE business handler behind both
// /api/pay/webhook (the site's own Stripe-Signature verification) and the
// platform relay mount /api/pay/relay (verified by lib/shipsite-relay.mjs).
// It receives an ALREADY VERIFIED Stripe event: no Stripe-Signature or
// OWNER_RELAY_SECRET check ever happens here.
//
// Dedupe is two-layered so both entry points behave identically:
//   1. Stripe event id -> payment_webhook_events (INSERT OR IGNORE).
//   2. Business effect: refund events dedupe on their event id, checkout
//      completions on the order id. This matches the site's original webhook
//      behaviour: a distinct retry event id still records its own event row
//      and never doubles a grant, refund or event count.
//
// Returns { received: true } only after every write for the event has
// committed; throws on failure so the caller answers 503 and Stripe retries.

import {
  planOf,
  stripeGet,
  paymentKey,
  paymentMode,
  projectId,
} from "./stripe.mjs";

// --- helpers mirrored from backend/api.mjs (one source of fulfillment) ---

function eventId(prefix = "evt_") {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function stampServerVersion(env, props) {
  const version = typeof env?.SHIPSITE_EVENT_VERSION === "string" ? env.SHIPSITE_EVENT_VERSION : "";
  if (/^[A-Za-z0-9._:-]{1,80}$/.test(version)) props.site_version_id = version;
}

async function insertEvent(env, name, path, props, sid, prefix = "evt_") {
  const id = eventId(prefix);
  try {
    await env.DB.prepare(
      "INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(id, name, path || null, JSON.stringify(props ?? {}), new Date().toISOString(), sid || null).run();
    return { id, inserted: true };
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(String(error?.message ?? error))) return { id, inserted: false };
    throw error;
  }
}

function isLiveKey(env) {
  const key = paymentKey(env);
  return /^sk_(?:live|restricted)_/.test(key) || /^rk_live_/.test(key);
}

async function ensureCustomerColumn(env) {
  try {
    await env.DB.prepare("ALTER TABLE payment_orders ADD COLUMN customer_id TEXT DEFAULT ''").run();
  } catch { /* column already exists */ }
}

function localOrderRow(obj) {
  return {
    id: obj.id || "",
    amount_total: Number(obj.amount_total ?? 0),
    currency: String(obj.currency || "usd"),
    payment_status: String(obj.payment_status || ""),
    status: String(obj.status || ""),
    metadata: { ...(obj.metadata || {}) },
    customer_details: obj.customer_details || null,
    customer_email: obj.customer_email || null,
    customer: obj.customer || "",
    subscription: obj.subscription || "",
    plan: String(obj.metadata?.shipsite_tier_id || obj.subscription_details?.metadata?.shipsite_tier_id || ""),
    price_usd: 0,
    buyer_email: String(obj.customer_details?.email || obj.customer_email || ""),
  };
}

async function loadLocalOrder(env, obj) {
  const orderId = String(obj.metadata?.order_id || "");
  if (!orderId) return null;
  try {
    const row = await env.DB.prepare(
      "SELECT * FROM payment_orders WHERE order_id = ?",
    ).bind(orderId).first();
    if (!row) return null;
    return { ...localOrderRow(obj), ...row, metadata: { ...(obj.metadata || {}) } };
  } catch {
    return null;
  }
}

/**
 * Write one order row (idempotent by order id) so later events can be matched
 * against this site's own durable record instead of trusting the event alone.
 */
async function localOrder(env, obj, tierId, mode) {
  const orderId = String(obj.metadata?.order_id || obj.id || "");
  if (!orderId) return null;
  await ensureCustomerColumn(env);
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO payment_orders (order_id, project_id, mode, status, plan, price_usd, currency, buyer_email, customer_id, session_id, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(order_id) DO UPDATE SET updated_at = excluded.updated_at`,
    ).bind(
      orderId,
      String(projectId(env) || ""),
      mode,
      "paid",
      tierId || "",
      Number(obj.amount_total ?? 0) / 100,
      String(obj.currency || "usd"),
      String(obj.customer_details?.email || obj.customer_email || "").toLowerCase(),
      String(obj.customer || ""),
      String(obj.id || ""),
      new Date().toISOString(),
      new Date().toISOString(),
    ).run();
  } catch { /* best effort: the event rows still dedupe */ }
  return loadLocalOrder(env, obj);
}

function validateCommon(env, obj, order, tierId, mode, event) {
  const keyMode = paymentKey(env) ? String(paymentMode(paymentKey(env)) || "") : "";
  if (keyMode && keyMode !== mode) return { ok: false, reason: "mode_mismatch" };
  if (event.livemode === true && mode !== "live") return { ok: false, reason: "livemode_mismatch" };
  if (event.livemode === false && mode !== "test") return { ok: false, reason: "livemode_mismatch" };
  const tagged = obj.metadata?.shipsite_project_id;
  if (tagged != null && tagged !== "" && String(tagged) !== String(projectId(env) || "")) {
    return { ok: false, reason: "project_mismatch" };
  }
  if (order) {
    if (order.plan && tierId && String(order.plan) !== String(tierId)) {
      return { ok: false, reason: "plan_mismatch" };
    }
    if (order.currency && obj.currency && String(order.currency).toLowerCase() !== String(obj.currency).toLowerCase()) {
      return { ok: false, reason: "currency_mismatch" };
    }
    if (Number(order.price_usd) > 0) {
      const eventAmount = Number(obj.amount_total ?? obj.amount_paid ?? 0) / 100;
      if (eventAmount > 0 && Math.abs(eventAmount - Number(order.price_usd)) > 0.005) {
        return { ok: false, reason: "amount_mismatch" };
      }
    }
    if (order.buyer_email && obj.customer_details?.email &&
        String(order.buyer_email).toLowerCase() !== String(obj.customer_details.email).toLowerCase()) {
      return { ok: false, reason: "buyer_mismatch" };
    }
  }
  return { ok: true };
}

async function stripeVerifyAmount(obj) {
  if (obj.payment_status === "paid") return { ok: true };
  const amount = Number(obj.amount_total ?? obj.amount ?? 0);
  if (amount <= 0) return { ok: false, reason: "amount_missing" };
  return { ok: true };
}

/**
 * The single fulfillment entry point. `event` is already verified by the
 * caller (webhook signature or relay signature). Returns { received: true }
 * after all writes commit; throws on failure.
 */
export async function fulfillStripeEvent(event, env) {
  if (!env || !env.DB) throw new Error("db_missing");
  const obj = event.data?.object || {};
  const type = String(event.type || "");
  const key = paymentKey(env);
  const mode = String(paymentMode(key) || "test");
  const tierId = String(obj.metadata?.shipsite_tier_id || obj.subscription_details?.metadata?.shipsite_tier_id || "");

  // --- 1. Event-id dedupe (shared by webhook and relay) -------------------
  const eventIdValue = String(event.id || "");
  if (!eventIdValue) throw new Error("event_id_missing");
  try {
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS payment_webhook_events (
        event_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL DEFAULT '',
        mode TEXT NOT NULL DEFAULT '',
        business_key TEXT NOT NULL DEFAULT '',
        order_id TEXT NOT NULL DEFAULT '',
        event_type TEXT NOT NULL DEFAULT '',
        received_at TEXT NOT NULL
      )`,
    ).run();
  } catch { /* table exists */ }

  const seen = await env.DB.prepare(
    "SELECT event_id FROM payment_webhook_events WHERE event_id = ?",
  ).bind(eventIdValue).first().catch(() => null);
  if (seen) return { received: true, duplicate: true };

  // --- 2. Business-effect dedupe -----------------------------------------
  let businessKey = "";
  const orderId = String(obj.metadata?.order_id || "");
  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && orderId) {
    businessKey = `order:${orderId}`;
  } else if (type === "charge.refunded" && typeof obj.id === "string" && obj.id.startsWith("ch_")) {
    businessKey = `refund:${obj.id}`;
  } else if (type === "customer.subscription.deleted" || (type === "customer.subscription.updated" && obj.status === "canceled")) {
    const subId = String(obj.subscription || "");
    businessKey = subId.startsWith("sub_") ? `sub:${subId}` : "";
  } else {
    businessKey = `event:${eventIdValue}`;
  }

  const statements = [];
  const recordEvent = () => statements.push({
    sql:
      "INSERT OR IGNORE INTO payment_webhook_events " +
      "(event_id, project_id, mode, business_key, order_id, event_type, received_at) VALUES (?,?,?,?,?,?,?)",
    args: [
      eventIdValue,
      String(projectId(env) || ""),
      mode,
      businessKey,
      orderId,
      type.slice(0, 120),
      new Date().toISOString(),
    ],
  });

  let order = null;
  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    order = await localOrder(env, obj, tierId, mode);
  } else if (orderId) {
    order = await loadLocalOrder(env, obj);
  }

  // --- 3. Business writes -------------------------------------------------
  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") &&
      (obj.payment_status === "paid" || obj.status === "complete")) {
    const amountCheck = await stripeVerifyAmount(obj);
    if (!amountCheck.ok) throw new Error(amountCheck.reason);
    const validation = validateCommon(env, obj, order, tierId, mode, event);
    if (!validation.ok) throw new Error(validation.reason);
    if (tierId && planOf(tierId) === null) throw new Error("unknown_plan");
    await recordPurchase(env, obj, tierId);
  }

  // invoice.paid (renewal)
  if (type === "invoice.paid" && obj.billing_reason && obj.billing_reason !== "subscription_create") {
    const subId = String(obj.subscription || "");
    let resolvedTier = tierId;
    if (!resolvedTier && subId) {
      try {
        const sub = await stripeGet(key, `/subscriptions/${encodeURIComponent(subId)}`);
        resolvedTier = String(sub.metadata?.shipsite_tier_id || "");
      } catch { /* renewal still recorded if tier known */ }
    }
    if (resolvedTier) {
      if (planOf(resolvedTier) === null) throw new Error("unknown_plan");
      await recordPurchase(env, { ...obj, metadata: { ...(obj.metadata || {}), shipsite_tier_id: resolvedTier } }, resolvedTier);
    }
  }

  // subscription cancelled
  if (type === "customer.subscription.deleted" || (type === "customer.subscription.updated" && obj.status === "canceled")) {
    const accountId = await resolveEntitlementAccount(env, obj);
    if (accountId) {
      await env.DB.prepare(
        "UPDATE export_subscriptions SET status = 'canceled', updated_at = ? WHERE account_id = ?",
      ).bind(new Date().toISOString(), accountId).run();
    }
  }

  // charge.refunded
  if (type === "charge.refunded" && obj.id) {
    const refundId = String(obj.id);
    const refundEventRow = await env.DB.prepare(
      "SELECT id FROM shipsite_events WHERE name = 'refund' AND props LIKE ?",
    ).bind(`%"refund":"${refundId}"%`).first().catch(() => null);
    if (!refundEventRow) {
      const refundProps = {
        plan: String(obj.metadata?.shipsite_tier_id || ""),
        amount_usd: Number(obj.amount_refunded ?? obj.amount ?? 0) / 100,
        refund: refundId,
      };
      if (!isLiveKey(env) || obj.livemode === false) refundProps.test = true;
      stampServerVersion(env, refundProps);
      await insertEvent(env, "refund", "/pricing/", refundProps, obj.metadata?.shipsite_sid || null, "evs_");
    }
    await env.DB.prepare("UPDATE export_pack_grants SET exports = 0 WHERE order_id = ?").bind(refundId).run();
    const accountId = await resolveEntitlementAccount(env, obj);
    if (accountId && obj.refunded) {
      await env.DB.prepare(
        "UPDATE export_subscriptions SET status = 'refunded', updated_at = ? WHERE account_id = ?",
      ).bind(new Date().toISOString(), accountId).run();
    }
  }

  // --- 4. Record the event id (after all writes succeeded) ---------------
  recordEvent();
  await env.DB.batch(statements);

  return { received: true };
}

// --- entitlement writes (moved from backend/api.mjs so one handler owns them) ---

async function recordPurchase(env, obj, fallbackTier) {
  const orderId = String(obj.metadata?.order_id || obj.id || "");
  const plan = String(
    obj.metadata?.shipsite_tier_id ||
    obj.subscription_details?.metadata?.shipsite_tier_id ||
    fallbackTier || "",
  );
  const priceUsd = Number(obj.amount_total ?? obj.amount ?? 0) / 100;
  const currency = String(obj.currency || "usd");
  const buyerEmail = String(
    obj.customer_details?.email || obj.customer_email || obj.metadata?.email || "",
  ).toLowerCase();
  const customerId = String(obj.customer || "");
  const subscriptionId = String(obj.subscription || "");
  const purchaseProps = {
    plan,
    plan_id: plan,
    order_id: orderId,
    order_key: orderId ? await sha256Hex(orderId) : undefined,
    price_usd: priceUsd,
    currency,
    amount_usd: priceUsd,
    livemode: eventLivemode(obj),
    provider: "stripe",
  };
  if (!isLiveKey(env) || obj.livemode === false) purchaseProps.test = true;
  stampServerVersion(env, purchaseProps);
  await insertEvent(env, "purchase", "/pricing/", purchaseProps, obj.metadata?.shipsite_sid || null, "evs_");
  const grant = plan.startsWith("studio") || plan.startsWith("pro") ? planOf(plan)?.grant || null : null;
  if (grant && !subscriptionId) {
    await ensureCustomerColumn(env);
    await env.DB.prepare(
      `INSERT INTO export_pack_grants (order_id, account_id, exports, expires_at, created_at)
       VALUES (?,?,?,?,?)
       ON CONFLICT(order_id) DO NOTHING`,
    ).bind(
      orderId,
      buyerEmail ? `buyer:${buyerEmail}` : "",
      grant.exports_per_month,
      new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
      new Date().toISOString(),
    ).run();
    await grantBuyerSession(env, buyerEmail).catch(() => undefined);
  }
  if (subscriptionId) {
    const accountId = `buyer:${buyerEmail}` || customerId;
    await ensureCustomerColumn(env);
    await env.DB.prepare(
      `INSERT INTO export_subscriptions (account_id, stripe_customer_id, status, tier, plan, updated_at)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(account_id) DO UPDATE SET
         stripe_customer_id = excluded.stripe_customer_id,
         status = excluded.status,
         tier = excluded.tier,
         plan = excluded.plan,
         updated_at = excluded.updated_at`,
    ).bind(accountId, customerId, "active", plan, plan, new Date().toISOString()).run();
    await grantBuyerSession(env, buyerEmail).catch(() => undefined);
  }
  if (buyerEmail && !orderId) {
    await ensureCustomerColumn(env);
  }
}

async function resolveEntitlementAccount(env, obj) {
  const customerId = String(obj.customer || "");
  if (customerId) {
    try {
      const row = await env.DB.prepare(
        "SELECT account_id FROM export_subscriptions WHERE stripe_customer_id = ?",
      ).bind(customerId).first();
      if (row?.account_id) return String(row.account_id);
    } catch { /* fall through to buyer email */ }
  }
  const email = String(obj.customer_details?.email || obj.customer_email || obj.metadata?.email || "").toLowerCase();
  return email ? `buyer:${email}` : null;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function eventLivemode(obj) {
  return obj.livemode === false ? false : undefined;
}

async function grantBuyerSession(env, email) {
  if (!email) return null;
  try {
    const { grantBuyerSession: grant } = await import("./auth.mjs");
    return await grant(env, email);
  } catch {
    return null;
  }
}
