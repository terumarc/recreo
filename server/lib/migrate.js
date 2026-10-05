import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PUBLIC_DIR } from "../config.js";
import { loadWorksDb, saveWorksDb, uniqueWorkId } from "./db.js";
import { ensureDir } from "./store.js";
import { slugify } from "../../src/data/slug.js";
import { VIMEO_SEED, vimeoRef } from "../../src/data/vimeo.js";

/**
 * One-time, idempotent clean-up so the catalog only references Recreo's own files:
 *
 *  1. Works that used to point at a third-party video host become "local" works
 *     with a readable id and no external player link.
 *  2. Covers still hot-linked from another site are copied into our own storage
 *     (public/works/<id>/poster.<ext> locally; the uploads volume on a host) and
 *     the work is re-pointed at that copy.
 *
 *  3. The film works get their Vimeo video back (the `vimeo` field), so their
 *     films stream from Vimeo. Done once per catalog — after that the field is
 *     whatever /cms says, including empty.
 *
 * Safe to run on every boot: once nothing remote is left it does nothing.
 * A cover that cannot be downloaded (offline, 404…) is left as-is and retried next boot.
 */

const LEGACY_SOURCE = "vimeo";
const LEGACY_LINK_RE = /(^|\/\/|\.)vimeo\.com\//i;
const REMOTE_RE = /^https?:\/\//i;

const EXT_BY_TYPE = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "image/gif": ".gif",
};

function coverFolder(work) {
  return slugify(work.id) || "work";
}

/**
 * @param {object} work
 * @param {{ fetchImpl: typeof fetch, timeoutMs: number, coverDir: string, coverUrl: string }} opts
 */
async function localizeCover(work, { fetchImpl, timeoutMs, coverDir, coverUrl }) {
  const res = await fetchImpl(work.img, {
    headers: { Accept: "image/jpeg,image/png;q=0.9,image/*;q=0.8" },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ext = EXT_BY_TYPE[type];
  if (!ext) throw new Error(`not an image (${type || "unknown type"})`);

  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("empty file");

  const folder = coverFolder(work);
  const dir = join(coverDir, folder);
  await ensureDir(dir);
  await writeFile(join(dir, `poster${ext}`), buf);
  return `${coverUrl}/${folder}/poster${ext}`;
}

/**
 * `coverDir` is the folder the copies go to and `coverUrl` the address it is
 * served at: public/works → /works by default; on a host, a folder inside the
 * uploads volume → /uploads/covers.
 *
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, publicDir?: string, coverDir?: string, coverUrl?: string, copyCovers?: boolean, log?: (msg: string) => void }} [opts]
 */
export async function migrateWorks({
  fetchImpl = fetch,
  timeoutMs = 15_000,
  publicDir = PUBLIC_DIR,
  coverDir = join(publicDir, "works"),
  coverUrl = "/works",
  copyCovers = true,
  log = console.log,
} = {}) {
  const db = await loadWorksDb();
  if (!Array.isArray(db.works)) return { changed: false };

  let changed = false;
  const report = { converted: 0, covers: 0, coverErrors: 0, vimeo: 0 };

  /* 1 — legacy hosted works → own content */
  const taken = new Set(
    db.works.filter((w) => w.source !== LEGACY_SOURCE).map((w) => String(w.id))
  );
  for (const work of db.works) {
    if (work.source !== LEGACY_SOURCE) continue;
    const id = uniqueWorkId(db.works, work.name || String(work.id), taken);
    taken.add(id);
    /* The old id was the Vimeo video's number: that is where its film still is */
    if (!work.vimeo && vimeoRef(work.id)) work.vimeo = vimeoRef(work.id);
    work.id = id;
    work.source = "local";
    work.channel = work.channel || "film";
    if (work.url && LEGACY_LINK_RE.test(work.url)) delete work.url;
    report.converted += 1;
    changed = true;
  }

  /* 2 — hot-linked covers → local copies */
  const remote = copyCovers
    ? db.works.filter((w) => REMOTE_RE.test(w.img || ""))
    : [];
  await Promise.all(
    remote.map(async (work) => {
      try {
        work.img = await localizeCover(work, { fetchImpl, timeoutMs, coverDir, coverUrl });
        report.covers += 1;
        changed = true;
      } catch (err) {
        report.coverErrors += 1;
        log(
          `[migrate] cover for "${work.name}" not copied yet (${err?.message || err}) — will retry on next start`
        );
      }
    })
  );

  /* 3 — film works stream from Vimeo (once per catalog) */
  if (!db.vimeoSeeded) {
    for (const work of db.works) {
      const ref = VIMEO_SEED[String(work.id)];
      if (!ref || work.vimeo || work.video) continue;
      work.vimeo = ref;
      report.vimeo += 1;
    }
    db.vimeoSeeded = true;
    changed = true;
  }

  if (changed) {
    await saveWorksDb(db);
    log(
      `[migrate] own-content catalog: ${report.converted} works converted, ${report.covers} covers copied to ${coverUrl}/` +
        (report.coverErrors ? `, ${report.coverErrors} pending` : "") +
        (report.vimeo ? `, ${report.vimeo} films connected to Vimeo` : "")
    );
  }

  return { changed, ...report };
}
