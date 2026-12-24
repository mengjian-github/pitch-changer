// Shared Stripe fulfillment: the ONE business handler behind both
// /api/pay/webhook (site's own signature verification) and the platform relay
// mount (/api/pay/relay, verified by lib/shipsite-relay.mjs). It receives an
// ALREADY VERIFIED Stripe event: no Stripe-Signature or OWNER_RELAY_SECRET
// check ever happens here.
//
// Dedupe is two-layered so both entry points behave identically:
//   1. Stripe event id  -> table payment_webhook_events (INSERT OR IGNORE,
//      so a retry arriving through the other entry point is a no-op).
//   2. Business effect per order and per refund -> the row just written
//      (order status transition, subscription status, refund event id), so a
//      distinct event id that repeats the same effect is also a no-op.
//
// Returns { received: true } only after every write for the event has
// committed; throws (or returns false) on failure so the caller can answer 503
// and Stripe retries.

import { planOf, stripeGet, paymentKey, isLiveKey, projectId } from "./stripe.mjs";

const encoder = new TextEncoder();

function isStripeId(value, prefix) {
  return typeof value === "string" && value.length > prefix.length &&
    value.startsWith(prefix) && /^[\x20-\x7e]+$/.test(value);
}

function validTier(tierId) {
  return planOf(tierId) !== null;
}

/** Stable business key: `order:<id>`, `sub:<id>`, `refund:<id>`, `charge:<id>` or the event id. */
function businessKey(event, obj) {
  const meta = obj && typeof obj.metadata === "object" ? obj.metadata : {};
  const orderId = meta.order_id || meta.order || "";
  if (isStripeId(orderId, "order_")) return `order:${orderId}`;
  const subscription = obj && typeof obj.subscription === "string" ? obj.subscription : "";
  if (isStripeId(subscription, "sub_")) return `sub:${subscription}`;
  if (event.type === "charge.refunded") {
    const chargeId = obj && typeof obj.id === "string" ? obj.id : "";
    return isStripeId(chargeId, "ch_") ? `refund:${chargeId}` : "";
  }
  const chargeId = obj && typeof obj.id === "string" ? obj.id : "";
  return isStripeId(chargeId, "ch_") ? `charge:${chargeId}` : "";
}

function eventStatements(events) {
  const statements = events.map((entry) => ({
    sql:
      "INSERT OR IGNORE INTO payment_webhook_events " +
      "(event_id, project_id, mode, business_key, order_id, event_type, received_at) " +
      "VALUES (?,?,?,?,?,?,?)",
    args: [
      String(entry.eventId || ""),
      String(entry.projectId || ""),
      String(entry.mode || ""),
      String(entry.businessKey || ""),
      String(entry.orderId || ""),
      String(entry.eventType || "").slice(0, 120),
      String(entry.receivedAt || new Date().toISOString()),
    ],
  }));
  statements.push({
    sql: "DELETE FROM payment_orders WHERE status IN ('expired','failed','pending') AND created_at < ?",
    args: [new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString()],
  });
  return statements;
}

/**
 * Write one order row (idempotent by order id) so later events can be matched
 * against this site's own durable record instead of trusting the event alone.
 */
async function localOrder(env, obj, tierId, mode) {
  const orderId = String(obj.metadata?.order_id || obj.id || "");
  if (!orderId) return null;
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
  } catch { /* best effort: the webhook event rows still dedupe */ }
  try {
    const row = await env.DB.prepare(
      "SELECT plan, price_usd, currency, buyer_email FROM payment_orders WHERE order_id = ?",
    ).bind(orderId).first();
    return row || null;
  } catch { return null; }
}

