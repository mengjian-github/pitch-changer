import { currentUser, grantBuyerSession } from "./auth.mjs";
import { settleTrialTask } from "./trial-task.mjs";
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

// A grant or purchase record only counts when the provider object carries this
// site's project metadata. A mismatch means another site's checkout leaked here.
function projectMatches(metadata, env) {
  const mdProject = String(metadata?.shipsite_project_id || "").trim();
  const siteProject = projectId(env);
  return !siteProject || !mdProject || mdProject === siteProject;
}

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
  if (path === "/api/pay/plan" && request.method === "GET") {
	  if (url.searchParams.get("session_id")) return planSession(request, env, url);
	  return plan(request, env);
	}
  if (path === "/api/export/claim" && request.method === "POST") return claim(request, env);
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

const SERVER_ONLY_EVENTS = new Set(["purchase", "refund", "checkout_started", "checkout_completed", "first_paid_use", "trial_task"]);
const EVENT_NAME = /^[a-z][a-z0-9_]{0,63}$/;
// 120: a full visitor journey is ~15 events, but QA and the platform's re-checks browse from one shared
// runner IP, and a cap it can cross in one run silently drops the visit, export and checkout events of a
// real run (the preview record was missing exactly those). Still caps abuse.
const MAX_EVENTS_PER_VISIT = 120;

