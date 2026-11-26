/**
 * Vimeo references — shared by the site, the CMS and the API.
 *
 * A work's `vimeo` field holds which Vimeo video plays in its detail. In the
 * CMS it can be pasted in any of these shapes; it is stored as the short one:
 *
 *   1158363335
 *   https://vimeo.com/1158363335
 *   https://vimeo.com/1158363335/abc123def4          (unlisted: number / key)
 *   https://player.vimeo.com/video/1158363335?h=abc123def4
 *
 *   stored → "1158363335"  or  "1158363335/abc123def4"
 */

const ID_RE = /^\d{5,12}$/;
const HASH_RE = /^[0-9a-f]{6,}$/i;

/**
 * @param {unknown} value
 * @returns {{ id: string, hash: string } | null}
 */
export function parseVimeo(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;

  /* Already short: "id" or "id/hash" */
  const [first, second = ""] = raw.split("/");
  if (ID_RE.test(first) && (!second || HASH_RE.test(second)) && raw.split("/").length <= 2) {
    return { id: first, hash: second.toLowerCase() };
  }

  if (!/vimeo\.com/i.test(raw)) return null;
  const path = raw.replace(/^[a-z]+:\/\//i, "").replace(/[?#].*$/, "");
  const parts = path.split("/").filter(Boolean).slice(1); // after the host
  const at = parts.findIndex((part) => ID_RE.test(part));
  if (at < 0) return null;
  const id = parts[at];
  const next = parts[at + 1] || "";
  const query = raw.match(/[?&]h=([0-9a-f]{6,})/i);
  const hash = (query ? query[1] : HASH_RE.test(next) ? next : "").toLowerCase();
  return { id, hash };
}

/** The short form kept in the catalog ("" when the value is not a Vimeo reference). */
export function vimeoRef(value) {
  const ref = parseVimeo(value);
  if (!ref) return "";
  return ref.hash ? `${ref.id}/${ref.hash}` : ref.id;
}

/** The video's page on vimeo.com. */
export function vimeoPageUrl(value) {
  const ref = parseVimeo(value);
  if (!ref) return "";
  return `https://vimeo.com/${ref.id}${ref.hash ? `/${ref.hash}` : ""}`;
}

/**
 * Address of the embedded player.
 * `controls: false` hides Vimeo's own bar (the site draws its own); that option
 * only works for videos of a paid Vimeo account.
 * `ambient: true` is the film that opens a work: it starts by itself, without
 * sound, and loops (browsers only let a film start on its own when muted).
 *
 * @param {unknown} value
 * @param {{ controls?: boolean, ambient?: boolean }} [opts]
 */
export function vimeoEmbedUrl(value, { controls = false, ambient = false } = {}) {
  const ref = parseVimeo(value);
  if (!ref) return "";
  const params = new URLSearchParams({
    title: "0",
    byline: "0",
    portrait: "0",
    badge: "0",
    vimeo_logo: "0",
    dnt: "1",
    playsinline: "1",
    autopause: "0",
    /* Black bars around the picture, never the page behind (it showed white in fullscreen) */
    transparent: "0",
    controls: controls ? "1" : "0",
  });
  if (ambient) {
    params.set("autoplay", "1");
    params.set("muted", "1");
    params.set("loop", "1");
  }
  if (ref.hash) params.set("h", ref.hash);
  return `https://player.vimeo.com/video/${ref.id}?${params}`;
}

/**
 * The 15 film works as they were first published on Vimeo: work id → video.
 * Used once, to connect the existing catalog (see server/lib/migrate.js) and as
 * the offline seed. From then on each work's `vimeo` field is edited in /cms.
 */
export const VIMEO_SEED = {
  "alfies-mission": "1158363335",
  nauta: "1152005745",
  "lottusse-navidad": "1152005080",
  "dior-beauty-nuria-oliu": "1130294949",
  "alfies-mission-el-pueblo": "1130293752",
  "dior-homme-nick-true-love": "1094081760",
  "kings-league-cupra": "1063822308",
  velodrome: "1009895630",
  "kyoto-13-youth": "791340695",
  "mejor-k-ayer": "791339869",
  hubert: "790204257",
  gozo: "788815091",
  "kyoto-13": "788074381",
};
