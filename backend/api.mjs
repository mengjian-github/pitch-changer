import { currentUser, grantBuyerSession } from "./auth.mjs";
import {
  planOf,
  productIds,
  createCheckoutSession,
  createPortalSession,
  retrieveCheckoutSession,
  stripeGet,
  verifyStripeSignature,
  paymentKey,
  paymentMode,
  projectId,
} from "./stripe.mjs";

const LIMITS = {
  free: { formats: ["mp3"], mp3_kbps: 128, wav: false, max_minutes: 10, max_bytes: null, batch_max: 1, exports: 3 },
  pro: { formats: ["mp3", "wav"], mp3_kbps: 320, wav: true, max_minutes: 60, max_bytes: 209715200, batch_max: 5, exports: 30 },
  studio: { formats: ["mp3", "wav"], mp3_kbps: 320, wav: true, max_minutes: 60, max_bytes: 209715200, batch_max: 20, exports: 120 },
};

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

function monthNow() {
  return new Date().toISOString().slice(0, 7);
}

function cookie(request, name) {
  const raw = request.headers.get("cookie") ?? "";
  const hit = raw.split(";").map((p) => p.trim()).find((p) => p.startsWith(name + "="));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : "";
}

function tierOf(planCode) {
  if (!planCode) return null;
  if (planCode.startsWith("studio")) return "studio";
  if (planCode.startsWith("pro")) return "pro";
  return null;
}

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith("/api/auth/")) {
    const { handleAuth } = await import("./auth.mjs");
    return handleAuth(request, env, url);
  }
  if (path === "/api/contact" || path === "/api/_site/contact") {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    return storeContact(request, env);
  }
  if (path === "/api/_site/events") {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    return storeEvent(request, env);
  }
  if (path === "/api/_site/proof" && request.method === "GET") return proof(env);
  if (path === "/api/pay/plan" && request.method === "GET") {
	  if (url.searchParams.get("session_id")) return planSession(request, env, url);
	  return plan(request, env);
	}
  if (path === "/api/export/claim" && request.method === "POST") return claim(request, env);
  if (path === "/api/_site/first-paid-use" && request.method === "POST") return firstPaidUse(request, env);
  if (path === "/api/pay/checkout" && request.method === "GET") return checkout(request, env, url);
  if (path === "/api/pay/portal" && request.method === "GET") return portal(request, env, url);
  if (path === "/api/pay/return" && request.method === "GET") return payReturn(request, env, url);
  if (path === "/api/pay/webhook" && request.method === "POST") return webhook(request, env, url);
  if (path === "/api/pay/status" && request.method === "GET") return payStatus(env);
  if (path === "/api/health" && request.method === "GET") {
    return json({ ok: true });
  }
  if (path.startsWith("/api/")) return json({ error: "not_found" }, 404);
  return null;
}

const SERVER_ONLY_EVENTS = new Set(["purchase", "refund", "checkout_started", "checkout_completed"]);
const EVENT_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_EVENTS_PER_VISIT = 30;

