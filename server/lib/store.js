import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Tiny atomic JSON file store — portable on Windows (no native compile).
 */
export async function ensureDir(path) {
  await mkdir(path, { recursive: true });
}

export async function readJson(file, fallback) {
  try {
    const raw = await readFile(file, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    if (err && (err.code === "ENOENT" || err.name === "SyntaxError")) {
      return typeof fallback === "function" ? fallback() : fallback;
    }
    throw err;
  }
}

export async function writeJson(file, data) {
  await ensureDir(dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  const body = `${JSON.stringify(data, null, 2)}\n`;
  await writeFile(tmp, body, "utf8");
  await rename(tmp, file);
}
