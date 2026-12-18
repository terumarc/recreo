import { INSTAGRAM_WORKS } from "./instagram-works.js";
import { FILM_WORKS, filmCoverPath } from "./film-works.js";
import { VIMEO_SEED } from "./vimeo.js";

/**
 * Shared Recreo project catalog — own film works + Instagram works.
 * Used by patio grid and the dedicated Works index.
 */

const ASPECT_LANDSCAPE = 16 / 9;
const ASPECT_PORTRAIT = 9 / 16;

function igDisplayName(w, index) {
  if (w.name?.trim()) return w.name.trim();
  if (w.caption?.trim()) {
    const line = w.caption.trim().split(/[\n.!?]/)[0].trim();
    if (line.length > 4 && line.length < 56) return line;
  }
  if (w.type === "carousel") return `Carrusel ${String(index).padStart(2, "0")}`;
  if (w.type === "reel") return `Reel ${String(index).padStart(2, "0")}`;
  return `Instagram ${String(index).padStart(2, "0")}`;
}

function resolveIgAspect(w) {
  if (typeof w.aspect === "number" && w.aspect > 0) return w.aspect;
  if (w.type === "reel" || w.type === "carousel") return ASPECT_PORTRAIT;
  return ASPECT_LANDSCAPE;
}

const IG_PROJECTS = INSTAGRAM_WORKS.map((w, i) => ({
  id: w.id,
  name: igDisplayName(w, i + 1),
  meta: w.meta || "Instagram",
  img: w.images[0],
  images: w.images.length > 1 ? w.images : undefined,
  video: w.video || undefined,
  source: "instagram",
  channel: "instagram",
  url: w.url,
  caption: w.caption,
  aspect: resolveIgAspect(w),
  type: w.type,
}));

const FILM_PROJECTS = FILM_WORKS.map((w) => ({
  id: w.id,
  name: w.name,
  meta: w.meta,
  img: w.img || filmCoverPath(w.id),
  video: w.video || undefined,
  vimeo: w.youtube ? undefined : w.vimeo || VIMEO_SEED[w.id] || undefined,
  youtube: w.youtube || undefined,
  url: w.url || undefined,
  caption: w.caption || undefined,
  client: w.client || undefined,
  year: w.year || undefined,
  credits: w.credits || undefined,
  pieces: Array.isArray(w.pieces) && w.pieces.length ? w.pieces : undefined,
  aspect:
    typeof w.aspect === "number" && w.aspect > 0 ? w.aspect : ASPECT_LANDSCAPE,
  source: "local",
  channel: "film",
}));

/** Ordered catalog: film first, then Instagram. */
export const PROJECTS = [...FILM_PROJECTS, ...IG_PROJECTS];

export const ASPECT = {
  landscape: ASPECT_LANDSCAPE,
  portrait: ASPECT_PORTRAIT,
};

export function getProjects({ channel = "all" } = {}) {
  if (channel === "film") return FILM_PROJECTS;
  if (channel === "instagram") return IG_PROJECTS;
  return PROJECTS;
}

export function orientationFromAspect(ratio) {
  if (ratio < 0.95) return "portrait";
  if (ratio > 1.05) return "landscape";
  return "square";
}