function eventId(prefix = "evt_") {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function visitOf(request) {
  const header = request.headers.get("x-shipsite-qa-visit");
  if (header && /^[A-Za-z0-9_-]{1,64}$/.test(header)) return header;
  const sid = cookie(request, "shipsite_sid");
  if (/^[0-9a-f]{16}$/.test(sid)) return sid;
  return request.headers.get("cf-connecting-ip") || "unknown";
}

function eventsOf(body) {
  if (Array.isArray(body?.events)) return body.events;
  if (body && typeof body.name === "string") return [body];
  return null;
}

function sidOf(item, props) {
  const raw = typeof item?.sid === "string" ? item.sid : (props && typeof props.sid === "string" ? props.sid : "");
  return /^[0-9a-f]{16}$/.test(raw) ? raw : null;
}

async function insertEvent(env, name, path, props, sid, prefix = "evt_") {
  const id = eventId(prefix);
  await env.DB.prepare(
    "INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(id, name, path, JSON.stringify(props), new Date().toISOString(), sid).run();
  return id;
}

/**
 * Stores a single event or a {events:[…]} batch. Server-only names are refused
 * with 400 and nothing stored. The visit key is the QA header or the connecting
 * IP, never a cookie, and each visit may store 30 events in 10 minutes.
 */
async function storeEvent(request, env) {
  if (!env.DB) return json({ error: "unavailable" }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: "invalid_body" }, 400); }
  const items = eventsOf(body);
  if (!items || items.length === 0) return json({ error: "invalid_body" }, 400);
  for (const item of items) {
    if (typeof item?.name !== "string" || !EVENT_NAME.test(item.name)) return json({ error: "invalid_body" }, 400);
    if (SERVER_ONLY_EVENTS.has(item.name)) return json({ error: "server_only" }, 400);
  }
  const visit = visitOf(request);
  const windowStart = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM shipsite_events WHERE occurred_at >= ? AND props LIKE ?",
  ).bind(windowStart, `%"visit":"${visit}"%`).first();
  if (Number(recent?.n ?? 0) + items.length > MAX_EVENTS_PER_VISIT) return json({ error: "rate_limited" }, 429);
  const ids = [];
  for (const item of items) {
    const path = typeof item.path === "string" && item.path.length <= 200 ? item.path : "";
    const props = item.props && typeof item.props === "object" && !Array.isArray(item.props) ? { ...item.props } : {};
    props.visit = visit;
    ids.push(await insertEvent(env, item.name, path, props, sidOf(item, props)));
  }
  return json({ ok: true, id: ids[0], stored: ids.length });
}

/** Real finished jobs in the last 7 days. Zero when none are stored — never invented. */
async function proof(env) {
  if (!env.DB) return json({ results_7d: 0, window_days: 7 });
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  try {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM shipsite_events WHERE name IN ('task_complete', 'tool_result') AND occurred_at >= ?",
    ).bind(since).first();
    return json({ results_7d: Number(row?.n ?? 0), window_days: 7 });
  } catch {
    return json({ results_7d: 0, window_days: 7 });
  }
}

/** Once per buyer, on the first paid shift or download — never at purchase. */
async function firstPaidUse(request, env) {
  if (!env.DB) return json({ ok: false, reason: "unavailable" }, 503);
  const user = await currentUser(request, env);
  if (!user) return json({ ok: false, reason: "signed_out" }, 401);
  const owner = { kind: "account", id: user.id };
  const tier = await tierFor(env, owner);
  const packs = await packRemaining(env, owner);
  if (tier === "free" && packs < 1) return json({ ok: false, reason: "free" }, 403);
  const prior = await env.DB.prepare(
    "SELECT id FROM shipsite_events WHERE name = 'first_paid_use' AND json_extract(props, '$.account_id') = ?",
  ).bind(user.id).first();
  if (prior) return json({ ok: true, already: true });
  const planId = tier !== "free" ? tier : "pack";
  const sid = cookie(request, "shipsite_sid");
  await insertEvent(env, "first_paid_use", "/", { plan_id: planId, account_id: user.id }, /^[0-9a-f]{16}$/.test(sid) ? sid : null, "evs_");
  return json({ ok: true, recorded: true, plan_id: planId });
}

async function storeContact(request, env) {
  if (!env.DB) return json({ error: "unavailable" }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: "invalid_body" }, 400); }
  const email = String(body.email ?? "").trim();
  const message = String(body.message ?? "").trim();
  if (!email.includes("@") || message.length < 1) return json({ error: "invalid_body" }, 400);
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?, ?, ?, ?)",
  ).bind(id, String(body.path ?? "/contact/"), JSON.stringify({ name: body.name ?? "", email, message }), new Date().toISOString()).run();
  return json({ ok: true, id });
}

async function account(request, env) {
  const user = await currentUser(request, env);
  if (user) return { kind: "account", id: user.id };
  const session = cookie(request, "pc_session");
  if (session && env.DB) {
    const row = await env.DB.prepare("SELECT account_id FROM sessions WHERE id = ?").bind(session).first();
    if (row) return { kind: "account", id: row.account_id };
  }
  const anon = cookie(request, "pc_anon");
  return { kind: "anon", id: anon || "" };
}

async function tierFor(env, owner) {
  if (owner.kind !== "account" || !env.DB) return "free";
  const row = await env.DB.prepare("SELECT tier, status FROM export_subscriptions WHERE account_id = ?").bind(owner.id).first();
  if (row && (row.status === "active" || row.status === "trialing") && LIMITS[row.tier]) return row.tier;
  return "free";
}