function validateCommon(env, obj, order, tierId, mode, event) {
  // livemode must match the key this Worker charges with.
  const keyMode = paymentKey(env) ? paymentModeFromKey(env) : "";
  if (keyMode && keyMode !== mode) return { ok: false, reason: "mode_mismatch" };
  // A live event must never be processed with test credentials or vice versa.
  if (event.livemode === true && mode !== "live") return { ok: false, reason: "livemode_mismatch" };
  if (event.livemode === false && mode !== "test") return { ok: false, reason: "livemode_mismatch" };
  // Project metadata must match this site's project.
  const tagged = obj.metadata?.shipsite_project_id;
  if (tagged != null && tagged !== "" && String(tagged) !== String(projectId(env) || "")) {
    return { ok: false, reason: "project_mismatch" };
  }
  // If we have our own order row, every binding must agree with it.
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

function paymentModeFromKey(env) {
  const key = paymentKey(env);
  if (!key) return "";
  return /_(?:live)_/.test(key) ? "live" : /_(?:test)_/.test(key) ? "test" : "";
}

async function ensureCustomerColumn(env) {
  try {
    await env.DB.prepare(
      "ALTER TABLE payment_orders ADD COLUMN customer_id TEXT DEFAULT ''",
    ).run();
  } catch { /* column already exists */ }
}

async function stripeVerifyAmount(obj, env) {
  // When Stripe says the session is paid, trust payment_status over amount fields.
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
  const mode = paymentModeFromKey(env);
  const tierId = String(obj.metadata?.shipsite_tier_id || obj.subscription_details?.metadata?.shipsite_tier_id || "");

  // --- 1. Event-id dedupe (shared by webhook and relay) -------------------
  const eventId = String(event.id || "");
  if (!eventId) throw new Error("event_id_missing");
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
  ).bind(eventId).first().catch(() => null);
  if (seen) return { received: true, duplicate: true };

  // --- 2. Business-effect dedupe ----------------------------------------
  const bKey = businessKey(event, obj);
  const order = bKey.startsWith("order:") || bKey.startsWith("charge:")
    ? await localOrder(env, obj, tierId, mode)
    : null;

  const statements = [];
  let businessDeduped = false;

  if (type === "charge.refunded") {
    const refundId = String(obj.id || "");
    const already = refundId
      ? await env.DB.prepare("SELECT event_id FROM payment_webhook_events WHERE business_key = ?")
        .bind(`refund:${refundId}`).first().catch(() => null)
      : null;
    businessDeduped = Boolean(already);
  } else if (bKey.startsWith("order:")) {
    const already = await env.DB.prepare(
      "SELECT event_id FROM payment_webhook_events WHERE business_key = ? AND event_type LIKE 'checkout%'",
    ).bind(bKey).first().catch(() => null);
    businessDeduped = Boolean(already);
  }

  if (businessDeduped) {
    // Still record the event id so a retry through the other entry point is a no-op.
    statements.push(...eventStatements([{
      eventId, projectId: projectId(env), mode, businessKey: bKey,
      orderId: String(obj.metadata?.order_id || ""), eventType: type,
    }]));
    await env.DB.batch(statements);
    return { received: true, duplicate: true };
  }

  // --- 3. Business writes ------------------------------------------------
  // checkout.session.completed / async_payment_succeeded
  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") &&
      (obj.payment_status === "paid" || obj.status === "complete")) {
    const amountCheck = await stripeVerifyAmount(obj, env);
    if (!amountCheck.ok) throw new Error(amountCheck.reason);
    const validation = validateCommon(env, obj, order, tierId, mode, event);
    if (!validation.ok) throw new Error(validation.reason);
    if (tierId && !validTier(tierId)) throw new Error("unknown_plan");
    // recordPurchase: entitlement grant (pack grants or subscription upsert)
    await recordPurchase(env, obj, tierId);
  }

  // invoice.paid (renewal)
  if (type === "invoice.paid" && obj.billing_reason && obj.billing_reason !== "subscription_create") {
    const subId = String(obj.subscription || "");
    let resolvedTier = tierId;
    if (!resolvedTier && subId) {
      try {
        const sub = await stripeGet(paymentKey(env), `/subscriptions/${encodeURIComponent(subId)}`);
        resolvedTier = String(sub.metadata?.shipsite_tier_id || "");
      } catch { /* renewal still recorded if tier known */ }
    }
    if (resolvedTier) {
      if (!validTier(resolvedTier)) throw new Error("unknown_plan");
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
      "SELECT event_id FROM payment_webhook_events WHERE business_key = ?",
    ).bind(`refund:${refundId}`).first().catch(() => null);
    if (!refundEventRow) {
      const refundProps = {
        plan: String(obj.metadata?.shipsite_tier_id || ""),
        amount_usd: Number(obj.amount_refunded ?? obj.amount ?? 0) / 100,
        refund: refundId,
      };
      if (!isLiveKey(env) || obj.livemode === false) refundProps.test = true;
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
  statements.push(...eventStatements([{
    eventId, projectId: projectId(env), mode, businessKey: bKey,
    orderId: String(obj.metadata?.order_id || ""), eventType: type,
  }]));
  await env.DB.batch(statements);

  return { received: true };
}
