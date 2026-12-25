// Server-only trial_task settlement for production measurement of export jobs.
//
// One row per logical job (an export claim, whose claim_id is the stable job id
// the server itself issued and made idempotent) is written into shipsite_events
// with id = "evs_" + first 16 lowercase hex of SHA-256 of the UTF-8 JSON array
// ["trial_task", projectId, stableJobId], INSERT OR IGNORE (a replayed claim
// settles once). Browsers can never write this name: it is in
// SERVER_ONLY_EVENTS, so /api/_site/events refuses it with 400.
//
// Field rules (unknowns stay null, never inferred):
// - access: "free" | "paid" from the entitlement actually reserved by this
//   claim, packs included; a denied claim reserves nothing, so null.
// - outcome: "ok" only for a usable delivery (the claim was granted), else
//   "error" for a refused job. Nothing else is server evidence.
// - cost_micros: actual total USD millionths incl. retries. This site's jobs
//   carry no measured cost, so it stays null (0 would be an inference).
// - allowance: the free plan's export limit per 30 days (its monthly quota).
// - hit: 1 on the one job where the account reaches that free limit, else 0.
// - covered_from: ISO date only from when measurement under this policy has
//   been continuous and complete. It starts with this change, so until
//   continuity can be attested it stays null.
// No owner ids, emails or other personal data are stored.

import { projectId } from "./stripe.mjs";

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function trialTaskEventId(project, jobId) {
  const digest = await sha256Hex(JSON.stringify(["trial_task", project, jobId]));
  return `evs_${digest.slice(0, 16)}`;
}

/**
 * Settles one logical export job. Called from the server's claim decision only.
 * `used` is the account's monthly usage before this claim; `freeExports` the
 * free plan's per-30-day export limit.
 */
export async function settleTrialTask(env, { jobId, allowed, source, tier, used, freeExports }) {
  if (!env.DB || !jobId) return null;
  const project = projectId(env);
  if (!project) return null;
  const access = allowed ? (source === "pack" || tier !== "free" ? "paid" : "free") : null;
  const hit = allowed && source === "monthly" && tier === "free" && Number(used) + 1 === Number(freeExports) ? 1 : 0;
  const props = {
    project,
    job_id: jobId,
    access,
    outcome: allowed ? "ok" : "error",
    cost_micros: null,
    allowance: Number(freeExports) || null,
    hit,
    covered_from: null,
  };
  const id = await trialTaskEventId(project, jobId);
  try {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, 'trial_task', NULL, ?, ?, NULL)",
    ).bind(id, JSON.stringify(props), new Date().toISOString()).run();
    return id;
  } catch (error) {
    // Measurement must never break the visitor's export.
    console.warn("trial_task_settle_failed", error?.message || error);
    return null;
  }
}
