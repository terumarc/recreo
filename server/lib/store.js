import { mkdir, readFile, readdir, rm, writeFile, rename } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { del, get, list, put } from "@vercel/blob";

/**
 * Tiny JSON store.
 *
 *  - Locally (and on a host with a disk): atomic files — portable on Windows.
 *  - On Vercel (BLOB_READ_WRITE_TOKEN is set): the same JSON documents kept in
 *    Vercel Blob, read straight from storage (never a cached copy), so what
 *    the CMS saves is what the next request sees.
 */

export const USE_BLOB = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

/** Where a data file lives in Blob. Private documents (contact messages) get an
 *  address nobody can guess: derived from the store's secret token. */
function blobPath(file) {
  const name = basename(file);
  if (name === "works.json") return "data/works.json";
  const secret = createHash("sha256")
    .update(`${process.env.BLOB_READ_WRITE_TOKEN}:${name}`)
    .digest("hex")
    .slice(0, 32);
  return `data/${name.replace(/\.json$/, "")}-${secret}.json`;
}

export async function ensureDir(path) {
  if (USE_BLOB) return;
  await mkdir(path, { recursive: true });
}

/* Blob storage can take a few seconds to show a fresh write everywhere. This
   instance remembers what it last wrote to each document (stamped with
   _savedAt) and never answers with an older copy than that, so two saves in
   a row from the CMS cannot undo each other. */
const lastWrites = new Map();

function newest(path, fetched) {
  const mine = lastWrites.get(path);
  if (!mine) return fetched;
  const theirs = Number(fetched?._savedAt) || 0;
  return theirs >= mine._savedAt ? fetched : structuredClone(mine);
}

function fallbackValue(fallback) {
  return typeof fallback === "function" ? fallback() : fallback;
}

export async function readJson(file, fallback) {
  if (USE_BLOB) {
    const path = blobPath(file);
    const res = await get(path, { access: "public", useCache: false }).catch((err) => {
      if (err?.name === "BlobNotFoundError") return null;
      throw err;
    });
    let data = null;
    if (res && res.statusCode === 200 && res.stream) {
      try {
        data = JSON.parse(await new Response(res.stream).text());
      } catch {
        data = null;
      }
    }
    if (data == null && !lastWrites.has(path)) return fallbackValue(fallback);
    return newest(path, data);
  }
  try {
    const raw = await readFile(file, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    if (err && (err.code === "ENOENT" || err.name === "SyntaxError")) {
      return fallbackValue(fallback);
    }
    throw err;
  }
}

export async function writeJson(file, data) {
  if (USE_BLOB) {
    const path = blobPath(file);
    const stamped = { ...data, _savedAt: Date.now() };
    const body = `${JSON.stringify(stamped, null, 2)}\n`;
    await put(path, body, {
      access: "public",
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });
    lastWrites.set(path, structuredClone(stamped));
    return;
  }
  const body = `${JSON.stringify(data, null, 2)}\n`;
  await ensureDir(dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, body, "utf8");
  await rename(tmp, file);
}

/* ---------- Collections: one small document per record ----------
   For lists that strangers add to (the /network sign-ups), each record is its
   own document, so two people sending at the same moment can never overwrite
   each other — which one shared JSON file could. On Blob the folder's name is
   derived from the store's secret token, like the private documents above. */

const RECORD_ID = /^[A-Za-z0-9-]{8,64}$/;

function collectionPrefix(dir) {
  const name = basename(dir);
  const secret = createHash("sha256")
    .update(`${process.env.BLOB_READ_WRITE_TOKEN}:${name}/`)
    .digest("hex")
    .slice(0, 32);
  return `data/${name}-${secret}/`;
}

function checkId(id) {
  if (!RECORD_ID.test(String(id))) throw new Error(`Invalid record id: ${id}`);
  return String(id);
}

/** Save one record of a collection (dir is where it lives locally, e.g. DATA_DIR/network). */
export async function writeRecord(dir, id, data) {
  const key = checkId(id);
  const body = `${JSON.stringify(data, null, 2)}\n`;
  if (USE_BLOB) {
    await put(`${collectionPrefix(dir)}${key}.json`, body, {
      access: "public",
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });
    return;
  }
  await ensureDir(dir);
  const file = join(dir, `${key}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, body, "utf8");
  await rename(tmp, file);
}

/** Every record of a collection, in no particular order. */
export async function readRecords(dir) {
  if (USE_BLOB) {
    const prefix = collectionPrefix(dir);
    const paths = [];
    let cursor;
    do {
      const page = await list({ prefix, cursor, limit: 1000 });
      paths.push(...page.blobs.map((b) => b.pathname));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    const out = [];
    for (let i = 0; i < paths.length; i += 16) {
      const batch = await Promise.all(
        paths.slice(i, i + 16).map(async (path) => {
          try {
            const res = await get(path, { access: "public", useCache: false });
            if (!res || res.statusCode !== 200 || !res.stream) return null;
            return JSON.parse(await new Response(res.stream).text());
          } catch {
            return null;
          }
        })
      );
      out.push(...batch.filter(Boolean));
    }
    return out;
  }
  let names = [];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith(".json"));
  } catch (err) {
    if (err?.code === "ENOENT") return [];
    throw err;
  }
  const out = [];
  for (const name of names) {
    try {
      out.push(JSON.parse(await readFile(join(dir, name), "utf8")));
    } catch {
      /* a half-written or broken file: skip it */
    }
  }
  return out;
}

/** Remove one record for good (someone asked to leave the network). */
export async function deleteRecord(dir, id) {
  const key = checkId(id);
  if (USE_BLOB) {
    await del(`${collectionPrefix(dir)}${key}.json`).catch((err) => {
      if (err?.name !== "BlobNotFoundError") throw err;
    });
    return;
  }
  await rm(join(dir, `${key}.json`), { force: true });
}
