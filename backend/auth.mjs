/**
 * Google sign-in for this site.
 *
 * When GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set, visitors sign in
 * with this site's own Google client (openid email profile, state and nonce,
 * the id_token checked against Google's keys). When they are not, the same
 * routes fall back to Shipsite's sign-in broker (SHIPSITE_SIGN_IN_BROKER and
 * SHIPSITE_SIGN_IN_BROKER_KEY). Accounts and sessions live in this site's D1
 * either way, in shipsite_sessions (token hashed, user_sub, user_email).
 *
 *   GET  /api/auth/config
 *   GET  /api/auth/google/start
 *   GET  /api/auth/google/callback
 *   GET  /api/auth/me
 *   POST /api/auth/logout
 */

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const GOOGLE_TIMEOUT_MS = 10000;
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const STATE_TTL_SECONDS = 60 * 10;
const SESSION_COOKIE = "shipsite_session";
const HINT_COOKIE = "shipsite_session_hint";
const OAUTH_COOKIE = "shipsite_oauth";

const AUTH_SCHEMA = `
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_sub TEXT NOT NULL,
  user_email TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

function cookieValue(request, name) {
  const raw = request.headers.get("cookie") ?? "";
  const hit = raw.split(";").map((part) => part.trim()).find((part) => part.startsWith(name + "="));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : "";
}

function randomHex(bytes = 32) {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return [...buffer].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64Url(text) {
  return bytesToBase64Url(new TextEncoder().encode(text));
}

function fromBase64Url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function sha256Hex(input) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function googleClient(env) {
  const id = typeof env.GOOGLE_CLIENT_ID === "string" ? env.GOOGLE_CLIENT_ID.trim() : "";
  const secret = typeof env.GOOGLE_CLIENT_SECRET === "string" ? env.GOOGLE_CLIENT_SECRET.trim() : "";
  return id && secret ? { id, secret } : null;
}

/** Where the platform owner's sites start sign-in, and the key its answer is signed with. */
function signInBroker(env) {
  const raw = typeof env.SHIPSITE_SIGN_IN_BROKER === "string" ? env.SHIPSITE_SIGN_IN_BROKER.trim() : "";
  const key = typeof env.SHIPSITE_SIGN_IN_BROKER_KEY === "string" ? env.SHIPSITE_SIGN_IN_BROKER_KEY.trim() : "";
  if (!raw || !key) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? { url, key } : null;
  } catch {
    return null;
  }
}

/** Direct client when set; the broker only when it is not. */
function signInMode(env) {
  if (googleClient(env)) return "google";
  if (signInBroker(env)) return "broker";
  return null;
}

/** A return address on this site only: a path, never another origin. */
function safeReturnPath(raw) {
  const value = String(raw ?? "").slice(0, 512);
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f]/.test(value)) return "/";
  return value;
}

function withQuery(path, key, value) {
  const [base, hash = ""] = path.split("#");
  return `${base}${base.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}${hash ? `#${hash}` : ""}`;
}

function redirectTo(location, cookies = []) {
  const headers = new Headers({ Location: location, "cache-control": "no-store" });
  for (const item of cookies) headers.append("set-cookie", item);
  return new Response(null, { status: 302, headers });
}

function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

let schemaReady = false;

async function ensureSchema(env) {
  if (schemaReady || !env.DB) return;
  for (const statement of AUTH_SCHEMA.split(";").map((part) => part.trim()).filter(Boolean)) {
    await env.DB.prepare(statement).run();
  }
  schemaReady = true;
}

export async function currentUser(request, env) {
  if (!env.DB) return null;
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return null;
  await ensureSchema(env);
  const row = await env.DB.prepare(
    "SELECT user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash = ?",
  ).bind(await sha256Hex(token)).first();
  if (!row || String(row.expires_at) <= new Date().toISOString()) return null;
  return { id: String(row.user_sub), email: String(row.user_email ?? "") };
}

async function handleConfig(env) {
  return json({ sign_in_ready: signInMode(env) !== null });
}

async function handleMe(request, env) {
  const user = env.DB ? await currentUser(request, env) : null;
  if (!user) return json({ signedIn: false, user: null }, 401);
  let plan = "free";
  let subscription = false;
  try {
    const row = await env.DB.prepare(
      "SELECT tier, status FROM export_subscriptions WHERE account_id = ?",
    ).bind(user.id).first();
    if (row && row.status === "active" && row.tier && row.tier !== "free") {
      plan = String(row.tier);
      subscription = true;
    }
  } catch { /* no subscription table yet: free */ }
  const email = user.email || "";
  const name = email.includes("@") ? email.slice(0, email.indexOf("@")) : null;
  return json({
    signedIn: true,
    user: { email, name, picture: null },
    plan,
    subscription,
  });
}

async function handleLogout(request, env) {
  if (env.DB) {
    await ensureSchema(env);
    const token = cookieValue(request, SESSION_COOKIE);
    if (token) {
      await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
    }
  }
  const cleared = [
    cookie(SESSION_COOKIE, "", 0),
    cookie(HINT_COOKIE, "", 0),
  ];
  const wantsHtml = (request.headers.get("accept") || "").includes("text/html")
    && request.headers.get("x-requested-with") !== "fetch";
  if (wantsHtml) {
    return redirectTo("/", cleared);
  }
  const response = json({ ok: true });
  for (const value of cleared) response.headers.append("set-cookie", value);
  return response;
}

/**
 * Production signs in on the site's own domain only: the Google client is
 * registered for https://<domain>/api/auth/google/callback, so a start or a
 * callback that arrives on another host (www, the workers.dev address) is
 * moved to that domain first. The state cookie and the callback then share
 * one host and redirect_uri is always the registered one. Preview and dev
 * are untouched.
 */
function canonicalAuthRedirect(env, url) {
  if (env.SHIPSITE_ENVIRONMENT !== "production") return null;
  const configured = String(env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  if (!configured) return null;
  let site;
  try { site = new URL(configured); } catch { return null; }
  const host = site.hostname;
  if (site.protocol !== "https:" || host === url.hostname) return null;
  if (!host.includes(".") || /(?:^|\.)(?:workers\.dev|pages\.dev|localhost|shipsite-preview\.dev)$/.test(host)) return null;
  return `${site.origin}${url.pathname}${url.search}`;
}

async function handleStart(request, env, url) {
  const canonical = canonicalAuthRedirect(env, url);
  if (canonical) return redirectTo(canonical);
  if (!env.DB) {
    return json({ error: "database_not_provisioned", detail: "This deploy has no D1 binding; sign-in is unavailable." }, 501);
  }
  const client = googleClient(env);
  const broker = client ? null : signInBroker(env);
  if (!client && !broker) {
    return json({
      error: "google_auth_not_configured",
      detail: "The site owner has not added this site's Google OAuth client (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET) yet.",
    }, 409);
  }
  const state = randomHex(16);
  const nonce = randomHex(16);
  const returnTo = safeReturnPath(url.searchParams.get("returnTo") || url.searchParams.get("return_to"));
  let authorize;
  if (broker) {
    authorize = new URL(broker.url);
    authorize.searchParams.set("returnTo", `${url.origin}/api/auth/google/callback`);
    authorize.searchParams.set("siteState", state);
  } else {
    authorize = new URL(GOOGLE_AUTH);
    authorize.searchParams.set("client_id", client.id);
    authorize.searchParams.set("redirect_uri", `${url.origin}/api/auth/google/callback`);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("scope", "openid email profile");
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("nonce", nonce);
    authorize.searchParams.set("prompt", "select_account");
  }
  const oauth = cookie(OAUTH_COOKIE, `${state}.${nonce}.${base64Url(returnTo)}`, STATE_TTL_SECONDS);
  if ((request.headers.get("accept") || "").includes("application/json")) {
    const response = json({ url: authorize.toString() });
    response.headers.append("set-cookie", oauth);
    return response;
  }
  return redirectTo(authorize.toString(), [oauth]);
}

/** The broker's signed answer, checked with this site's key; null if it is not one. */
async function verifyBrokerAssertion(key, assertion, origin, state) {
  const [payload = "", signature = ""] = String(assertion).split(".");
  if (!payload || !signature) return null;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(payload))));
  if (expected.length !== signature.length) return null;
  let diff = 0;
  for (let index = 0; index < expected.length; index += 1) diff |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  if (diff !== 0) return null;
  let claims;
  try { claims = JSON.parse(fromBase64Url(payload)); } catch { return null; }
  if (claims?.v !== 1 || claims.aud !== origin || claims.st !== state || !(Number(claims.exp) * 1000 > Date.now())) return null;
  if (typeof claims.sub !== "string" || !claims.sub || typeof claims.email !== "string" || !claims.email) return null;
  return { sub: claims.sub, email: claims.email };
}

async function googleJwks() {
  const response = await fetch(GOOGLE_JWKS, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS) });
  if (!response.ok) throw new Error("jwks_unavailable");
  const body = await response.json();
  return Array.isArray(body.keys) ? body.keys : [];
}

/** Google's id_token, signature checked, then issuer, audience, expiry and nonce. */
async function verifyIdToken(idToken, clientId, nonce) {
  const parts = String(idToken ?? "").split(".");
  if (parts.length !== 3) return null;
  let header;
  let claims;
  try {
    header = JSON.parse(fromBase64Url(parts[0]));
    claims = JSON.parse(fromBase64Url(parts[1]));
  } catch {
    return null;
  }
  if (header.alg !== "RS256" || !header.kid) return null;
  const jwk = (await googleJwks()).find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    Uint8Array.from(atob(parts[2].replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (parts[2].length % 4)) % 4)), (char) => char.charCodeAt(0)),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!valid) return null;
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const verified = claims.email_verified === true || claims.email_verified === "true";
  if (!GOOGLE_ISSUERS.has(claims.iss) || !audience.includes(clientId) || !(Number(claims.exp) * 1000 > Date.now())) return null;
  if (claims.nonce !== nonce || typeof claims.sub !== "string" || !claims.sub || !verified) return null;
  return claims;
}

export async function grantBuyerSession(env, email) {
  if (!env.DB || !email) return null;
  await ensureSchema(env);
  const sub = `buyer:${String(email).toLowerCase()}`;
  const token = randomHex(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO shipsite_sessions (id, token_hash, user_sub, user_email, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(
    `sess_${randomHex(8)}`,
    await sha256Hex(token),
    sub.slice(0, 200),
    String(email).slice(0, 320),
    expiresAt,
    new Date().toISOString(),
  ).run();
  return cookie(SESSION_COOKIE, token, SESSION_TTL_SECONDS);
}

/**
 * A guest who paid without an account has entitlements bound to
 * `buyer:<payment email>` (recordPurchase). Signing in with that email —
 * Google or any provider — moves them onto the signed-in account
 * (`google:<sub>`), so the purchase is recoverable on another device.
 */
export async function claimGuestEntitlements(env, sub, email) {
  if (!env.DB || !sub || !email) return;
  const guest = `buyer:${String(email).toLowerCase()}`;
  const accountId = `google:${String(sub).slice(0, 200)}`;
  if (guest === accountId) return;
  try {
    await ensureSchema(env);
    const own = await env.DB
      .prepare("SELECT account_id FROM export_subscriptions WHERE account_id = ?")
      .bind(accountId)
      .first()
      .catch(() => null);
    if (own?.account_id) {
      // The account already holds a subscription: the guest row adds nothing.
      await env.DB.prepare("DELETE FROM export_subscriptions WHERE account_id = ?").bind(guest).run();
    } else {
      await env.DB
        .prepare("UPDATE export_subscriptions SET account_id = ? WHERE account_id = ?")
        .bind(accountId, guest)
        .run();
    }
    await env.DB
      .prepare("UPDATE export_pack_grants SET account_id = ? WHERE account_id = ?")
      .bind(accountId, guest)
      .run();
  } catch { /* entitlement tables not ready: keep sign-in working */ }
}

async function startSession(env, returnTo, clearOauth, sub, email) {
  const token = randomHex(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO shipsite_sessions (id, token_hash, user_sub, user_email, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(
    `sess_${randomHex(8)}`,
    await sha256Hex(token),
    `google:${sub}`.slice(0, 200),
    String(email ?? "").slice(0, 320),
    expiresAt,
    new Date().toISOString(),
  ).run();
  // A guest purchase binds its entitlement to `buyer:<payment email>`. Signing
  // in is how the buyer recovers it (owner ask): entitlements held under the
  // payment email move to this account, so the plan follows the visitor
  // across devices and browsers.
  if (email) await claimGuestEntitlements(env, sub, email);
  return redirectTo(withQuery(returnTo, "signed_in", "1"), [
    clearOauth,
    cookie(SESSION_COOKIE, token, SESSION_TTL_SECONDS),
    `${HINT_COOKIE}=1; Path=/; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`,
  ]);
}

async function handleCallback(request, env, url) {
  const canonical = canonicalAuthRedirect(env, url);
  if (canonical) return redirectTo(canonical);
  const [state = "", nonce = "", encodedReturn = ""] = cookieValue(request, OAUTH_COOKIE).split(".");
  let returnTo = "/";
  try { returnTo = safeReturnPath(fromBase64Url(encodedReturn)); } catch { returnTo = "/"; }
  const clearOauth = cookie(OAUTH_COOKIE, "", 0);
  const fail = (code) => redirectTo(withQuery(returnTo, "sign_in_error", code), [clearOauth]);
  const client = googleClient(env);
  const broker = client ? null : signInBroker(env);
  if (!env.DB || (!client && !broker)) return fail("not_configured");
  await ensureSchema(env);
  if (broker) {
    if (url.searchParams.get("shipsite_broker_error")) return fail("cancelled");
    if (!state || !nonce) return fail("state_mismatch");
    const identity = await verifyBrokerAssertion(broker.key, url.searchParams.get("shipsite_assertion") || "", url.origin, state);
    if (!identity) return fail("assertion_invalid");
    return startSession(env, returnTo, clearOauth, identity.sub, identity.email);
  }
  if (url.searchParams.get("error")) return fail("cancelled");
  const code = url.searchParams.get("code") || "";
  if (!state || !nonce || !code || url.searchParams.get("state") !== state) return fail("state_mismatch");
  let tokens;
  try {
    const exchanged = await fetch(GOOGLE_TOKEN, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        code,
        client_id: client.id,
        client_secret: client.secret,
        redirect_uri: `${url.origin}/api/auth/google/callback`,
        grant_type: "authorization_code",
      }).toString(),
      signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
    });
    if (!exchanged.ok) return fail(`token_${exchanged.status}`);
    tokens = await exchanged.json();
  } catch {
    return fail("token_unreachable");
  }
  const claims = await verifyIdToken(tokens?.id_token, client.id, nonce).catch(() => null);
  if (!claims) return fail("id_token_invalid");
  return startSession(env, returnTo, clearOauth, claims.sub, claims.email);
}

/** Answers the auth routes, or null when the path is not one of them. */
export async function handleAuth(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  if (path === "/api/auth/config" && method === "GET") return handleConfig(env);
  if (path === "/api/auth/me" && method === "GET") return handleMe(request, env);
  if (path === "/api/auth/logout" && method === "POST") return handleLogout(request, env);
  if (path === "/api/auth/google/start" && method === "GET") return handleStart(request, env, url);
  if (path === "/api/auth/google/callback" && method === "GET") return handleCallback(request, env, url);
  if (path.startsWith("/api/auth/")) return json({ error: "not_found" }, 404);
  return null;
}
