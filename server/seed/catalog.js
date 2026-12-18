import { INSTAGRAM_WORKS } from "../../src/data/instagram-works.js";
import { FILM_WORKS, filmCoverPath } from "../../src/data/film-works.js";
import { VIMEO_SEED } from "../../src/data/vimeo.js";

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

/** @returns {object[]} */
export function buildSeedWorks() {
  const film = FILM_WORKS.map((w, i) => ({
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
    published: true,
    sort: i,
  }));

  const ig = INSTAGRAM_WORKS.map((w, i) => ({
    id: w.id,
    name: igDisplayName(w, i + 1),
    meta: w.meta || "Instagram",
    img: w.images[0],
    images: w.images.length > 1 ? [...w.images] : undefined,
    video: w.video || undefined,
    source: "instagram",
    channel: "instagram",
    url: w.url,
    caption: w.caption,
    aspect: resolveIgAspect(w),
    type: w.type,
    published: true,
    sort: film.length + i,
  }));

  return [...film, ...ig];
}
