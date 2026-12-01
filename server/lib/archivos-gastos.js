import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { del, get, put } from "@vercel/blob";
import { DATA_DIR } from "../config.js";
import { USE_BLOB } from "./store.js";

/**
 * Invoice and receipt files of the expenses (Gastos). They are private: each
 * file gets an address nobody can guess (32 random hex characters) and the
 * browser never sees it — the panel asks /api/panel/gastos/:id/archivo, behind
 * the password, and the server reads the file back.
 *   - On Vercel: Vercel Blob, under gastos/<random>.<ext>
 *   - Locally / on a disk: DATA_DIR/gastos/<random>.<ext>
 */

export const TIPOS_ARCHIVO = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};
/** Vercel functions take at most 4.5 MB per request; base64 adds a third */
export const MAX_ARCHIVO = 3 * 1024 * 1024;

const LOCAL_DIR = join(DATA_DIR, "gastos");
const PATH_RE = /^gastos\/[0-9a-f]{32}\.(pdf|jpg|png|webp)$/;

export async function guardarArchivo(buffer, contentType) {
  const ext = TIPOS_ARCHIVO[contentType];
  if (!ext) throw new Error("Solo PDF, JPG, PNG o WebP");
  const path = `gastos/${randomBytes(16).toString("hex")}${ext}`;
  if (USE_BLOB) {
    await put(path, buffer, { access: "public", addRandomSuffix: false, contentType, cacheControlMaxAge: 60 });
  } else {
    await mkdir(LOCAL_DIR, { recursive: true });
    await writeFile(join(LOCAL_DIR, path.slice("gastos/".length)), buffer);
  }
  return path;
}

export async function leerArchivo(path) {
  if (!PATH_RE.test(String(path))) return null;
  if (USE_BLOB) {
    const res = await get(path, { access: "public", useCache: false }).catch((err) => {
      if (err?.name === "BlobNotFoundError") return null;
      throw err;
    });
    if (!res || res.statusCode !== 200 || !res.stream) return null;
    return Buffer.from(await new Response(res.stream).arrayBuffer());
  }
  try {
    return await readFile(join(LOCAL_DIR, path.slice("gastos/".length)));
  } catch {
    return null;
  }
}

export async function borrarArchivo(path) {
  if (!PATH_RE.test(String(path))) return;
  if (USE_BLOB) await del(path).catch(() => {});
  else await rm(join(LOCAL_DIR, path.slice("gastos/".length)), { force: true });
}
