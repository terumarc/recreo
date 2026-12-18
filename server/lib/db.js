import {
  CONTACTS_FILE,
  DATA_DIR,
  UPLOADS_DIR,
  WORKS_FILE,
} from "../config.js";
import { USE_BLOB, ensureDir, readJson, writeJson } from "./store.js";
import { buildSeedWorks } from "../seed/catalog.js";
import { slugify } from "../../src/data/slug.js";

/**
 * @typedef {{ works: object[], updatedAt: string }} WorksDb
 * @typedef {{ submissions: object[] }} ContactsDb
 */

export async function ensureDataDir() {
  await ensureDir(DATA_DIR);
  await ensureDir(UPLOADS_DIR);
}

function readWorksFile() {
  return readJson(WORKS_FILE, () => ({
    works: [],
    updatedAt: new Date(0).toISOString(),
  }));
}

/**
 * New works added to the seed after the live catalog already exists. Each
 * entry runs once per catalog (its id is remembered in works.json): the works
 * are copied from the seed and put first on the site. Whatever /cms does
 * with them afterwards stands.
 */
const SEED_ADDITIONS = [
  {
    id: "2026-11-19-add-evra-issey-miyake",
    add: ["evra-quietly-active", "issey-miyake-black-salt"],
  },
  {
    /* Their photos: copied from the seed onto the live works, unless the
       work already has photos of its own from /cms */
    id: "2026-11-19-photos-evra-issey-miyake",
    fill: { pieces: ["evra-quietly-active", "issey-miyake-black-salt"] },
  },
  {
    /* Dec 2026: the "Mentira" music video (Samuel SLZR ft. Israel B), streamed from YouTube */
    id: "2026-12-18-add-samuel-slzr-mentira",
    add: ["samuel-slzr-mentira"],
  },
];

export async function applySeedAdditions() {
  const db = await readWorksFile();
  if (!Array.isArray(db.works)) return;
  const done = new Set(Array.isArray(db.edits) ? db.edits : []);
  const pending = SEED_ADDITIONS.filter((edit) => !done.has(edit.id));
  if (!pending.length) return;
  const seed = buildSeedWorks();
  for (const edit of pending) {
    for (const [field, ids] of Object.entries(edit.fill || {})) {
      for (const id of ids) {
        const live = findWork(db.works, id);
        const from = seed.find((w) => String(w.id) === id);
        const empty = !live?.[field] || (Array.isArray(live[field]) && !live[field].length);
        if (live && from?.[field] != null && empty) live[field] = structuredClone(from[field]);
      }
    }
    const fresh = (edit.add || [])
      .filter((id) => !findWork(db.works, id))
      .map((id) => seed.find((w) => String(w.id) === id))
      .filter(Boolean);
    const first = Math.min(0, ...db.works.map((w) => (typeof w.sort === "number" ? w.sort : 0)));
    fresh.forEach((work, i) => {
      db.works.push({ ...work, published: true, sort: first - fresh.length + i });
    });
    done.add(edit.id);
  }
  db.edits = [...done];
  await saveWorksDb(db);
}

/* On Vercel there is no start-up step: the catalog is seeded the first time
   it is read and found empty, and new seed works are added once. */
let seedOnce = null;

/** @returns {Promise<WorksDb>} */
export async function loadWorksDb() {
  if (USE_BLOB && !seedOnce) {
    seedOnce = ensureSeeded().then(applySeedAdditions).catch((err) => {
      seedOnce = null;
      throw err;
    });
  }
  if (seedOnce) await seedOnce;
  return readWorksFile();
}

/** @param {WorksDb} db */
export async function saveWorksDb(db) {
  db.updatedAt = new Date().toISOString();
  await writeJson(WORKS_FILE, db);
}

/** @returns {Promise<ContactsDb>} */
export async function loadContactsDb() {
  return readJson(CONTACTS_FILE, () => ({ submissions: [] }));
}

/** @param {ContactsDb} db */
export async function saveContactsDb(db) {
  await writeJson(CONTACTS_FILE, db);
}

/**
 * Seed works.json from static catalog when missing or empty.
 * @param {{ force?: boolean }} [opts]
 */
export async function ensureSeeded({ force = false } = {}) {
  await ensureDataDir();

  const db = await readWorksFile();
  if (!force && Array.isArray(db.works) && db.works.length > 0) {
    return { seeded: false, count: db.works.length };
  }

  const works = buildSeedWorks();
  await saveWorksDb({ works, updatedAt: new Date().toISOString() });
  console.log(`[seed] wrote ${works.length} works → ${WORKS_FILE}`);
  return { seeded: true, count: works.length };
}

/**
 * Readable, collision-free id for a work ("NAUTA" → "nauta", then "nauta-2"…).
 * @param {object[]} works
 * @param {string} name
 * @param {Set<string>} [taken] extra ids to avoid
 */
export function uniqueWorkId(works, name, taken) {
  const used = taken ?? new Set(works.map((w) => String(w.id)));
  const base = slugify(name) || "work";
  let id = base;
  let n = 2;
  while (used.has(id)) id = `${base}-${n++}`;
  return id;
}

export function findWork(works, id) {
  const needle = String(id);
  return works.find((w) => String(w.id) === needle);
}

export function publicWorks(works, { channel, includeDrafts = false } = {}) {
  let list = works.filter((w) => includeDrafts || w.published !== false);
  if (channel && channel !== "all") {
    list = list.filter(
      (w) => w.channel === channel || w.source === channel
    );
  }
  return list.slice().sort((a, b) => {
    const sa = typeof a.sort === "number" ? a.sort : 0;
    const sb = typeof b.sort === "number" ? b.sort : 0;
    return sa - sb;
  });
}
