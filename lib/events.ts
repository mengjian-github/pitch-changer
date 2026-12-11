"use client";

import siteConfig from "@/lib/site-config.json";

type EventProps = Record<string, string | number | boolean>;

type ShipsiteWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  plausible?: (name: string, opts?: { props: EventProps }) => void;
  clarity?: (...args: unknown[]) => void;
  __shipsiteEvents?: unknown[];
  __shipsiteFunnel?: unknown;
};

const PRODUCTION = process.env.NEXT_PUBLIC_BUILD_ENV === "production";
const SESSION_MODE = siteConfig.runtimePrivacy?.analytics === "session";

const queue: { name: string; props: EventProps }[] = [];
let flushTimer: number | undefined;
const pageViews = new Map<string, number>();

function sessionId(): string | null {
  if (!SESSION_MODE) return null;
  try {
    const existing = window.sessionStorage.getItem("shipsite_sid");
    if (existing && /^[0-9a-f]{16}$/.test(existing)) return existing;
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    window.sessionStorage.setItem("shipsite_sid", id);
    return id;
  } catch {
    return null;
  }
}

function mirror(name: string, props: EventProps) {
  if (!PRODUCTION || typeof window === "undefined") return;
  const w = window as ShipsiteWindow;
  if (typeof w.gtag === "function") {
    w.gtag("event", name, props);
  } else if (Array.isArray(w.dataLayer)) {
    w.dataLayer.push({ event: name, ...props });
  }
  if (typeof w.plausible === "function") w.plausible(name, { props });
  if (typeof w.clarity === "function") w.clarity("event", name);
}

function flush() {
  flushTimer = undefined;
  if (!queue.length || typeof navigator === "undefined") return;
  const batch = queue.splice(0, queue.length);
  const sid = sessionId();
  const body = JSON.stringify({
    events: batch.map((item) => ({
      name: item.name,
      path: window.location.pathname,
      props: item.props,
      ...(sid ? { sid } : {}),
    })),
  });
  const url = "/api/_site/events";
  // A failed store (rate_limited, 5xx, offline) is retried after a pause with the same events, never dropped
  // silently: a lost visit/export/checkout is invisible on both sides.
  const send = (retriesLeft: number) => {
    if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: "application/json" }))) return;
    void fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true })
      .then((response) => {
        if (!response.ok && retriesLeft > 0 && !flushTimer) {
          queue.unshift(...batch);
          flushTimer = window.setTimeout(flush, Math.min(30_000, 5_000 * (4 - retriesLeft)));
        }
      })
      .catch(() => {
        if (retriesLeft > 0 && !flushTimer) {
          queue.unshift(...batch);
          flushTimer = window.setTimeout(flush, Math.min(30_000, 5_000 * (4 - retriesLeft)));
        }
      });
  };
  send(3);
}

/** Report one event at the moment it happens. Never call this from a page load. */
export function recordEvent(name: string, props: EventProps = {}) {
  if (typeof window === "undefined") return;
  const w = window as ShipsiteWindow;
  const entry = { name, path: window.location.pathname, props, at: new Date().toISOString() };
  w.__shipsiteEvents = w.__shipsiteEvents || [];
  w.__shipsiteEvents.push(entry);
  mirror(name, props);
  queue.push({ name, props });
  if (name === "export") {
    if (flushTimer !== undefined) window.clearTimeout(flushTimer);
    flush();
    return;
  }
  if (flushTimer === undefined) flushTimer = window.setTimeout(flush, 0);
}

export function recordPageView() {
  if (typeof window === "undefined") return;
  const path = window.location.pathname;
  const now = Date.now();
  if (pageViews.has(path) && now - (pageViews.get(path) ?? 0) < 30_000) return;
  pageViews.set(path, now);
  let referrer = "";
  if (document.referrer) {
    try { referrer = new URL(document.referrer).host; } catch { referrer = ""; }
  }
  const source = new URLSearchParams(window.location.search).get("utm_source") ?? "";
  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const entrance = (!document.referrer || referrer !== window.location.host) && nav?.type !== "reload";
  recordEvent("page_view", {
    entrance,
    referrer,
    ...(source ? { utm_source: source } : {}),
  });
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

void siteConfig;
