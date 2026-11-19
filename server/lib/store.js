import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { createHash } from "node:crypto";
import { get, put } from "@vercel/blob";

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
