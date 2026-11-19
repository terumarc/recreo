import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PUBLIC_DIR } from "../config.js";
import { loadWorksDb, saveWorksDb, uniqueWorkId } from "./db.js";
import { ensureDir } from "./store.js";
import { slugify } from "../../src/data/slug.js";
import { VIMEO_SEED, vimeoRef } from "../../src/data/vimeo.js";
import { splitEmbed } from "../../src/data/youtube.js";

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
 *  4. One-off edits asked for outside /cms (CATALOG_EDITS below), each once.
 *
 * Safe to run on every boot: once nothing remote is left it does nothing.
 * A cover that cannot be downloaded (offline, 404…) is left as-is and retried next boot.
 */

/**
 * Changes to the live catalog asked for outside /cms. Each one is applied once
 * per catalog (its `id` is then remembered in works.json), so whatever /cms
 * does afterwards — publishing a work again, for instance — is not undone.
 *
 *   unpublish: work ids to take off the site. They stay in /cms as drafts.
 *   publish:   work ids to put back on the site.
 *   embed:     { workId: "a Vimeo or YouTube link" } — where a work streams from.
 *   translate: { "Spanish word": "English word" } — the site is in English: each
 *              part of a work's category line ("Dirección · Campaña") and each
 *              role in its credits ("Dirección: Name") that matches exactly is
 *              swapped. Anything else is left as written.
 */
const CATALOG_EDITS = [
  {
    id: "2026-10-05-unpublish-nauta-kings-league-lottusse",
    unpublish: ["nauta", "kings-league-cupra", "lottusse-navidad"],
  },
  {
    /* Instagram: what stays is TOUS (ig:DW8gv0giMPl, ig:DVYRHBzCQxz, ig:DVJzPX3iI8h),
       Adidas (ig:DVi0RJFiedK) and Project Lobster (ig:DVJfm_diCjG) */
    id: "2026-10-05-instagram-selection",
    unpublish: [
      "ig:DTNVdc_iAb-",
      "ig:DUIaGYMCW4D",
      "ig:DUVThqaidId",
      "ig:DUiXmYCCDT5",
      "ig:DUiSK-nCRFt",
      "ig:DUiRuZ1Cdyd",
      "ig:DUVZAtmCS5P",
    ],
  },
  {
    /* Alfie's on the beach (the carousel with the rope and the boat) stays too */
    id: "2026-10-05-instagram-alfies-beach-back",
    publish: ["ig:DUiXmYCCDT5"],
  },
  {
    /* Nov 2026: off the site go Rendermaster 4K, Discover Must and every
       Instagram work (they stay in /cms as drafts). */
    id: "2026-11-19-retire-rendermaster-discover-instagram",
    unpublish: [
      "rendermaster-4k",
      "discover-must",
      "ig:DW8gv0giMPl",
      "ig:DVi0RJFiedK",
      "ig:DVYRHBzCQxz",
      "ig:DVJzPX3iI8h",
      "ig:DVJfm_diCjG",
      "ig:DUiXmYCCDT5",
    ],
  },
  {
    /* Nov 2026: the whole site in English */
    id: "2026-11-19-catalog-in-english",
    translate: {
      "Dirección": "Direction",
      "Dirección de arte": "Art direction",
      "Dirección de fotografía": "DOP",
      "Campaña": "Campaign",
      "Comercial": "Commercial",
      "Cortometraje": "Short film",
      "Videoclip": "Music video",
      "Producción": "Production",
      "Productora": "Production company",
      "Postproducción": "Post-production",
      "Fotografía": "Photography",
      "Montaje": "Editing",
      "Edición": "Editing",
      "Guion": "Script",
      "Música": "Music",
      "Sonido": "Sound",
      "Etalonaje": "Color grading",
      "Color": "Color grading",
      "Cliente": "Client",
      "Agencia": "Agency",
      "Estilismo": "Styling",
      "Maquillaje": "Make-up",
      "Casting": "Casting",
    },
  },
];

/** Swap the parts of a category line / the roles of a credits block that match exactly. */
function translateWork(work, words) {
  const pick = (text) => words[text] ?? words[Object.keys(words).find((k) => k.toLowerCase() === text.toLowerCase())] ?? text;
  let changed = false;
  if (typeof work.meta === "string" && work.meta) {
    const meta = work.meta
      .split(" · ")
      .map((part) => pick(part.trim()))
      .join(" · ");
    if (meta !== work.meta) {
      work.meta = meta;
      changed = true;
    }
  }
  if (typeof work.credits === "string" && work.credits) {
    const credits = work.credits
      .split(/\r?\n/)
      .map((line) => {
        const cut = line.indexOf(":");
        if (cut <= 0) return line;
        const role = line.slice(0, cut).trim();
        const next = pick(role);
        return next === role ? line : `${next}${line.slice(cut)}`;
      })
      .join("\n");
    if (credits !== work.credits) {
      work.credits = credits;
      changed = true;
    }
  }
  return changed;
}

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
  const report = { converted: 0, covers: 0, coverErrors: 0, vimeo: 0, unpublished: 0, published: 0, embeds: 0, translated: 0 };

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

  /* 4 — one-off catalog edits */
  const applied = new Set(Array.isArray(db.edits) ? db.edits : []);
  for (const edit of CATALOG_EDITS) {
    if (applied.has(edit.id)) continue;
    for (const id of edit.unpublish || []) {
      const work = db.works.find((w) => String(w.id) === id);
      if (!work || work.published === false) continue;
      work.published = false;
      report.unpublished += 1;
    }
    for (const id of edit.publish || []) {
      const work = db.works.find((w) => String(w.id) === id);
      if (!work || work.published !== false) continue;
      work.published = true;
      report.published += 1;
    }
    for (const [id, link] of Object.entries(edit.embed || {})) {
      const work = db.works.find((w) => String(w.id) === id);
      const { vimeo, youtube } = splitEmbed(link);
      if (!work || (!vimeo && !youtube)) continue;
      if (vimeo) work.vimeo = vimeo;
      else delete work.vimeo;
      if (youtube) work.youtube = youtube;
      else delete work.youtube;
      report.embeds += 1;
    }
    if (edit.translate) {
      for (const work of db.works) {
        if (translateWork(work, edit.translate)) report.translated += 1;
      }
    }
    applied.add(edit.id);
    db.edits = [...applied];
    changed = true;
  }

  if (changed) {
    await saveWorksDb(db);
    log(
      `[migrate] own-content catalog: ${report.converted} works converted, ${report.covers} covers copied to ${coverUrl}/` +
        (report.coverErrors ? `, ${report.coverErrors} pending` : "") +
        (report.vimeo ? `, ${report.vimeo} films connected to Vimeo` : "") +
        (report.unpublished ? `, ${report.unpublished} works taken off the site (kept as drafts)` : "") +
        (report.published ? `, ${report.published} works put back on the site` : "") +
        (report.embeds ? `, ${report.embeds} works pointed at a new stream` : "") +
        (report.translated ? `, ${report.translated} works' categories and credits put in English` : "")
    );
  }

  return { changed, ...report };
}
