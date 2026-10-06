import { vimeoRef } from "./vimeo.js";
import { splitEmbed, youtubeId } from "./youtube.js";

/**
 * A work's extra pieces — shared by the site, the CMS and the API.
 *
 * Besides its main film and cover, a work can carry more videos and photos.
 * They are shown under the main film in the work's page, in this order: the
 * page scrolls down through them.
 *
 * Each piece is one of:
 *
 *   { image: "/uploads/photo.jpg" }                      a photo
 *   { video: "/uploads/cut.mp4", poster: "/uploads/…" }  a video file of its own
 *   { vimeo: "123456789" }                               a film streamed from Vimeo
 *   { youtube: "dQw4w9WgXcQ" }                           …or from YouTube
 *
 * and may add:
 *
 *   aspect   width / height, when known (keeps the page from jumping as it loads)
 *   caption  a short line shown under the piece
 *
 * In the CMS a streamed piece is added by pasting its link (`embed`).
 */

export const MAX_PIECES = 40;
const CAPTION_MAX = 300;

/** A site path ("/uploads/x.jpg") or a full web address; anything else is dropped. */
function cleanUrl(value) {
  const url = String(value ?? "").trim();
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  return "";
}

/** One piece in its stored form, or null when it has nothing to show. */
export function normalizePiece(raw) {
  if (!raw || typeof raw !== "object") return null;
  const piece = {};

  const image = cleanUrl(raw.image);
  const video = cleanUrl(raw.video);
  let vimeo = vimeoRef(raw.vimeo);
  let youtube = youtubeId(raw.youtube);
  if (raw.embed != null && String(raw.embed).trim()) {
    ({ vimeo, youtube } = splitEmbed(raw.embed));
  }

  if (image) piece.image = image;
  else if (video) {
    piece.video = video;
    const poster = cleanUrl(raw.poster);
    if (poster) piece.poster = poster;
  } else if (youtube) piece.youtube = youtube;
  else if (vimeo) piece.vimeo = vimeo;
  else return null;

  const aspect = Number(raw.aspect);
  if (Number.isFinite(aspect) && aspect > 0) piece.aspect = Number(aspect.toFixed(4));

  const caption = String(raw.caption ?? "").trim();
  if (caption) piece.caption = caption.slice(0, CAPTION_MAX);

  return piece;
}

/** A work's list of pieces, cleaned ([] when there are none). */
export function normalizePieces(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizePiece).filter(Boolean).slice(0, MAX_PIECES);
}

/** "photo" or "video", for labels. */
export function pieceKind(piece) {
  return piece?.image ? "photo" : "video";
}