async function packRemaining(env, owner) {
  if (owner.kind !== "account" || !env.DB) return 0;
  const grants = await env.DB.prepare("SELECT COALESCE(SUM(exports), 0) AS n FROM export_pack_grants WHERE account_id = ?").bind(owner.id).first();
  const used = await env.DB.prepare("SELECT COUNT(*) AS n FROM export_claims WHERE owner_kind = 'account' AND owner_id = ? AND source = 'pack'").bind(owner.id).first();
  return Math.max(0, Number(grants?.n ?? 0) - Number(used?.n ?? 0));
}

function limitsOf(tier) {
  const l = LIMITS[tier];
  return { formats: l.formats, mp3_kbps: l.mp3_kbps, wav: l.wav, max_minutes: l.max_minutes, max_bytes: l.max_bytes, batch_max: l.batch_max };
}

async function planSession(request, env, url) {
  const sessionId = url.searchParams.get("session_id") || "";
  const key = paymentKey(env);
  if (!key || !sessionId) return json({ error: "return_missing" }, 400);
  try {
    const session = await retrieveCheckoutSession(key, sessionId);
    const tierId = String(session.metadata?.shipsite_tier_id || "");
    const planRow = planOf(tierId);
    const paid = session.payment_status === "paid" || session.status === "complete";
    if (paid && env.DB) await recordPurchase(env, session);
    const amount = Number(session.amount_total ?? 0) / 100;
    return json({
      plan: tierId,
      tier: planRow?.tier || tierOf(tierId) || "free",
      status: paid ? "active" : "pending",
      amount_usd: amount,
      order: String(session.id || ""),
    });
  } catch {
    return json({ error: "return_failed" }, 400);
  }
}

async function plan(request, env) {
  const owner = await account(request, env);
  const tier = await tierFor(env, owner);
  const used = owner.id && env.DB
    ? Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM export_claims WHERE owner_kind = ? AND owner_id = ? AND utc_month = ? AND source = 'monthly'").bind(owner.kind, owner.id, monthNow()).first())?.n ?? 0)
    : 0;
  return json({
    tier,
    signed_in: owner.kind === "account",
    monthly_allowance: LIMITS[tier].exports,
    remaining_monthly: Math.max(0, LIMITS[tier].exports - used),
    remaining_pack: await packRemaining(env, owner),
    limits: limitsOf(tier),
  });
}

