import { chromium, webkit } from "playwright";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const url = process.env.SHIPSITE_URL;
const browserName = process.env.SHIPSITE_BROWSER || "chromium";
if (!url) { console.error("SHIPSITE_URL missing"); process.exit(1); }

const controls = [];
const downloads = [];
const overflow = [];
const consoleErrors = [];
const failedRequests = [];
let realInput = [];

function note(name, ok, detail) { controls.push({ name, ok, detail }); }

function wavDuration(buf, sampleRateHint) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.toString("ascii", 0, 4) !== "RIFF") return null;
  const sr = view.getUint32(24, true);
  const dataBytes = view.getUint32(40, true);
  const channels = view.getUint16(22, true);
  const bits = view.getUint16(34, true);
  return dataBytes / (sr * channels * (bits / 8));
}

async function drive(browserType, phone) {
  const browser = await browserType.launch();
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  if (phone) await context.addInitScript(() => { try { delete Navigator.prototype.gpu; } catch {} });
  const page = await context.newPage();
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" && !t.includes("Report Only") && !t.includes("report-only")) consoleErrors.push(t.slice(0, 180));
  });
  page.on("requestfailed", (r) => {
    const u = r.url();
    const why = r.failure()?.errorText || "";
    if (why.includes("ERR_ABORTED") || why.includes("cancelled")) return;
    if (u.startsWith(url)) failedRequests.push(u.slice(0, 160) + " " + why);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith(url)) failedRequests.push(r.status() + " " + r.url().slice(0, 160));
  });

  await page.goto(url + "/", { waitUntil: "domcontentloaded" });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  const vw = page.viewportSize().width;
  if (sw > vw + 1) overflow.push({ page: "/", width: vw, scrollWidth: sw });

  const fileInput = page.locator('input[type="file"]');
  const manifestPath = process.env.SHIPSITE_FIXTURES;
  let song = null;
  if (browserName === "chromium" && !phone && manifestPath && existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const id = Object.keys(manifest.fixtures || {}).find((k) => /come-up|song/i.test(k)) || Object.keys(manifest.fixtures || {})[0];
    if (id) song = path.join(process.cwd(), manifest.dir, manifest.fixtures[id].file);
  }
  if (!song) {
    song = path.join(process.cwd(), ".cache/fixtures/sample.wav");
    if (!existsSync(song)) {
      const { execSync } = await import("node:child_process");
      execSync("mkdir -p .cache/fixtures && node -e \"const fs=require('fs');const n=44100*2;const b=Buffer.alloc(44+n*4);b.write('RIFF',0);b.writeUInt32LE(36+n*4,4);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(44100,24);b.writeUInt32LE(176400,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*4,40);for(let i=0;i<n;i++){const v=Math.sin(2*Math.PI*440*i/44100)*0.4;const s=Math.max(-32768,Math.min(32767,v*32767))|0;b.writeInt16LE(s,44+i*4);b.writeInt16LE(s,46+i*4);}fs.writeFileSync('.cache/fixtures/sample.wav',b)\"");
    }
  }

  const started = Date.now();
  await fileInput.setInputFiles(song);
  const semitone = page.locator('[data-tool-input="semitones"], input[type="range"]').first();
  if (await semitone.count()) await semitone.fill("3").catch(() => {});
  const start = page.locator('[data-tool-action="start"]').first();
  await start.click();
  let state = "idle";
  const deadline = Date.now() + (phone ? 180000 : 8 * 60 * 1000);
  while (Date.now() < deadline) {
    state = await page.locator("[data-tool-state]").getAttribute("data-tool-state").catch(() => state);
    if (state === "success" || state === "result" || state === "error") break;
    await page.waitForTimeout(1000);
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  if (!phone && browserName === "chromium") {
    realInput = [{ tool: "pitch-shift", fixtures: [path.basename(song)], ok: state === "success" || state === "result", finished: state === "success" || state === "result" || state === "error", seconds, detail: "state " + state }];
  }
  note(phone ? "phone-run" : "run", state === "success" || state === "result", "state " + state + " in " + seconds + "s");

  const play = page.locator("button").filter({ hasText: /Play|Pause/ }).first();
  if (await play.count()) {
    await play.click();
    await page.waitForTimeout(400);
    const playing = await page.evaluate(() => {
      const a = document.querySelector("audio");
      return a ? { paused: a.paused, t: a.currentTime } : null;
    });
    await play.click();
    await page.waitForTimeout(200);
    const paused = await page.evaluate(() => document.querySelector("audio")?.paused);
    note("play", playing && playing.paused === false && paused === true, "paused then " + JSON.stringify(playing));
  }

  const dl = page.locator("button").filter({ hasText: /^Download WAV$/ }).first();
  if (await dl.count()) {
    const [download] = await Promise.all([page.waitForEvent("download"), dl.click()]);
    const p = await download.path();
    const buf = readFileSync(p);
    const type = buf.toString("ascii", 0, 4);
    downloads.push({ name: "wav", ok: type === "RIFF" && buf.length > 44, type: type, bytes: buf.length });
  }

  const bottoms = await page.evaluate(() => {
    const h = window.innerHeight;
    return [...document.querySelectorAll("input, button, [data-tool-output], a")].slice(0, 8).map((el) => ({ t: (el.innerText || el.getAttribute("aria-label") || "").slice(0, 24), bottom: el.getBoundingClientRect().bottom, ok: el.getBoundingClientRect().bottom <= h + 40 }));
  });
  if (!phone) note("first-screen", bottoms.filter((b) => /Change|Choose|song/i.test(b.t)).every((b) => b.ok), JSON.stringify(bottoms.slice(0, 4)));

  for (const route of ["/pricing/", "/contact/", "/privacy/", "/terms/", "/cookies/", "/refund/"]) {
    await page.goto(url + route, { waitUntil: "domcontentloaded" }).catch(() => page.goto(url + route, { waitUntil: "commit" }));
    const sw2 = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw2 > page.viewportSize().width + 1) overflow.push({ page: route, width: page.viewportSize().width, scrollWidth: sw2 });
  }
  if (!phone) {
    await page.goto(url + "/contact/", { waitUntil: "domcontentloaded" });
    await page.fill('input[name="email"]', "qa@example.com");
    await page.fill('textarea[name="message"]', "Pitch question from the live check.");
    await page.locator('form[data-shipsite-contact] button[type="submit"]').click();
    await page.waitForFunction(() => {
      const t = document.querySelector("[data-shipsite-status]")?.textContent || "";
      return t.length > 0 && !/Sending/.test(t);
    }, { timeout: 20000 }).catch(() => {});
    const status = await page.locator("[data-shipsite-status]").innerText().catch(() => "");
    note("contact", /stored|not stored|reply/i.test(status), status.slice(0, 80));
  }
  await browser.close();
}

const type = browserName === "webkit" ? webkit : chromium;
await drive(type, false);
if (browserName === "chromium") await drive(type, true);

const ok = controls.every((c) => c.ok) && downloads.every((d) => d.ok) && overflow.length === 0 && consoleErrors.length === 0 && failedRequests.length === 0 && realInput.every((r) => r.ok);
console.log("VERIFY_LIVE " + JSON.stringify({ controls, downloads, overflow, consoleErrors, failedRequests, realInput }));
process.exit(ok ? 0 : 1);
