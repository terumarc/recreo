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

function fallbackValue(fallback) {
  return typeof fallback === "function" ? fallback() : fallback;
}

export async function readJson(file, fallback) {
  if (USE_BLOB) {
    const res = await get(blobPath(file), { access: "public", useCache: false }).catch((err) => {
      if (err?.name === "BlobNotFoundError") return null;
      throw err;
    });
    if (!res || res.statusCode !== 200 || !res.stream) return fallbackValue(fallback);
    const raw = await new Response(res.stream).text();
    try {
      return JSON.parse(raw);
    } catch {
      return fallbackValue(fallback);
    }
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
  const body = `${JSON.stringify(data, null, 2)}\n`;
  if (USE_BLOB) {
    await put(blobPath(file), body, {
      access: "public",
      allowOverwrite: true,
      addRandomSuffix: false,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });
    return;
  }
  await ensureDir(dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, body, "utf8");
  await rename(tmp, file);
}
