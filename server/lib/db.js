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

/* On Vercel there is no start-up step: the catalog is seeded the first time
   it is read and found empty. */
let seedOnce = null;

/** @returns {Promise<WorksDb>} */
export async function loadWorksDb() {
  if (USE_BLOB && !seedOnce) {
    seedOnce = ensureSeeded().catch((err) => {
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