function eventId(prefix = "evt_") {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// A browser version claim is only ever validated against this shape; the
// server writers never trust one and stamp SHIPSITE_EVENT_VERSION instead.
const EVENT_VERSION_RE = /^ver_[a-zA-Z0-9_.-]{1,124}$/;

function eventVersion(env) {
  const version = env?.SHIPSITE_EVENT_VERSION;
  return typeof version === "string" && EVENT_VERSION_RE.test(version) ? version : null;
}

/** Keeps only validated first-party props on a browser event: a
 * site_version_id must match the kit's shape, entrance is a boolean. */
function sanitizeBrowserProps(props) {
  if (props.site_version_id !== undefined && !(typeof props.site_version_id === "string" && EVENT_VERSION_RE.test(props.site_version_id))) {
    delete props.site_version_id;
  }
  if (props.entrance !== undefined) props.entrance = props.entrance === true;
  return props;
}

/** Server writers (checkout_started, purchase, refund, first_paid_use) ignore
 * any browser version claim and stamp only the validated env version, or none. */
function stampServerVersion(env, props) {
  delete props.site_version_id;
  const version = eventVersion(env);
  if (version) props.site_version_id = version;
  return props;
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

async function insertEvent(env, name, path, props, sid, prefix = "evt_", idIn = null) {
  // A client-chosen id is trusted only for the shape of an evt_/evs_ id;
  // anything else gets a fresh server id, so a forged id cannot collide.
  const shaped = typeof idIn === "string" && /^(evt_|evs_)[0-9a-f]{16}$/.test(idIn) ? idIn : null;
  // A retried POST replays its ids: one row per event, so a re-sent
  // page_view or visit never doubles the count. A client id that already has
  // a row hits the primary key, and that replay stores nothing new.
  const id = shaped ?? eventId(prefix);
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

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Records checkout_started with a stable server-side order key (SHA-256 of the
 * Stripe checkout session id). If the same order key already has a row within
 * 24h, that row is updated instead of a duplicate insert.
 */
async function recordCheckoutStarted(env, props, sid) {
  // checkout_started is a server writer: it never trusts a browser version claim.
  stampServerVersion(env, props);
  const orderKey = String(props.order_key || "");
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  let existing = null;
  if (orderKey) {
    // A LIKE pattern carrying the 64-char hex key is rejected by D1; match in JS.
    const { results } = await env.DB.prepare(
      "SELECT id, props FROM shipsite_events WHERE name = 'checkout_started' AND occurred_at >= ? ORDER BY occurred_at DESC LIMIT 200",
    ).bind(since).all();
    existing = (results || []).find((row) => {
      try { return JSON.parse(row.props)?.order_key === orderKey; } catch { return false; }
    }) || null;
  }
  if (existing?.id) {
    await env.DB.prepare(
      "UPDATE shipsite_events SET props = ?, occurred_at = ?, sid = COALESCE(?, sid) WHERE id = ?",
    ).bind(JSON.stringify(props), new Date().toISOString(), sid, existing.id).run();
    return existing.id;
  }
  return insertEvent(env, "checkout_started", "/pricing/", props, sid, "evs_");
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
  let stored = 0;
  for (const item of items) {
    const path = typeof item.path === "string" && item.path.length <= 200 ? item.path : "";
    const props = item.props && typeof item.props === "object" && !Array.isArray(item.props) ? { ...item.props } : {};
    sanitizeBrowserProps(props);
    props.visit = visit;
    // A replayed POST (same event id) must not double a count: insertEvent
    // ignores an id that already exists, so only a new row counts as stored.
    const { id, inserted } = await insertEvent(env, item.name, path, props, sidOf(item, props), "evt_", item.id);
    ids.push(id);
    if (inserted) stored += 1;
  }
  return json({ ok: true, id: ids[0], stored });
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
  if (user) return { kind: "account", id: user.id, email: user.email };
  const session = cookie(request, "pc_session");
  if (session && env.DB) {
    const row = await env.DB.prepare("SELECT account_id FROM sessions WHERE id = ?").bind(session).first();
    if (row) {
      const id = String(row.account_id);
      return { kind: "account", id, email: id.startsWith("buyer:") ? id.slice(6) : "" };
    }
  }
  const anon = cookie(request, "pc_anon");
  return { kind: "anon", id: anon || "" };
}

async function tierFor(env, owner) {
  if (owner.kind !== "account" || !env.DB) return "free";
  for (const id of accountIdsOf(owner)) {
    const row = await env.DB.prepare("SELECT tier, status FROM export_subscriptions WHERE account_id = ?").bind(id).first();
    if (row && (row.status === "active" || row.status === "trialing") && LIMITS[row.tier]) return row.tier;
  }
  return "free";
}

/** Account ids a signed-in user's entitlements can live under: their own id, plus the buyer-email account a guest checkout created. */
function accountIdsOf(owner) {
  const ids = [owner.id];
  if (owner.email) {
    const buyer = `buyer:${owner.email.toLowerCase()}`;
    if (buyer !== owner.id) ids.push(buyer);
  }
  return ids;
}

function idPlaceholders(ids) {
  return ids.map(() => "?").join(", ");
}

/** Which account a webhook object's entitlements belong to: metadata.account_id, else the subscription's stored customer id, else the buyer-email account. */
async function resolveEntitlementAccount(env, obj) {
  const fromMeta = String(obj.metadata?.account_id || "");
  if (fromMeta) return fromMeta;
  if (env.DB) {
    const customerId = String(obj.customer || "");
    if (customerId) {
      const row = await env.DB.prepare("SELECT account_id FROM export_subscriptions WHERE stripe_customer_id = ? ORDER BY updated_at DESC LIMIT 1").bind(customerId).first();
      if (row) return String(row.account_id);
    }
  }
  const email = String(obj.customer_details?.email || obj.customer_email || obj.metadata?.email || "").toLowerCase();
  return email ? `buyer:${email}` : "";
}

async function packRemaining(env, owner) {
  if (owner.kind !== "account" || !env.DB) return 0;
  const ids = accountIdsOf(owner);
  const grants = await env.DB.prepare(`SELECT COALESCE(SUM(exports), 0) AS n FROM export_pack_grants WHERE account_id IN (${idPlaceholders(ids)})`).bind(...ids).first();
  const used = await env.DB.prepare(`SELECT COUNT(*) AS n FROM export_claims WHERE owner_kind = 'account' AND owner_id IN (${idPlaceholders(ids)}) AND source = 'pack'`).bind(...ids).first();
  return Math.max(0, Number(grants?.n ?? 0) - Number(used?.n ?? 0));
}

/** Monthly claims counted across all of a signed-in user's account ids (their own and the buyer-email account guest checkout created). */
async function monthlyUsed(env, owner, month) {
  if (owner.kind !== "account" || !env.DB) return 0;
  const ids = accountIdsOf(owner);
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM export_claims WHERE owner_kind = ? AND owner_id IN (${idPlaceholders(ids)}) AND utc_month = ? AND source = 'monthly'`).bind(owner.kind, ...ids, month).first();
  return Number(row?.n ?? 0);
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
    // Buyer identity and the private grant behind a checkout are revealed only
    // to a verified session whose account email matches the checkout itself.
    const me = await account(request, env);
    if (!me?.id || me.kind !== "account") return json({ error: "sign_in_required" }, 401);
    const custEmail = String(session.customer_details?.email || session.customer_email || "").toLowerCase();
    const myEmail = String(me.email || "").toLowerCase();
    if (!custEmail || !myEmail || custEmail !== myEmail) return json({ error: "not_allowed" }, 403);
    const tierId = String(session.metadata?.shipsite_tier_id || "");
    const planRow = planOf(tierId);
    // A completed session can still be unpaid (async payment): only payment_status=paid grants.
    const paid = session.payment_status === "paid" && projectMatches(session.metadata, env);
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
  const planLimits = {
    free: { limits: { exports_per_month: LIMITS.free.exports, max_file_minutes: LIMITS.free.max_minutes, max_file_mb: LIMITS.free.max_bytes === null ? null : Math.round(LIMITS.free.max_bytes / 1048576), export_quality: `MP3 ${LIMITS.free.mp3_kbps}kbps`, batch_files: LIMITS.free.batch_max, key_bpm_detection: true } },
    pro: { limits: { exports_per_month: LIMITS.pro.exports, max_file_minutes: LIMITS.pro.max_minutes, max_file_mb: Math.round(LIMITS.pro.max_bytes / 1048576), export_quality: "MP3 320kbps + lossless WAV", batch_files: LIMITS.pro.batch_max, key_bpm_detection: true } },
    studio: { limits: { exports_per_month: LIMITS.studio.exports, max_file_minutes: LIMITS.studio.max_minutes, max_file_mb: Math.round(LIMITS.studio.max_bytes / 1048576), export_quality: "MP3 320kbps + lossless WAV", batch_files: LIMITS.studio.batch_max, key_bpm_detection: true } },
    "pack-3": { limits: { exports: 3, subscription: false } },
    "pack-10": { limits: { exports: 10, subscription: false } },
  };
  // A cookie-free visitor is nobody yet: they see only the free plan and the
  // public limits — no per-visitor remaining counts, no buyer identity, no
  // private grants. Nothing is written and no cookie is set for this read.
  if (!request.headers.get("Cookie")) {
    return json({
      tier: "free",
      signed_in: false,
      monthly_allowance: LIMITS.free.exports,
      remaining_monthly: LIMITS.free.exports,
      remaining_pack: 0,
      limits: limitsOf("free"),
      plans: planLimits,
    });
  }
  const owner = await account(request, env);
  const tier = await tierFor(env, owner);
  const used = await monthlyUsed(env, owner, monthNow());
  return json({
    tier,
    signed_in: owner.kind === "account",
    monthly_allowance: LIMITS[tier].exports,
    remaining_monthly: Math.max(0, LIMITS[tier].exports - used),
    remaining_pack: await packRemaining(env, owner),
    limits: limitsOf(tier),
    plans: planLimits,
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
  const used = await monthlyUsed(env, owner, month);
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
  // Server-only production measurement: one trial_task row per logical job,
  // keyed on the stable server job id (claim_id), INSERT OR IGNORE (a replayed
  // claim settles once). Never trust a browser report for this.
  await settleTrialTask(env, { jobId: claimId, allowed, source, tier, used, freeExports: LIMITS.free.exports });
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
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || raw.includes("://")) return "/pricing/";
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
  const sid = cookie(request, "shipsite_sid");
  const tag = /^[\w:.-]{1,40}$/.test(String(url.searchParams.get("offer") || "")) ? String(url.searchParams.get("offer")) : "";
  const moment = /^[\w:.-]{1,40}$/.test(String(url.searchParams.get("moment") || "")) ? String(url.searchParams.get("moment")) : "";
  const ref = /^[0-9a-f]{16}$/.test(String(url.searchParams.get("ref") || "")) ? String(url.searchParams.get("ref"))
    : /^[0-9a-f]{16}$/.test(String(url.searchParams.get("sfr") || "")) ? String(url.searchParams.get("sfr")) : "";
  const synthetic = url.searchParams.get("synthetic") === "1";
  await ensureCustomerColumn(env);
  try {
    const session = await createCheckoutSession(key, project, planCode, {
      origin: siteOrigin(env, url),
      accountId: user?.id || "",
      email: user?.email || "",
      returnPath,
      sid: /^[0-9a-f]{16}$/.test(sid) ? sid : "",
    });
    if (env.DB) {
      const props = { plan: planCode, plan_id: planCode };
      if (tag) props.offer_id = tag;
      if (moment) props.moment = moment;
      if (ref) props.ref = ref;
      if (!props.offer_id) props.offer_id = planCode;
      // Synthetic/test-mode runs are excluded from real conversion counts.
      if (synthetic || session.livemode === false) props.synthetic = true;
      if (session.id) props.order_key = await sha256Hex(session.id);
      await recordCheckoutStarted(env, props, /^[0-9a-f]{16}$/.test(sid) ? sid : null).catch(() => undefined);
    }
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
    // The account that started a signed-in checkout is the account that must
    // receive it on return. A guest session is created only for a guest (or an
    // existing guest buyer); it must never replace a Google account's cookie.
    const user = await currentUser(request, env);
    const session = await retrieveCheckoutSession(key, sessionId);
    // Only a genuinely paid session that belongs to this project grants access;
    // status=complete alone can be an unpaid (async) session.
    const paid = session.payment_status === "paid" && projectMatches(session.metadata, env);
    if (paid) await recordPurchase(env, session);
    const dest = new URL(safeReturnPath(session.metadata?.return_path), siteOrigin(env, url));
    dest.searchParams.set("checkout", paid ? "success" : "pending");
    const headers = payHeaders({ Location: dest.toString() });
    if (paid) {
      const email = String(session.customer_details?.email || session.customer_email || session.metadata?.email || "").toLowerCase();
      const buyerId = `buyer:${email}`;
      if (!email) return Response.redirect(new URL("/pricing/?pay=return_failed", url), 302);
      if (user && !user.id.startsWith("google:") && user.id !== buyerId) {
        return Response.redirect(new URL("/pricing/?pay=return_failed", url), 302);
      }
      if (!user || user.id.startsWith("buyer:")) {
        const setCookie = await grantBuyerSession(env, email);
        if (setCookie) headers.append("Set-Cookie", setCookie);
      }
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
  if (!projectMatches(obj.metadata, env)) return;
  const amount = Number(obj.amount_total ?? obj.amount_paid ?? obj.amount ?? 0) / 100;
  const purchaseProps = { plan: tierId, amount_usd: amount };
  if (obj.metadata?.offer) purchaseProps.offer = String(obj.metadata.offer);
  if (!isLiveKey(env) || obj.livemode === false) purchaseProps.test = true;
  stampServerVersion(env, purchaseProps);
  const orderId = String(obj.id || "");
  const already = orderId
    ? await env.DB.prepare("SELECT id FROM shipsite_events WHERE name = 'purchase' AND props LIKE ?").bind(`%"order":"${orderId}"%`).first()
    : null;
  if (!already && orderId) {
    purchaseProps.order = orderId;
    await insertEvent(env, "purchase", "/pricing/", purchaseProps, obj.metadata?.shipsite_sid || null, "evs_");
  }
  // Entitlements bind to the buyer-email account when guest checkout sent no
  // client_reference_id / metadata.account_id (same convention as grantBuyerSession).
  const accountId = String(obj.client_reference_id || obj.metadata?.account_id || "");
  const buyerEmail = String(obj.customer_details?.email || obj.customer_email || obj.metadata?.email || "").toLowerCase();
  const resolvedAccountId = accountId || (buyerEmail ? `buyer:${buyerEmail}` : "");
  if (!resolvedAccountId) return;
  const paidBefore = await env.DB
    .prepare("SELECT id FROM shipsite_events WHERE name = 'first_paid_use' AND props LIKE ?")
    .bind(`%"account":"${resolvedAccountId}"%`)
    .first()
    .catch(() => null);
  if (!paidBefore) {
    const firstProps = { plan: tierId, account: resolvedAccountId };
    stampServerVersion(env, firstProps);
    await insertEvent(env, "first_paid_use", "/pricing/", firstProps, obj.metadata?.shipsite_sid || null, "evs_").catch(() => undefined);
  }
  await ensureCustomerColumn(env);
  if (tierId === "pack-3" || tierId === "pack-10") {
    const exports = tierId === "pack-3" ? 3 : 10;
    await env.DB.prepare(
      "INSERT OR IGNORE INTO export_pack_grants (order_id, account_id, exports, created_at) VALUES (?, ?, ?, ?)",
    ).bind(orderId, resolvedAccountId, exports, new Date().toISOString()).run();
    return;
  }
  const tier = tierOf(tierId);
  if (!tier) return;
  const customerId = String(obj.customer || "");
  await env.DB.prepare(
    "INSERT INTO export_subscriptions (account_id, plan_code, tier, status, stripe_customer_id, updated_at) VALUES (?, ?, ?, 'active', ?, ?) ON CONFLICT(account_id) DO UPDATE SET plan_code = excluded.plan_code, tier = excluded.tier, status = 'active', stripe_customer_id = COALESCE(excluded.stripe_customer_id, export_subscriptions.stripe_customer_id), updated_at = excluded.updated_at",
  ).bind(resolvedAccountId, tierId, tier, customerId || null, new Date().toISOString()).run();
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
  let outcome;
  try {
    outcome = await fulfillStripeEvent(event, env);
  } catch (error) {
    console.error("webhook_fulfillment_failed", error?.message || error);
    return json({ error: "fulfillment_failed" }, 500);
  }
  if (outcome === false) return json({ error: "fulfillment_failed" }, 500);
  return json({ received: true });
}

// Shared fulfillment for an ALREADY VERIFIED Stripe event. Both the site's own
// /api/pay/webhook (after STRIPE_WEBHOOK_SECRET verification) and the platform
// relay mount /api/pay/relay (after OWNER_RELAY_SECRET verification in
// lib/shipsite-relay.mjs) call it. It owns only business effect — order,
// buyer, plan, price, currency, amount, livemode, refund, subscription and
// entitlement writes — plus dedupe: by Stripe event id in the shared
// shipsite_relay_events ledger (also written by the relay module, so one
// event id is fulfilled at most once across both paths) and by order/business
// effect inside each branch (idempotent upserts, refund-id lookup below).
// Returns { received: true } only after the DB writes commit; throws or
// returns false on failure so the caller retries.
export async function fulfillStripeEvent(event, env) {
  if (!env.DB) throw new Error("fulfillment_db_missing");
  if (event?.type === "shipsite.relay.probe") return { received: true };
  await ensureCustomerColumn(env);
  const eventId = String(event?.id || "");
  if (eventId) {
    const claim = await env.DB.prepare(
      "INSERT OR IGNORE INTO shipsite_relay_events (event_id, event_type, processed_at_ms) VALUES (?, ?, ?)",
    ).bind(eventId, String(event.type || "").slice(0, 120), Date.now()).run();
    if (!claim.meta?.changes) return { received: true, duplicate: true };
  }
  try {
    const type = event.type || "";
    const obj = event.data?.object || {};
  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && obj.payment_status === "paid" && projectMatches(obj.metadata, env)) {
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
    const accountId = await resolveEntitlementAccount(env, obj);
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
    return { received: true };
  } catch (error) {
    // Roll the claim back so a retry (webhook or relay) can fulfil this event.
    if (eventId) {
      await env.DB.prepare("DELETE FROM shipsite_relay_events WHERE event_id = ?")
        .bind(eventId).run().catch(() => undefined);
    }
    throw error;
  }
}
