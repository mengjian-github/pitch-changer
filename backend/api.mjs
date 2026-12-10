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
  if (path === "/api/pay/plan" && request.method === "GET") return plan(request, env);
  if (path === "/api/export/claim" && request.method === "POST") return claim(request, env);
  if (path === "/api/pay/checkout" && request.method === "GET") return checkout(request, env, url);
  if (path === "/api/pay/portal" && request.method === "GET") return portal(env, url);
  if (path === "/api/pay/return" && request.method === "GET") {
    return Response.redirect(new URL("/?paid=1", url), 302);
  }
  if (path === "/api/pay/webhook" && request.method === "POST") return webhook(request, env, url);
  if (path === "/api/pay/status" && request.method === "GET") {
    const key = env.PAYMENT_SECRET_KEY || env.PAYMENT_TEST_SECRET_KEY || "";
    return json({ keysBound: Boolean(key), mode: key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : "test", project: env.SHIPSITE_PROJECT_ID || "" });
  }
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

function paymentKey(env) {
  return env.SHIPSITE_ENVIRONMENT === "production" ? env.PAYMENT_SECRET_KEY : (env.PAYMENT_TEST_SECRET_KEY || env.PAYMENT_SECRET_KEY);
}

async function checkout(request, env, url) {
  const planCode = url.searchParams.get("plan") || "";
  if (!/^(pro|pro_yearly|studio|studio_yearly|pack_3|pack_10)$/.test(planCode)) {
    return Response.redirect(new URL("/pricing/", url), 302);
  }
  if (env.DB) {
    const sid = cookie(request, "shipsite_sid");
    await insertEvent(env, "checkout_started", "/pricing/", { plan: planCode, plan_id: planCode }, /^[0-9a-f]{16}$/.test(sid) ? sid : null, "evs_").catch(() => undefined);
  }
  if (!paymentKey(env)) return Response.redirect(new URL("/pricing/?pay=payment_not_connected", url), 302);
  return Response.redirect(new URL("/pricing/?pay=payment_not_connected", url), 302);
}

function portal(env, url) {
  if (!paymentKey(env)) return Response.redirect(new URL("/pricing/?pay=payment_not_connected", url), 302);
  return Response.redirect(new URL("/pricing/", url), 302);
}

async function webhook(request, env) {
  if (!paymentKey(env)) return json({ error: "payment_not_connected" }, 503);
  if (!env.DB) return json({ error: "unavailable" }, 503);
  const sig = request.headers.get("stripe-signature") || "";
  if (!sig) return json({ error: "invalid_signature" }, 400);
  let event;
  try { event = await request.json(); } catch { return json({ error: "invalid_body" }, 400); }
  const type = event.type || "";
  const obj = event.data?.object || {};
  if (type === "checkout.session.completed" && obj.metadata?.shipsite_tier_id) {
    const tierId = String(obj.metadata.shipsite_tier_id);
    const amount = Number(obj.amount_total ?? 0) / 100;
    const purchaseProps = { plan: tierId, amount_usd: amount };
    if (obj.metadata.offer) purchaseProps.offer = String(obj.metadata.offer);
    if (!String(env.PAYMENT_SECRET_KEY || "").startsWith("sk_live_") && !String(env.PAYMENT_SECRET_KEY || "").startsWith("rk_live_")) {
      purchaseProps.test = true;
    }
    const orderId = String(obj.id || "");
    const already = orderId
      ? await env.DB.prepare("SELECT id FROM shipsite_events WHERE name = 'purchase' AND props LIKE ?").bind(`%"order":"${orderId}"%`).first()
      : null;
    if (!already) {
      purchaseProps.order = orderId;
      await insertEvent(env, "purchase", "/pricing/", purchaseProps, obj.metadata.shipsite_sid || null, "evs_");
    }
    const accountId = String(obj.client_reference_id || obj.metadata.account_id || "");
    if (tierId === "pack_3" || tierId === "pack_10") {
      const exports = tierId === "pack_3" ? 3 : 10;
      await env.DB.prepare(
        "INSERT OR IGNORE INTO export_pack_grants (order_id, account_id, exports, created_at) VALUES (?, ?, ?, ?)",
      ).bind(String(obj.id), accountId, exports, new Date().toISOString()).run();
    } else {
      const tier = tierOf(tierId);
      if (tier && accountId) {
        await env.DB.prepare(
          "INSERT INTO export_subscriptions (account_id, plan_code, tier, status, updated_at) VALUES (?, ?, ?, 'active', ?) ON CONFLICT(account_id) DO UPDATE SET plan_code = excluded.plan_code, tier = excluded.tier, status = 'active', updated_at = excluded.updated_at",
        ).bind(accountId, tierId, tier, new Date().toISOString()).run();
      }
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
      if (!String(env.PAYMENT_SECRET_KEY || "").startsWith("sk_live_") && !String(env.PAYMENT_SECRET_KEY || "").startsWith("rk_live_")) {
        refundProps.test = true;
      }
      await insertEvent(env, "refund", "/pricing/", refundProps, obj.metadata?.shipsite_sid || null, "evs_");
    }
    await env.DB.prepare("UPDATE export_pack_grants SET exports = 0 WHERE order_id = ?").bind(refundId).run();
  }
  return json({ received: true });
}
