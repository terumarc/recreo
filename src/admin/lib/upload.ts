/* File uploads of the works editor (#trabajos): covers, films and the further
   materials of a work. Same routes as always — on Vercel the browser sends the
   file straight to Vercel Blob (/api/admin/blob-upload only signs it off); on
   our own server it is streamed to /api/admin/media/raw. */
import { getToken } from "@/lib/api";
// @ts-ignore — shared plain-JS helper, also used by the site and the API
import { slugify } from "../../data/slug.js";

/**
 * Where the API lives when it is not on this same address (the deployed site:
 * pages on Vercel, API on its own host). Empty locally — Vite proxies /api.
 * Uploads use it directly, so multi-GB videos never pass through a proxy.
 */
const API_ORIGIN = String((import.meta as any).env?.VITE_API_ORIGIN || "").replace(/\/+$/, "");

export const VIDEO_EXT_RE = /\.(mp4|webm)$/i;
export const IMAGE_EXT_RE = /\.(jpe?g|png|webp|avif|gif|svg)$/i;

/** Where uploads go, as GET /api/admin/me reports it. */
export const storage = { mode: "disk" as "disk" | "blob", maxVideoMB: 0 };

/** The upload in progress (anything with abort()), so it can be cancelled. */
let activeUpload: { abort: () => void } | null = null;
export const isUploading = () => activeUpload !== null;
export const cancelUpload = () => activeUpload?.abort();

export type UploadError = Error & { cancelled?: boolean };
const cancelled = (): UploadError => Object.assign(new Error("Subida cancelada."), { cancelled: true });

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

type Progress = (loaded: number, total: number) => void;

/** Sends a file where this install keeps its uploads; resolves with its address. */
export function sendFile(file: Blob, name: string, opts: { onProgress?: Progress } = {}): Promise<{ url: string; size: number }> {
  return storage.mode === "blob" ? sendToBlob(file, name, opts) : sendToServer(file, name, opts);
}

async function sendToBlob(file: Blob, name: string, { onProgress }: { onProgress?: Progress }) {
  if (VIDEO_EXT_RE.test(name) && storage.maxVideoMB && file.size > storage.maxVideoMB * 1024 * 1024) {
    throw new Error(
      `Aquí los vídeos pueden pesar hasta ${storage.maxVideoMB} MB (este pesa ${formatBytes(file.size)}). Súbelo a Vimeo y pega su enlace.`
    );
  }
  const clean = String(name || "file").replace(/\\/g, "/").split("/").pop() || "file";
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 ? clean.slice(dot).toLowerCase() : "";
  const stem = slugify(dot > 0 ? clean.slice(0, dot) : clean).slice(0, 60) || "file";
  const controller = new AbortController();
  activeUpload = controller;
  try {
    const { upload: blobUpload } = await import("@vercel/blob/client");
    const blob = await blobUpload(`uploads/${stem}${ext}`, file, {
      access: "public",
      handleUploadUrl: "/api/admin/blob-upload",
      headers: { Authorization: `Bearer ${getToken()}` },
      multipart: file.size > 8 * 1024 * 1024,
      abortSignal: controller.signal,
      onUploadProgress: ({ loaded, total }) => onProgress?.(loaded, total || file.size),
    });
    return { url: blob.url, size: file.size };
  } catch (err: any) {
    if (controller.signal.aborted) throw cancelled();
    const msg = String(err?.message || "");
    if (/401|unauthori/i.test(msg)) throw new Error("La sesión ha caducado: vuelve a entrar.");
    throw new Error(msg.replace(/^Vercel Blob:\s*/i, "") || "No se ha podido subir.");
  } finally {
    if (activeUpload === controller) activeUpload = null;
  }
}

function sendToServer(file: Blob, name: string, { onProgress }: { onProgress?: Progress }) {
  return new Promise<{ url: string; size: number }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    activeUpload = xhr;
    xhr.open("POST", `${API_ORIGIN}/api/admin/media/raw?name=${encodeURIComponent(name)}`);
    xhr.setRequestHeader("Authorization", `Bearer ${getToken()}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded, e.total);
    };
    const done = () => {
      if (activeUpload === xhr) activeUpload = null;
    };
    xhr.onload = () => {
      done();
      const data = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300 && data?.ok) resolve(data);
      else if (xhr.status === 401) reject(new Error("La sesión ha caducado: vuelve a entrar."));
      else reject(new Error(data?.error || `No se ha podido subir (HTTP ${xhr.status})`));
    };
    xhr.onerror = () => {
      done();
      reject(new Error("No se ha podido subir: ¿sigue en marcha el servidor?"));
    };
    xhr.onabort = () => {
      done();
      reject(cancelled());
    };
    xhr.send(file);
  });
}

/** Loads a video off-screen far enough to know its size (and optionally grab a frame). */
export function probeVideo(url: string, { seekTo }: { seekTo?: number | ((duration: number) => number) } = {}) {
  return new Promise<HTMLVideoElement>((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const timer = window.setTimeout(() => finish(new Error("El vídeo tarda demasiado en cargar")), 20000);
    const finish = (err?: Error) => {
      window.clearTimeout(timer);
      video.onloadeddata = video.onseeked = video.onerror = null;
      if (err) reject(err);
      else resolve(video);
    };
    video.onerror = () => finish(new Error("Este navegador no puede reproducir el archivo"));
    video.onloadeddata = () => {
      if (seekTo == null) return finish();
      const at = typeof seekTo === "function" ? seekTo(video.duration || 0) : seekTo;
      if (!at || !Number.isFinite(at)) return finish();
      video.onseeked = () => finish();
      video.currentTime = at;
    };
    video.src = url;
  });
}

/** The current frame of a <video> as a JPEG (max 1920 px wide). */
export function frameToBlob(video: HTMLVideoElement) {
  return new Promise<Blob>((resolve, reject) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return reject(new Error("El vídeo aún no tiene imagen que capturar"));
    const scale = Math.min(1, 1920 / w);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No se ha podido capturar el fotograma"))), "image/jpeg", 0.9);
  });
}

/** Long side (px) and weight above which a photo is made lighter before upload. */
const PHOTO_MAX_SIDE = 2560;
const PHOTO_LIGHT_BYTES = 1.2 * 1024 * 1024;

/** A photo's shape, and a lighter copy of it when it is a heavy JPEG. */
export async function preparePhoto(file: File): Promise<{ blob: Blob; name: string; aspect?: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { blob: file, name: file.name };
  }
  const { width, height } = bitmap;
  const aspect = width && height ? Number((width / height).toFixed(4)) : undefined;
  const side = Math.max(width, height);
  const isJpeg = /\.jpe?g$/i.test(file.name);
  if (!isJpeg || (side <= PHOTO_MAX_SIDE && file.size <= PHOTO_LIGHT_BYTES)) {
    bitmap.close?.();
    return { blob: file, name: file.name, aspect };
  }
  const scale = Math.min(1, PHOTO_MAX_SIDE / side);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  /* Only if it really came out lighter */
  if (!blob || blob.size >= file.size) return { blob: file, name: file.name, aspect };
  return { blob, name: file.name, aspect };
}
