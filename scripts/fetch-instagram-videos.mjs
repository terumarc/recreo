/**
 * Re-fetch Instagram videos as progressive MP4 (not DASH moof segments).
 * Prefer video_versions / og:video / complete .mp4 URLs.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "public", "instagram");

const POSTS = [
  { id: "DTNVdc_iAb-", kind: "reel" },
  { id: "DUIaGYMCW4D", kind: "reel" },
  { id: "DUVThqaidId", kind: "reel" },
  { id: "DW8gv0giMPl", kind: "reel" },
  { id: "DVi0RJFiedK", kind: "reel" },
  { id: "DVYRHBzCQxz", kind: "reel" },
  { id: "DVJzPX3iI8h", kind: "reel" },
  { id: "DUiSK-nCRFt", kind: "reel" },
  { id: "DUiRuZ1Cdyd", kind: "reel" },
  { id: "DUVZAtmCS5P", kind: "reel" },
  { id: "DVJfm_diCjG", kind: "p" },
  { id: "DUiXmYCCDT5", kind: "p" },
];

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

function isProgressiveMp4(buf) {
  if (!buf || buf.length < 12) return false;
  // ....ftyp
  return buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70;
}

function scoreUrl(u) {
  let s = 0;
  const l = u.toLowerCase();
  if (l.includes(".mp4")) s += 5;
  if (l.includes("video_dash") || l.includes("dash") || l.includes("&bytenr=")) s -= 10;
  if (l.includes("video/t50") || l.includes("/t50.")) s += 2;
  if (l.includes("efg=") && l.includes("video")) s += 1;
  if (l.includes("stp=dst-jpg")) s -= 20;
  return s;
}

function collectUrlsFromText(text, into) {
  if (!text) return;
  const patterns = [
    /https:\\\/\\\/[^"'\\\s]+/g,
    /https:\/\/[^"'\\\s]+/g,
  ];
  for (const re of patterns) {
    for (const m of text.match(re) || []) {
      const cleaned = m
        .replace(/\\\//g, "/")
        .replace(/\\u0026/g, "&")
        .replace(/&amp;/g, "&")
        .replace(/\\+$/, "")
        .replace(/"$/, "");
      if (cleaned.includes(".mp4") || /video/.test(cleaned) && cleaned.includes("cdninstagram")) {
        into.add(cleaned);
      }
    }
  }
  for (const m of text.matchAll(/"video_url"\s*:\s*"([^"]+)"/g)) {
    into.add(m[1].replace(/\\u0026/g, "&").replace(/\\\//g, "/"));
  }
  for (const m of text.matchAll(/"url"\s*:\s*"(https:[^"]+\.mp4[^"]*)"/g)) {
    into.add(m[1].replace(/\\u0026/g, "&").replace(/\\\//g, "/"));
  }
}

async function fetchBuf(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": UA,
      Accept: "*/*",
      Referer: "https://www.instagram.com/",
      Origin: "https://www.instagram.com",
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function extractUrls(page, id, kind) {
  const urls = new Set();
  const paths = [
    `https://www.instagram.com/${kind}/${id}/`,
    `https://www.instagram.com/${kind}/${id}/embed/captioned/`,
    `https://www.instagram.com/p/${id}/`,
    `https://www.instagram.com/reel/${id}/`,
  ];

  page.on("response", async (response) => {
    try {
      const ct = (response.headers()["content-type"] || "").toLowerCase();
      const u = response.url();
      if (u.includes(".mp4")) urls.add(u.split("#")[0]);
      if (ct.includes("json") || ct.includes("javascript") || ct.includes("html") || u.includes("graphql")) {
        const text = await response.text().catch(() => "");
        collectUrlsFromText(text, urls);
      }
    } catch {
      /* */
    }
  });

  for (const p of paths) {
    try {
      await page.goto(p, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.waitForTimeout(2000);
      for (const sel of [
        'button:has-text("Allow all cookies")',
        'button:has-text("Decline optional cookies")',
        'button:has-text("Not Now")',
      ]) {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 500 }).catch(() => false)) await btn.click().catch(() => {});
      }

      const fromDom = await page.evaluate(() => {
        const out = [];
        const og = document.querySelector('meta[property="og:video"], meta[property="og:video:secure_url"]');
        if (og?.content) out.push(og.content);
        document.querySelectorAll("video").forEach((v) => {
          if (v.src) out.push(v.src);
          if (v.currentSrc) out.push(v.currentSrc);
          v.querySelectorAll("source").forEach((s) => s.src && out.push(s.src));
        });
        // embedded JSON blobs
        const html = document.documentElement.innerHTML;
        return { out, html: html.slice(0, 500000) };
      });
      fromDom.out.forEach((u) => urls.add(u));
      collectUrlsFromText(fromDom.html, urls);

      // Try clicking video to trigger higher quality request
      await page.locator("video").first().click({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(2500);
    } catch (e) {
      console.log(`    nav fail ${p}: ${e.message}`);
    }
  }

  return [...urls];
}

async function saveBest(id, candidates) {
  const dir = path.join(OUT, id);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, "01.mp4");

  const ranked = candidates
    .filter((u) => typeof u === "string" && u.startsWith("http"))
    .map((u) => ({ u, score: scoreUrl(u) }))
    .sort((a, b) => b.score - a.score);

  console.log(`  candidates: ${ranked.length}`);

  const tried = new Set();
  for (const { u, score } of ranked) {
    if (score < 0) continue;
    if (tried.has(u)) continue;
    tried.add(u);
    try {
      console.log(`    try (score ${score}): ${u.slice(0, 90)}…`);
      const buf = await fetchBuf(u);
      if (!isProgressiveMp4(buf)) {
        console.log(`      skip non-ftyp (${buf.length} bytes, head=${buf.slice(4, 8).toString("ascii")})`);
        continue;
      }
      if (buf.length < 80_000) {
        console.log(`      skip small ${buf.length}`);
        continue;
      }
      fs.writeFileSync(dest, buf);
      console.log(`  OK ${(buf.length / 1e6).toFixed(2)} MB → ${dest}`);
      return { id, ok: true, bytes: buf.length };
    } catch (e) {
      console.log(`      fail: ${e.message}`);
    }
  }
  return { id, ok: false, error: "no progressive mp4" };
}

async function main() {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const context = await browser.newContext({
    userAgent: UA,
    viewport: { width: 1280, height: 900 },
    locale: "en-US",
  });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  });
  const page = await context.newPage();

  const results = [];
  for (const post of POSTS) {
    console.log(`\n→ ${post.id}`);
    // remove bad moof files so we rewrite
    const bad = path.join(OUT, post.id, "01.mp4");
    if (fs.existsSync(bad)) {
      const b = fs.readFileSync(bad);
      if (!isProgressiveMp4(b)) fs.unlinkSync(bad);
      else {
        console.log("  already progressive, keep");
        results.push({ id: post.id, ok: true, skipped: true });
        continue;
      }
    }
    const urls = await extractUrls(page, post.id, post.kind);
    results.push(await saveBest(post.id, urls));
  }

  await browser.close();
  const ok = results.filter((r) => r.ok).length;
  console.log(`\nDone: ${ok}/${results.length} progressive mp4`);
  fs.writeFileSync(
    path.join(OUT, "videos-manifest.json"),
    JSON.stringify({ at: new Date().toISOString(), results }, null, 2)
  );
  if (ok < results.length) process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
