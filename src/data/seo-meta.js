import { vimeoEmbedUrl, vimeoPageUrl } from "./vimeo.js";
import { youtubeId } from "./youtube.js";
import { slugify } from "./slug.js";

/**
 * What search engines and link previews are told about each address.
 * Shared by the browser (src/seo.js keeps the <head> in step while people
 * move around) and the server (server/lib/render-page.js writes the same tags
 * into the page before it is sent, for crawlers that do not run JavaScript).
 * No DOM here: plain data in, plain data out.
 */

/** The one address the site is known by (previews and the bare domain point here). */
export const SITE_ORIGIN = "https://www.recreostudios.com";
export const BRAND = "RECREO®";
export const DEFAULT_IMAGE = "/og.jpg";

export const HOME_TITLE = `${BRAND} | Video Production Studio in Barcelona & Madrid`;
export const HOME_DESCRIPTION =
  "Recreo is a creative video studio in Barcelona & Madrid. Direction, production and post-production for stories you feel before you understand them.";

export const PAGE_META = {
  home: { path: "/", title: HOME_TITLE, description: HOME_DESCRIPTION },
  works: {
    path: "/works",
    title: `Works: campaigns, brand films & reels | ${BRAND}`,
    description:
      "Every Recreo work: advertising campaigns, brand films, fashion films and social reels, directed and produced in Barcelona & Madrid.",
  },
  studio: {
    path: "/studio",
    title: `Studio: the team behind the work | ${BRAND}`,
    description:
      "Meet Recreo, a lean video studio of producers and directors in Barcelona & Madrid. Ideas first, then the camera.",
  },
  services: {
    path: "/studio/services",
    title: `Services: video production, campaigns & AI content | ${BRAND}`,
    description:
      "Video production, full campaigns, brand identity and AI content. From the first idea to the final cut, on film, with AI or both.",
  },
  contact: {
    path: "/contact",
    title: `Contact | ${BRAND}`,
    description:
      "Tell us about your project: what it is, when, and a budget if you have one. Recreo, video studio in Barcelona & Madrid.",
  },
};
/* Old address */
PAGE_META.team = PAGE_META.studio;

export function absoluteUrl(url) {
  if (!url) return `${SITE_ORIGIN}${DEFAULT_IMAGE}`;
  if (/^https?:\/\//i.test(url)) return url;
  return `${SITE_ORIGIN}${url.startsWith("/") ? "" : "/"}${url}`;
}

export function oneLine(text, max = 158) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** "ALFIE'S MISSION" → "Alfie's Mission", as the site writes names. */
export function titleCase(name) {
  const raw = String(name || "").trim();
  if (!raw || raw !== raw.toUpperCase()) return raw;
  return raw
    .split(/(\s+)/)
    .map((word) =>
      /\d/.test(word) || word.length < 2 ? word : word.charAt(0) + word.slice(1).toLowerCase()
    )
    .join("");
}

/** The part of a work's address after /work/ (built from its id, so renaming keeps the link). */
export function workSlug(id) {
  return slugify(String(id ?? ""));
}

/** The work's film as search engines can watch it: a player address and a page. */
export function filmOf(work) {
  if (work.vimeo) {
    return {
      embedUrl: vimeoEmbedUrl(work.vimeo, { controls: true }),
      contentPage: vimeoPageUrl(work.vimeo),
    };
  }
  const yt = work.youtube ? youtubeId(work.youtube) : "";
  if (yt) {
    return {
      embedUrl: `https://www.youtube.com/embed/${yt}`,
      contentPage: `https://www.youtube.com/watch?v=${yt}`,
    };
  }
  if (typeof work.video === "string" && work.video) return { contentUrl: absoluteUrl(work.video) };
  return null;
}

/** Title, line, address and picture of a work's own page. */
export function workMeta(work) {
  const name = titleCase(work.name) || "Work";
  const about =
    work.caption ||
    work.description ||
    [work.meta, work.client, work.year].filter(Boolean).join(" · ") ||
    `${name}, a work by Recreo, creative video studio in Barcelona & Madrid.`;
  const film = filmOf(work);
  return {
    name,
    about,
    title: `${name} | ${BRAND}`,
    description: oneLine(about),
    path: `/work/${workSlug(work.id)}`,
    image: work.img || work.images?.[0] || work.poster || "",
    type: film ? "video.other" : "website",
    film,
  };
}

/** JSON-LD for a work: VideoObject when it has a film, CreativeWork otherwise. */
export function workSchema(work) {
  const m = workMeta(work);
  const data = {
    "@context": "https://schema.org",
    "@type": m.film ? "VideoObject" : "CreativeWork",
    name: m.name,
    description: oneLine(m.about, 300),
    url: `${SITE_ORIGIN}${m.path}`,
    thumbnailUrl: absoluteUrl(m.image),
    image: absoluteUrl(m.image),
    creator: { "@id": `${SITE_ORIGIN}/#studio` },
  };
  if (work.year) data.dateCreated = String(work.year);
  if (work.client) data.sourceOrganization = { "@type": "Organization", name: String(work.client) };
  if (m.film) {
    /* uploadDate is required for video results; the year is the best we know */
    if (work.year) data.uploadDate = `${work.year}-01-01`;
    if (m.film.embedUrl) data.embedUrl = m.film.embedUrl;
    if (m.film.contentUrl) data.contentUrl = m.film.contentUrl;
    if (m.film.contentPage) data.sameAs = m.film.contentPage;
  }
  return data;
}
