import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { MAX_UPLOAD_BYTES, UPLOADS_DIR } from "../config.js";
import { requireAdmin } from "../lib/auth.js";
import {
  ensureSeeded,
  findWork,
  loadWorksDb,
  publicWorks,
  saveWorksDb,
  uniqueWorkId,
} from "../lib/db.js";
import { parseWorkBody } from "../lib/validate.js";
import { USE_BLOB } from "../lib/store.js";
import { handleUpload } from "@vercel/blob/client";
import { slugify } from "../../src/data/slug.js";

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".svg"]);
/** Formats every current browser plays natively. */
const VIDEO_EXT = new Set([".mp4", ".webm"]);
const ALLOWED_EXT = new Set([...IMAGE_EXT, ...VIDEO_EXT]);

/** "Mi Vídeo Final.MP4" → { ext: ".mp4", filename: "mi-video-final-1a2b3c4d.mp4" } */
function safeUploadName(original) {
  const clean = basename(String(original || "upload.bin").replace(/\\/g, "/"));
  const ext = extname(clean).toLowerCase() || ".bin";
  const stem = slugify(clean.slice(0, clean.length - extname(clean).length)).slice(0, 60);
  const filename = `${stem || "file"}-${randomUUID().slice(0, 8)}${ext}`;
  return { ext, filename };
}

function extError(c, ext) {
  const hint = [".mov", ".avi", ".mkv", ".m4v", ".wmv", ".mxf"].includes(ext)
    ? " — export the video as MP4 (H.264) or WebM"
    : "";
  return c.json(
    {
      ok: false,
      error: `File type not allowed (${ext})${hint}`,
      allowed: [...ALLOWED_EXT],
    },
    400
  );
}

export const adminRoutes = new Hono();

adminRoutes.use("*", async (c, next) => {
  const denied = requireAdmin(c);
  if (denied) return denied;
  await next();
});

adminRoutes.get("/works", async (c) => {
  const channel = c.req.query("channel") || "all";
  const db = await loadWorksDb();
  const works = publicWorks(db.works, {
    channel,
    includeDrafts: true,
  });
  return c.json({
    ok: true,
    works,
    updatedAt: db.updatedAt,
    count: works.length,
  });
});

adminRoutes.post("/works", async (c) => {
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "Invalid JSON" }, 400);
  }

  const parsed = parseWorkBody(body);
  if (!parsed.ok) {
    return c.json(
      { ok: false, error: "Validation failed", fields: parsed.errors },
      400
    );
  }

  const db = await loadWorksDb();
  const work = {
    ...parsed.work,
    id: parsed.work.id ?? uniqueWorkId(db.works, parsed.work.name),
    sort:
      typeof parsed.work.sort === "number"
        ? parsed.work.sort
        : db.works.length,
    published: parsed.work.published !== false,
  };

  if (findWork(db.works, work.id)) {
    return c.json({ ok: false, error: "Work id already exists" }, 409);
  }

  db.works.push(work);
  await saveWorksDb(db);
  return c.json({ ok: true, work }, 201);
});

adminRoutes.put("/works/:id", async (c) => patchWork(c, { replace: true }));
adminRoutes.patch("/works/:id", async (c) => patchWork(c, { replace: false }));

adminRoutes.delete("/works/:id", async (c) => {
  const id = c.req.param("id");
  const db = await loadWorksDb();
  const idx = db.works.findIndex((w) => String(w.id) === String(id));
  if (idx < 0) return c.json({ ok: false, error: "Not found" }, 404);
  const [removed] = db.works.splice(idx, 1);
  await saveWorksDb(db);
  return c.json({ ok: true, work: removed });
});

/**
 * @param {import("hono").Context} c
 * @param {{ replace: boolean }} opts
 */
async function patchWork(c, { replace }) {
  const id = c.req.param("id");
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "Invalid JSON" }, 400);
  }

  const db = await loadWorksDb();
  const idx = db.works.findIndex((w) => String(w.id) === String(id));
  if (idx < 0) return c.json({ ok: false, error: "Not found" }, 404);

  if (replace) {
    const parsed = parseWorkBody({ ...body, id }, { requireId: true });
    if (!parsed.ok) {
      return c.json(
        { ok: false, error: "Validation failed", fields: parsed.errors },
        400
      );
    }
    db.works[idx] = { ...parsed.work, id: db.works[idx].id };
  } else {
    const next = { ...db.works[idx], ...body, id: db.works[idx].id };
    const check = parseWorkBody(next, { requireId: true });
    if (!check.ok) {
      return c.json(
        { ok: false, error: "Validation failed", fields: check.errors },
        400
      );
    }
    db.works[idx] = check.work;
  }

  await saveWorksDb(db);
  return c.json({ ok: true, work: db.works[idx] });
}