async function claim(request, env) {
  const raw = await request.text();
  if (raw.length > 2048) return json({ error: "audio_not_accepted" }, 400);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "invalid_body" }, 400); }
  if (body.filename || body.audio || body.file) return json({ error: "audio_not_accepted" }, 400);
  const claimId = String(body.claim_id ?? "");
  const format = String(body.format ?? "");
  if (!/^[A-Za-z0-9-]{8,64}$/.test(claimId) || (format !== "mp3" && format !== "wav")) {
    return json({ error: "invalid_body" }, 400);
  }
  if (!env.DB) return json({ error: "unavailable" }, 503);
  const existing = await env.DB.prepare("SELECT format, response_json FROM export_claims WHERE claim_id = ?").bind(claimId).first();
  if (existing) {
    if (existing.format !== format) return json({ error: "claim_id_conflict" }, 409);
    return json(JSON.parse(existing.response_json));
  }
  let owner = await account(request, env);
  let setCookie = "";
  if (!owner.id) {
    owner = { kind: "anon", id: crypto.randomUUID() };
    setCookie = `pc_anon=${owner.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;
  }
  const tier = await tierFor(env, owner);
  const limits = limitsOf(tier);
  const month = monthNow();
  const used = Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM export_claims WHERE owner_kind = ? AND owner_id = ? AND utc_month = ? AND source = 'monthly'").bind(owner.kind, owner.id, month).first())?.n ?? 0);
  const pack = await packRemaining(env, owner);
  let allowed = true;
  let reason = null;
  let source = null;
  if (format === "wav" && !limits.wav && pack === 0) {
    allowed = false;
    reason = "format_not_allowed";
  } else if (used < LIMITS[tier].exports) {
    source = "monthly";
  } else if (pack > 0) {
    source = "pack";
  } else {
    allowed = false;
    reason = "quota_exceeded";
  }
  const response = {
    allowed,
    reason,
    tier,
    source,
    remaining_monthly: Math.max(0, LIMITS[tier].exports - used - (source === "monthly" ? 1 : 0)),
    remaining_pack: pack - (source === "pack" ? 1 : 0),
    limits,
    claim_id: claimId,
  };
  if (allowed) {
    await env.DB.prepare(
      "INSERT INTO export_claims (claim_id, owner_kind, owner_id, utc_month, source, format, tier, created_at, response_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(claimId, owner.kind, owner.id, month, source, format, tier, new Date().toISOString(), JSON.stringify(response)).run();
  }
  return json(response, 200, setCookie ? { "set-cookie": setCookie } : {});
}

async function payStatus(env) {
  const key = paymentKey(env);
  const project = projectId(env);
  const body = { keysBound: Boolean(key), mode: key ? paymentMode(key) : "test", project };
  if (key && project) {
    try { body.products = await productIds(key, project); } catch { body.products = []; }
  }
  return json(body);
}

function payHeaders(extra) {
  const headers = new Headers(extra || {});
  const existing = headers.get("Content-Security-Policy") || "";
  const form = "form-action 'self' https://accounts.google.com https://checkout.stripe.com https://billing.stripe.com";
  headers.set("Content-Security-Policy", existing ? `${existing}; ${form}` : `base-uri 'self'; object-src 'none'; ${form}`);
  return headers;
}

function siteOrigin(env, url) {
  const configured = String(env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  return configured || url.origin;
}

function safeReturnPath(raw) {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || raw.includes("://")) return "/";
  return raw;
}

async function checkout(request, env, url) {
  const planCode = url.searchParams.get("plan") || "";
  if (!planOf(planCode)) return Response.redirect(new URL("/pricing/", url), 302);
  const key = paymentKey(env);
  const project = projectId(env);
  if (!key || !project) return Response.redirect(new URL("/pricing/?pay=payment_not_connected", url), 302);
  const returnPath = safeReturnPath(url.searchParams.get("return"));
  const user = await currentUser(request, env);
  if (!user) {
    const returnTo = `/api/pay/checkout?plan=${encodeURIComponent(planCode)}&return=${encodeURIComponent(returnPath)}`;
    return Response.redirect(new URL(`/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`, url), 302);
  }
  const sid = cookie(request, "shipsite_sid");
  if (env.DB) {
    const visitor = /^[0-9a-f]{16}$/.test(sid) ? sid : null;
    const checkoutProps = {
      plan: planCode,
      plan_id: planCode,
      ...(url.searchParams.get("offer") ? { offer_id: url.searchParams.get("offer") } : {}),
      ...(url.searchParams.get("variant") ? { variant: url.searchParams.get("variant") } : {}),
      ...(url.searchParams.get("moment") ? { moment: url.searchParams.get("moment") } : {}),
      ...(url.searchParams.get("sfr") ? { ref: url.searchParams.get("sfr") } : {}),
    };
    await insertEvent(env, "checkout_start", "/pricing/", checkoutProps, visitor, "evs_").catch(() => undefined);
    await insertEvent(env, "checkout_started", "/pricing/", checkoutProps, visitor, "evs_").catch(() => undefined);
  }
  await ensureCustomerColumn(env);
  try {
    const session = await createCheckoutSession(key, project, planCode, {
      origin: siteOrigin(env, url),
      accountId: user.id,
      email: user.email,
      returnPath,
      sid: /^[0-9a-f]{16}$/.test(sid) ? sid : "",
    });
    if (!session.url) return Response.redirect(new URL("/pricing/?pay=checkout_failed", url), 302);
    return new Response(null, { status: 303, headers: payHeaders({ Location: session.url }) });
  } catch (error) {
    console.warn(`checkout_failed:${error?.message || error} stripe=${JSON.stringify(error?.stripe?.error || {})}`);
    return Response.redirect(new URL("/pricing/?pay=checkout_failed", url), 302);
  }
}

async function payReturn(request, env, url) {
  const sessionId = url.searchParams.get("session_id") || "";
  const key = paymentKey(env);
  if (!key || !sessionId) return Response.redirect(new URL("/pricing/?pay=return_missing", url), 302);
  if (!env.DB) return Response.redirect(new URL("/pricing/?pay=unavailable", url), 302);
  try {
    const session = await retrieveCheckoutSession(key, sessionId);
    const paid = session.payment_status === "paid" || session.status === "complete";
    if (paid) await recordPurchase(env, session);
    const dest = new URL(safeReturnPath(session.metadata?.return_path), siteOrigin(env, url));
    dest.searchParams.set("checkout", paid ? "success" : "pending");
    const headers = payHeaders({ Location: dest.toString() });
    if (paid) {
      const email = session.customer_details?.email || session.customer_email || session.metadata?.email || "";
      const setCookie = await grantBuyerSession(env, email);
      if (setCookie) headers.append("Set-Cookie", setCookie);
    }
    return new Response(null, { status: 302, headers });
  } catch {
    return Response.redirect(new URL("/pricing/?pay=return_failed", url), 302);
  }
}

async function portal(request, env, url) {
  const key = paymentKey(env);
  if (!key) return Response.redirect(new URL("/pricing/?pay=payment_not_connected", url), 302);
  const user = await currentUser(request, env);
  if (!user) return Response.redirect(new URL("/api/auth/google/start?returnTo=%2Fapi%2Fpay%2Fportal", url), 302);
  await ensureCustomerColumn(env);
  const row = env.DB
    ? await env.DB.prepare("SELECT stripe_customer_id FROM export_subscriptions WHERE account_id = ?").bind(user.id).first()
    : null;
  if (!row?.stripe_customer_id) return Response.redirect(new URL("/pricing/", url), 302);
  try {
    const session = await createPortalSession(key, { origin: siteOrigin(env, url), customerId: String(row.stripe_customer_id) });
    return new Response(null, { status: 303, headers: payHeaders({ Location: session.url }) });
  } catch {
    return Response.redirect(new URL("/pricing/?pay=portal_failed", url), 302);
  }
}

let customerColumnReady = false;

async function ensureCustomerColumn(env) {
  if (customerColumnReady || !env.DB) return;
  try {
    await env.DB.prepare("ALTER TABLE export_subscriptions ADD COLUMN stripe_customer_id TEXT").run();
  } catch { /* already present */ }
  customerColumnReady = true;
}

function isLiveKey(env) {
  const key = String(env.PAYMENT_SECRET_KEY || "");
  return key.startsWith("sk_live_") || key.startsWith("rk_live_");
}

function wantsHtml(request) {
  const mode = request.headers.get("sec-fetch-mode") || "";
  const accept = request.headers.get("accept") || "";
  return mode === "navigate" || accept.includes("text/html");
}

async function recordPurchase(env, obj, fallbackTier) {
  const tierId = String(obj.metadata?.shipsite_tier_id || fallbackTier || "");
  if (!tierId || !planOf(tierId)) return;
  const amount = Number(obj.amount_total ?? obj.amount_paid ?? obj.amount ?? 0) / 100;
  const customer = String(obj.customer || obj.customer_details?.email || obj.customer_email || "");
  const purchaseProps = { plan: tierId, plan_id: tierId, amount_usd: amount };
  if (customer) purchaseProps.customer = customer;
  if (obj.metadata?.offer) purchaseProps.offer = String(obj.metadata.offer);
  if (!isLiveKey(env) || obj.livemode === false) purchaseProps.test = true;
  const orderId = String(obj.id || "");
  const already = orderId
    ? await env.DB.prepare("SELECT id FROM shipsite_events WHERE name = 'purchase' AND props LIKE ?").bind(`%"order":"${orderId}"%`).first()
    : null;
  if (!already && orderId) {
    purchaseProps.order = orderId;
    await insertEvent(env, "purchase", "/pricing/", purchaseProps, obj.metadata?.shipsite_sid || null, "evs_");
    const prior = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM shipsite_events WHERE name = 'purchase' AND json_extract(props, '$.customer') = ? AND json_extract(props, '$.order') != ?",
    ).bind(customer || "", orderId).first();
    }

  const accountId = String(obj.client_reference_id || obj.metadata?.account_id || "");
  if (!accountId) return;
  await ensureCustomerColumn(env);
  if (tierId === "pack-3" || tierId === "pack-10") {
    const exports = tierId === "pack-3" ? 3 : 10;
    await env.DB.prepare(
      "INSERT OR IGNORE INTO export_pack_grants (order_id, account_id, exports, created_at) VALUES (?, ?, ?, ?)",
    ).bind(orderId, accountId, exports, new Date().toISOString()).run();
    return;
  }
  const tier = tierOf(tierId);
  if (!tier) return;
  const customerId = String(obj.customer || "");
  await env.DB.prepare(
    "INSERT INTO export_subscriptions (account_id, plan_code, tier, status, stripe_customer_id, updated_at) VALUES (?, ?, ?, 'active', ?, ?) ON CONFLICT(account_id) DO UPDATE SET plan_code = excluded.plan_code, tier = excluded.tier, status = 'active', stripe_customer_id = COALESCE(excluded.stripe_customer_id, export_subscriptions.stripe_customer_id), updated_at = excluded.updated_at",
  ).bind(accountId, tierId, tier, customerId || null, new Date().toISOString()).run();
}

async function webhook(request, env) {
  const key = paymentKey(env);
  if (!key) return json({ error: "payment_not_connected" }, 503);
  if (!env.DB) return json({ error: "unavailable" }, 503);
  await ensureCustomerColumn(env);
  const payload = await request.text();
  const sig = request.headers.get("stripe-signature") || "";
  const secret = String(env.PAYMENT_WEBHOOK_SECRET || "");
  if (!secret || !sig || !(await verifyStripeSignature(payload, sig, secret))) {
    return json({ error: "invalid_signature" }, 400);
  }
  let event;
  try { event = JSON.parse(payload); } catch { return json({ error: "invalid_body" }, 400); }
  const type = event.type || "";
  const obj = event.data?.object || {};
  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && (obj.payment_status === "paid" || obj.status === "complete")) {
    await recordPurchase(env, obj);
  }
  if (type === "invoice.paid" && obj.billing_reason && obj.billing_reason !== "subscription_create") {
    const subId = String(obj.subscription || "");
    let tierId = String(obj.metadata?.shipsite_tier_id || obj.subscription_details?.metadata?.shipsite_tier_id || "");
    if (!tierId && subId) {
      try {
        const sub = await stripeGet(key, `/subscriptions/${encodeURIComponent(subId)}`);
        tierId = String(sub.metadata?.shipsite_tier_id || "");
        obj.metadata = { ...(obj.metadata || {}), ...sub.metadata };
      } catch { /* renewal still recorded below if the tier is known */ }
    }
    if (tierId) await recordPurchase(env, { ...obj, metadata: { ...(obj.metadata || {}), shipsite_tier_id: tierId } }, tierId);
  }
  if (type === "customer.subscription.deleted" || (type === "customer.subscription.updated" && obj.status === "canceled")) {
    const accountId = String(obj.metadata?.account_id || "");
    if (accountId) {
      await env.DB.prepare(
        "UPDATE export_subscriptions SET status = 'canceled', updated_at = ? WHERE account_id = ?",
      ).bind(new Date().toISOString(), accountId).run();
    }
  }
  if (type === "charge.refunded" && obj.id) {
    const refundId = String(obj.id);
    const refunded = await env.DB.prepare("SELECT id FROM shipsite_events WHERE name = 'refund' AND props LIKE ?").bind(`%"refund":"${refundId}"%`).first();
    if (!refunded) {
      const refundProps = {
        plan: String(obj.metadata?.shipsite_tier_id || ""),
        amount_usd: Number(obj.amount_refunded ?? obj.amount ?? 0) / 100,
        refund: refundId,
      };
      if (!isLiveKey(env) || obj.livemode === false) refundProps.test = true;
      await insertEvent(env, "refund", "/pricing/", refundProps, obj.metadata?.shipsite_sid || null, "evs_");
    }
    await env.DB.prepare("UPDATE export_pack_grants SET exports = 0 WHERE order_id = ?").bind(refundId).run();
    const accountId = String(obj.metadata?.account_id || "");
    if (accountId && obj.refunded) {
      await env.DB.prepare(
        "UPDATE export_subscriptions SET status = 'refunded', updated_at = ? WHERE account_id = ?",
      ).bind(new Date().toISOString(), accountId).run();
    }
  }
  return json({ received: true });
}
