"use client";

import { track } from "@/lib/shipsite-events";

type EventProps = Record<string, string | number | boolean>;

type ShipsiteWindow = Window & {
  __shipsiteFunnel?: unknown;
};

/**
 * First-party measurement goes through the platform's SiteEvents kit: it owns
 * consent gating (GPC/DNT), the probe tag, vendor mirroring and the one POST
 * to /api/_site/events. This helper keeps the site's own event vocabulary
 * (tool jobs, the selling funnel) but adds no queue, page_view, beacon or
 * fetch of its own — the legacy countPageView/page_view path is retired.
 */
export function recordEvent(name: string, props: EventProps = {}) {
  if (typeof window === "undefined") return;
  track(name, props);
}

type JobState = {
  attempt: string;
  tool: string;
  started: number;
  outcome: "ok" | "error" | "stopped";
  reason?: string;
  fmt: string;
  dur_s: number;
  reported: boolean;
};

let job: JobState | null = null;
let leaveBound = false;

function bindLeave() {
  if (leaveBound || typeof window === "undefined") return;
  leaveBound = true;
  window.addEventListener("pagehide", () => {
    if (job && !job.reported) reportJob("leave");
  });
}

export function beginAttempt(tool: string, meta: { fmt?: string; dur_s?: number } = {}): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const attempt = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  job = {
    attempt,
    tool,
    started: Date.now(),
    outcome: "stopped",
    fmt: meta.fmt ?? "",
    dur_s: meta.dur_s ?? 0,
    reported: false,
  };
  bindLeave();
  recordEvent("task_start", { tool, attempt_id: attempt });
  return attempt;
}

export function currentAttempt(): string | null {
  return job?.attempt ?? null;
}

export function noteJob(patch: { outcome?: JobState["outcome"]; reason?: string; fmt?: string; dur_s?: number }) {
  if (!job) return;
  if (patch.outcome) job.outcome = patch.outcome;
  if (patch.reason) job.reason = patch.reason;
  if (patch.fmt) job.fmt = patch.fmt;
  if (typeof patch.dur_s === "number") job.dur_s = patch.dur_s;
}

function reportJob(next: "play" | "download" | "adjust" | "retry" | "another" | "leave") {
  if (!job || job.reported) return;
  job.reported = true;
  const props: EventProps = {
    tool: job.tool,
    attempt_id: job.attempt,
    next,
    outcome: job.outcome,
    ms: Date.now() - job.started,
    lane: "device",
  };
  if (job.reason) props.reason = job.reason;
  if (job.fmt) props.fmt = job.fmt;
  if (job.dur_s) props.dur_s = Math.round(job.dur_s);
  recordEvent("tool_job", props);
}

export function jobNext(next: "play" | "download" | "adjust" | "retry" | "another" | "leave") {
  reportJob(next);
}

/**
 * The one selling-funnel delegate, copied exactly from owner-accounts.md
 * (selling-funnel.v1). Called once, beside the event helper.
 */
export function installShipsiteFunnel(track: (name: string, props: EventProps) => void) {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  const w = window as ShipsiteWindow;
  if (w.__shipsiteFunnel) return w.__shipsiteFunnel;
  var MOMENTS = ["wait", "limit", "result", "export", "return", "page"];
  var TAG = /^[a-z0-9][a-z0-9_.-]{0,39}$/i;
  var VARIANT = /^(?:[a-z0-9][a-z0-9_.-]{0,39}|[a-z][a-z0-9_]{2,15}:[a-z][a-z0-9_]{0,7}(?:,[a-z][a-z0-9_]{2,15}:[a-z][a-z0-9_]{0,7})*)$/;
  var ref = Array.from(crypto.getRandomValues(new Uint8Array(8)), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  var state = { version: "selling-funnel.v1", ref: ref, events: [] as unknown[] };
  w.__shipsiteFunnel = state;
  function own(el: Element) {
    var out: Record<string, string> = {};
    var moment = el.getAttribute("data-shipsite-moment");
    if (moment && MOMENTS.indexOf(moment) >= 0) out.moment = moment;
    var offer = el.getAttribute("data-shipsite-offer");
    if (offer && TAG.test(offer)) out.offer_id = offer;
    var variant = el.getAttribute("data-shipsite-variant");
    if (variant && variant.length <= 80 && VARIANT.test(variant)) out.variant = variant;
    return out;
  }
  function tagsOf(el: Element) {
    var out = own(el);
    var wall = el.closest("[data-shipsite-paywall]");
    if (wall && wall !== el) { var wallTags = own(wall); for (var key in wallTags) if (!(key in out)) out[key] = wallTags[key]; }
    return out;
  }
  function report(name: string, props: Record<string, string>) {
    var body = Object.assign({}, props, { ref: ref });
    state.events.push({ name: name, props: body, at: new Date().toISOString() });
    try { track(name, body); } catch (e) { /* a track failure never breaks the page */ }
  }
  function decorate(a: Element) {
    if (!a || !a.getAttribute || !a.getAttribute("href")) return;
    try {
      var url = new URL(a.getAttribute("href") || "", location.href);
      if (url.origin !== location.origin) return;
      var t = tagsOf(a);
      url.searchParams.set("sfr", ref);
      if (t.offer_id) url.searchParams.set("offer", t.offer_id);
      if (t.variant) url.searchParams.set("variant", t.variant);
      if (t.moment) url.searchParams.set("moment", t.moment);
      var next = url.pathname + url.search + url.hash;
      if (a.getAttribute("href") !== next) a.setAttribute("href", next);
    } catch (e) { /* a bad href is left alone */ }
  }
  function shown(el: Element) {
    if (el.closest("[hidden]") || el.closest("[aria-hidden=true]")) return false;
    var r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    var s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity || 1) > 0;
  }
  var showing = new WeakSet<Element>();
  function scan() {
    document.querySelectorAll("[data-shipsite-paywall]").forEach(function (el) {
      var now = shown(el);
      if (now && !showing.has(el)) { showing.add(el); report("paywall_shown", tagsOf(el)); }
      else if (!now && showing.has(el)) showing.delete(el);
    });
    document.querySelectorAll("a[data-shipsite-cta]").forEach(decorate);
  }
  document.addEventListener("click", function (event) {
    var target = event.target as Element | null;
    var el = target && target.closest ? target.closest("[data-shipsite-cta]") : null;
    if (!el) return;
    var a = el.closest("a[href]");
    if (a) decorate(a);
    report("cta_click", tagsOf(el));
  }, true);
  var pending = false;
  function later() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; scan(); });
  }
  new MutationObserver(later).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "class", "style", "open", "data-state", "aria-hidden"] });
  document.addEventListener("transitionend", later, true);
  document.addEventListener("animationend", later, true);
  window.addEventListener("load", later);
  scan();
  return state;
}