/* On Vercel: files go from the browser straight to Vercel Blob (functions
   cannot take large bodies). This route only checks the file and hands the
   browser a short-lived permission to upload it. Photos are kept small by the
   CMS; videos are capped so a few of them cannot fill the free 1 GB. */
const BLOB_IMAGE_MAX = 25 * 1024 * 1024;
const BLOB_VIDEO_MAX = Number(process.env.MAX_VIDEO_MB || 150) * 1024 * 1024;
const CONTENT_TYPES = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

adminRoutes.post("/blob-upload", async (c) => {
  if (!USE_BLOB) return c.json({ ok: false, error: "Blob storage is not set up here" }, 400);
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "Invalid JSON" }, 400);
  }
  try {
    const result = await handleUpload({
      body,
      request: c.req.raw,
      onBeforeGenerateToken: async (pathname) => {
        const ext = extname(pathname).toLowerCase();
        if (!ALLOWED_EXT.has(ext) || !pathname.startsWith("uploads/")) {
          throw new Error(`File type not allowed (${ext || "none"})`);
        }
        return {
          allowedContentTypes: [CONTENT_TYPES[ext]],
          maximumSizeInBytes: VIDEO_EXT.has(ext) ? BLOB_VIDEO_MAX : BLOB_IMAGE_MAX,
          addRandomSuffix: true,
          cacheControlMaxAge: 60 * 60 * 24 * 365,
        };
      },
    });
    return c.json(result);
  } catch (err) {
    return c.json({ ok: false, error: err?.message || "Upload refused" }, 400);
  }
});

adminRoutes.post("/media", async (c) => {
  const contentType = c.req.header("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return c.json(
      { ok: false, error: "Expected multipart/form-data" },
      400
    );
  }

  const form = await c.req.parseBody({ all: true });
  const file = form.file;
  if (!file || typeof file === "string") {
    return c.json({ ok: false, error: "Missing file field" }, 400);
  }

  const { ext, filename } = safeUploadName(file.name);
  if (!ALLOWED_EXT.has(ext)) return extError(c, ext);

  await mkdir(UPLOADS_DIR, { recursive: true });
  const dest = join(UPLOADS_DIR, filename);
  const buf = Buffer.from(await file.arrayBuffer());
  await writeFile(dest, buf);

  const url = `/uploads/${filename}`;
  return c.json({
    ok: true,
    url,
    filename,
    size: buf.length,
    contentType: file.type || undefined,
  });
});

/**
 * Streaming upload for big files (videos): the request body IS the file.
 *   POST /api/admin/media/raw?name=<original filename>
 * Written straight to disk — never buffered in memory.
 */
adminRoutes.post("/media/raw", async (c) => {
  const { ext, filename } = safeUploadName(c.req.query("name"));
  if (!ALLOWED_EXT.has(ext)) return extError(c, ext);

  const declared = Number(c.req.header("content-length") || 0);
  if (declared > MAX_UPLOAD_BYTES) {
    return c.json({ ok: false, error: "File too large" }, 413);
  }

  const body = c.req.raw.body;
  if (!body) return c.json({ ok: false, error: "Empty upload" }, 400);

  await mkdir(UPLOADS_DIR, { recursive: true });
  const dest = join(UPLOADS_DIR, filename);
  const tmp = `${dest}.part`;

  let size = 0;
  const meter = new Transform({
    transform(chunk, _enc, done) {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES) {
        done(Object.assign(new Error("File too large"), { code: "E_TOO_LARGE" }));
        return;
      }
      done(null, chunk);
    },
  });

  try {
    await pipeline(Readable.fromWeb(body), meter, createWriteStream(tmp));
    if (!size) throw Object.assign(new Error("Empty upload"), { code: "E_EMPTY" });
    await rename(tmp, dest);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    if (err?.code === "E_TOO_LARGE") {
      return c.json({ ok: false, error: "File too large" }, 413);
    }
    if (err?.code === "E_EMPTY") {
      return c.json({ ok: false, error: "Empty upload" }, 400);
    }
    console.error("[media] upload failed:", err?.message || err);
    return c.json({ ok: false, error: "Upload interrupted" }, 500);
  }

  return c.json({
    ok: true,
    url: `/uploads/${filename}`,
    filename,
    size,
    kind: VIDEO_EXT.has(ext) ? "video" : "image",
  });
});

adminRoutes.post("/seed", async (c) => {
  const force = c.req.query("force") === "1";
  const result = await ensureSeeded({ force });
  return c.json({ ok: true, ...result });
});

adminRoutes.get("/me", (c) =>
  c.json({
    ok: true,
    admin: true,
    /* "blob": the CMS uploads straight to Vercel Blob; "disk": through /media/raw */
    storage: USE_BLOB ? "blob" : "disk",
    maxVideoMB: USE_BLOB ? Math.round(BLOB_VIDEO_MAX / 1024 / 1024) : undefined,
  })
);
