import { vimeoRef, vimeoPageUrl } from "./vimeo.js";

/**
 * YouTube references — shared by the site, the CMS and the API.
 *
 * A work's `youtube` field holds which YouTube video plays in its detail,
 * stored as the video's 11-character id. In the CMS it can be pasted as:
 *
 *   https://www.youtube.com/watch?v=dQw4w9WgXcQ
 *   https://youtu.be/dQw4w9WgXcQ
 *   https://www.youtube.com/shorts/dQw4w9WgXcQ   (also /embed/ and /live/)
 *   dQw4w9WgXcQ
 */

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** The video's id ("" when the value is not a YouTube reference). */
export function youtubeId(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (ID_RE.test(raw)) return raw;
  if (!/(youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(raw)) return "";

  const query = raw.match(/[?&]v=([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/);
  if (query) return query[1];
  const path = raw.replace(/^[a-z]+:\/\//i, "").replace(/[?#].*$/, "");
  const parts = path.split("/").filter(Boolean);
  const host = (parts.shift() || "").toLowerCase();
  if (host.endsWith("youtu.be")) return ID_RE.test(parts[0] || "") ? parts[0] : "";
  if (["shorts", "embed", "live", "v"].includes(parts[0])) {
    return ID_RE.test(parts[1] || "") ? parts[1] : "";
  }
  return "";
}

/** The video's page on youtube.com. */
export function youtubePageUrl(value) {
  const id = youtubeId(value);
  return id ? `https://www.youtube.com/watch?v=${id}` : "";
}

/**
 * One pasted link → which player it belongs to. The CMS has a single
 * "play it from Vimeo or YouTube" box; a work streams from one or the other.
 * @returns {{ vimeo: string, youtube: string }}
 */
export function splitEmbed(value) {
  const youtube = youtubeId(value);
  /* A bare 11-character word is a YouTube id; a bare number is a Vimeo one */
  if (youtube && !vimeoRef(value)) return { vimeo: "", youtube };
  const vimeo = vimeoRef(value);
  if (vimeo) return { vimeo, youtube: "" };
  return { vimeo: "", youtube };
}

/** The link shown back in that box for a work. */
export function embedPageUrl(work) {
  return youtubePageUrl(work?.youtube) || vimeoPageUrl(work?.vimeo) || "";
}
