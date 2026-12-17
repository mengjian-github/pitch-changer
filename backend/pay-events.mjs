// Owner-authenticated Stripe event relay. The original Stripe webhook remains
// separate; both paths claim the same durable event ids before acknowledging.
import { planOf } from "./stripe.mjs";

const handled = new Set(["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "charge.refunded", "refund.created", "refund.updated"]);
function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)))].map((n) => n.toString(16).padStart(2, "0")).join("");
}
function equal(a, b) {
  if (a.length !== b.length || !/^[a-f0-9]+$/i.test(a) || !/^[a-f0-9]+$/i.test(b)) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export async function verifyRelaySignature(raw, header, secret) {
  const parts = String(header).split(",").map((v) => v.trim().split("="));
  const timestamp = parts.find((v) => v[0] === "t")?.[1] || "";
  const signatures = parts.filter((v) => v[0] === "v1").map((v) => v[1]);
  if (!/^\d+$/.test(timestamp) || !signatures.length || Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) return false;
  const expected = await hmac(secret, `${timestamp}.${raw}`);
  return signatures.some((signature) => equal(expected, signature));
}
function projectOf(event, object) {
  return String(event.shipsite_project_id || event.project || event.metadata?.shipsite_project_id || object.metadata?.shipsite_project_id || object.subscription_details?.metadata?.shipsite_project_id || "");
}
function hostOf(event, object) {
  return String(event.host || event.hostname || event.metadata?.host || object.metadata?.shipsite_host || "").toLowerCase();
}
function expectedHost(env, request) {
  const configured = String(env.NEXT_PUBLIC_SITE_URL || "");
  try { return configured ? new URL(configured).hostname.toLowerCase() : new URL(request.url).hostname.toLowerCase(); }
  catch { return new URL(request.url).hostname.toLowerCase(); }
}
export async function eventAlreadyProcessed(env, id) {
  if (!id || !env.DB) return false;
  return Boolean(await env.DB.prepare("SELECT event_id FROM payment_webhook_events WHERE event_id = ?").bind(id).first());
}
export async function markEventProcessed(env, id, type) {
  await env.DB.prepare("INSERT INTO payment_webhook_events (event_id, event_type, processed_at) VALUES (?, ?, ?)").bind(id, type, new Date().toISOString()).run();
}
async function localOrder(env, object, metadata) {
  const orderId = String(metadata.shipsite_order_id || "");
  const sessionId = String(object.id?.startsWith("cs_") ? object.id : object.session || "");
  const subscriptionId = String(object.id?.startsWith("sub_") ? object.id : object.subscription || "");
  const intentId = String(object.payment_intent || (object.id?.startsWith("pi_") ? object.id : ""));
  if (orderId) return env.DB.prepare("SELECT * FROM payment_orders WHERE order_id = ?").bind(orderId).first();
  if (sessionId) return env.DB.prepare("SELECT * FROM payment_orders WHERE session_id = ?").bind(sessionId).first();
  if (subscriptionId) return env.DB.prepare("SELECT * FROM payment_orders WHERE subscription_id = ?").bind(subscriptionId).first();
  if (intentId) return env.DB.prepare("SELECT * FROM payment_orders WHERE payment_intent_id = ?").bind(intentId).first();
  return null;
}
function validateCommon(event, object, order, env) {
  const metadata = { ...(object.subscription_details?.metadata || {}), ...(object.metadata || {}) };
  if (event.livemode !== true || object.livemode === false) return "not_live";
  if (!order || order.project_id !== String(env.SHIPSITE_PROJECT_ID || "")) return "foreign_order";
  if (projectOf(event, object) !== order.project_id || metadata.shipsite_order_id && metadata.shipsite_order_id !== order.order_id) return "foreign_order";
  const account = String(order.account_id || "");
  if (account.startsWith("buyer:")) {
    const email = String(object.customer_email || object.customer_details?.email || object.receipt_email || order.buyer_email || "").toLowerCase();
    if (email && email !== order.buyer_email.toLowerCase()) return "buyer_mismatch";
  } else if (metadata.shipsite_account && metadata.shipsite_account !== account) return "buyer_mismatch";
  return "";
}
function validateAmount(object, order, subscription = false) {
  const item = subscription ? object.items?.data?.[0] : null;
  const amount = subscription ? item?.price?.unit_amount : Number(object.amount_total ?? object.amount ?? 0);
  const currency = String(subscription ? item?.price?.currency : object.currency || "").toLowerCase();
  const price = subscription ? item?.price?.id : String(object.metadata?.shipsite_price_id || "");
  return Number(amount) === Number(order.amount_cents) && currency === order.currency.toLowerCase() && price === order.price_id;
}
function eventStatements(env, event, order) {
  const now = new Date().toISOString();
  const type = event.type;
  const object = event.data.object;
  const statements = [env.DB.prepare("INSERT INTO payment_webhook_events (event_id, event_type, processed_at) VALUES (?, ?, ?)").bind(event.id, type, now)];
  const updateOrder = (status) => env.DB.prepare("UPDATE payment_orders SET subscription_id = COALESCE(?, subscription_id), payment_intent_id = COALESCE(?, payment_intent_id), status = ?, updated_at = ? WHERE order_id = ?").bind(object.subscription || (object.id?.startsWith("sub_") ? object.id : null), object.payment_intent || null, status, now, order.order_id);
  if (type === "checkout.session.completed") {
    statements.push(updateOrder("paid"));
    const tier = planOf(order.tier);
    statements.push(env.DB.prepare("INSERT INTO export_subscriptions (account_id, plan_code, tier, status, stripe_customer_id, updated_at) VALUES (?, ?, ?, 'active', ?, ?) ON CONFLICT(account_id) DO UPDATE SET plan_code=excluded.plan_code,tier=excluded.tier,status='active',stripe_customer_id=excluded.stripe_customer_id,updated_at=excluded.updated_at").bind(order.account_id, order.tier, tier, object.customer || null, now));
  } else if (type.startsWith("customer.subscription.")) {
    const status = type.endsWith("deleted") || object.status === "canceled" ? "canceled" : String(object.status || "active");
    statements.push(updateOrder(status));
    statements.push(env.DB.prepare("UPDATE export_subscriptions SET status=?,stripe_customer_id=COALESCE(?,stripe_customer_id),updated_at=? WHERE account_id=?").bind(status, object.customer || null, now, order.account_id));
  } else {
    const refundId = String(type === "charge.refunded" ? object.refunds?.data?.[0]?.id || object.id : object.id);
    const amount = Number(type === "charge.refunded" ? object.amount_refunded : object.amount);
    statements.push(env.DB.prepare("INSERT INTO payment_refunds (refund_id,order_id,amount_cents,status,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(refund_id) DO UPDATE SET amount_cents=excluded.amount_cents,status=excluded.status,updated_at=excluded.updated_at").bind(refundId, order.order_id, amount, String(object.status || "succeeded"), now));
    if (type === "charge.refunded" && object.refunded || type.startsWith("refund.") && object.status === "succeeded" && amount >= order.amount_cents) {
      statements.push(updateOrder("refunded"));
      statements.push(env.DB.prepare("UPDATE export_subscriptions SET status='refunded',updated_at=? WHERE account_id=?").bind(now, order.account_id));
    }
  }
  return statements;
}
export async function relay(request, env) {
  const secret = String(env.OWNER_RELAY_SECRET || "");
  if (!secret) return json({ error: "relay_not_configured" }, 503);
  const raw = await request.text();
  if (!await verifyRelaySignature(raw, request.headers.get("stripe-signature"), secret)) return json({ error: "invalid_signature" }, 401);
  let event;
  try { event = JSON.parse(raw); } catch { return json({ error: "invalid_body" }, 400); }
  const object = event.data?.object || {};
  const project = String(env.SHIPSITE_PROJECT_ID || "");
  if (!project || projectOf(event, object) !== project || hostOf(event, object) !== expectedHost(env, request)) return json({ error: "foreign_relay" }, 403);
  if (event.type === "shipsite.relay.probe") return new Response(null, { status: 204 });
  if (!env.DB) return json({ error: "unavailable" }, 503);
  if (!event.id || !handled.has(event.type)) return json({ error: "unsupported_event" }, 400);
  try {
    if (await eventAlreadyProcessed(env, event.id)) return json({ received: true, duplicate: true });
    if (event.livemode !== true || object.livemode === false) return json({ error: "not_live" }, 403);
    const order = await localOrder(env, object, { ...(object.subscription_details?.metadata || {}), ...(object.metadata || {}) });
    const invalid = validateCommon(event, object, order, env);
    if (invalid) return json({ error: invalid }, 409);
    if ((event.type === "checkout.session.completed" || event.type.startsWith("customer.subscription.")) && !validateAmount(object, order, event.type.startsWith("customer.subscription."))) return json({ error: "order_mismatch" }, 409);
    if (event.type === "checkout.session.completed" && (object.payment_status !== "paid" && object.status !== "complete" || object.id !== order.session_id)) return json({ error: "provider_mismatch" }, 409);
    if (event.type.startsWith("customer.subscription.") && order.status === "pending" && event.type !== "customer.subscription.created") return json({ error: "order_not_ready" }, 409);
    if (event.type === "charge.refunded" || event.type.startsWith("refund.")) {
      const amount = Number(event.type === "charge.refunded" ? object.amount : object.amount || order.amount_cents);
      if (String(object.currency || order.currency).toLowerCase() !== order.currency.toLowerCase() || amount !== order.amount_cents) return json({ error: "order_mismatch" }, 409);
      if (order.status === "pending") return json({ error: "order_not_ready" }, 409);
    }
    await env.DB.batch(eventStatements(env, event, order));
    return json({ received: true });
  } catch (error) {
    console.error("relay_write_failed", error?.message || error);
    return json({ error: "relay_write_failed" }, 500);
  }
}
