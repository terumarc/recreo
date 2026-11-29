/**
 * Search engines and the head of the page.
 *
 * The site is one page, so the <head> in index.html only describes the home.
 * Each address (/works, /studio, /work/<slug>…) gets its own title, line,
 * canonical address and share tags from here, kept in step by router.js.
 * Google runs the page's code before indexing, so what it reads is this.
 *
 * It also writes a plain list of links to every work (visually hidden), so
 * crawlers can reach each work from the site itself and not only from
 * /sitemap.xml: the tiles on the home are drawn for dragging, not as links.
 */

import { vimeoEmbedUrl, vimeoPageUrl } from "./data/vimeo.js";
import { youtubeId } from "./data/youtube.js";

/** The one address the site is known by (previews and the bare domain point here). */
export const SITE_ORIGIN = "https://www.recreostudios.com";
export const BRAND = "RECREO®";

export const HOME_TITLE = `${BRAND} | Video Production Studio in Barcelona & Madrid`;
const HOME_DESCRIPTION =
  "Recreo is a creative video studio in Barcelona & Madrid. Direction, production and post-production for stories you feel before you understand them.";
const DEFAULT_IMAGE = "/og.jpg";

/** Same words as the link-preview cards (server/routes/share.js). */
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

function absolute(url) {
  if (!url) return `${SITE_ORIGIN}${DEFAULT_IMAGE}`;
  if (/^https?:\/\//i.test(url)) return url;
  return `${SITE_ORIGIN}${url.startsWith("/") ? "" : "/"}${url}`;
}

function oneLine(text, max = 158) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

function headTag(selector, create) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  return el;
}

function meta(attr, key, value) {
  const el = headTag(`meta[${attr}="${key}"]`, () => {
    const m = document.createElement("meta");
    m.setAttribute(attr, key);
    return m;
  });
  el.setAttribute("content", value);
}

/** Point the <head> at one page of the site. */
export function setPageMeta({ title, description, path, image, type = "website", noindex = false }) {
  const url = `${SITE_ORIGIN}${path}`;
  const desc = oneLine(description || HOME_DESCRIPTION);
  const img = absolute(image);
  document.title = title;
  meta("name", "description", desc);
  meta("name", "robots", noindex ? "noindex, follow" : "index, follow, max-image-preview:large, max-video-preview:-1");
  headTag('link[rel="canonical"]', () => {
    const l = document.createElement("link");
    l.rel = "canonical";
    return l;
  }).href = url;
  meta("property", "og:url", url);
  meta("property", "og:type", type);
  meta("property", "og:title", title);
  meta("property", "og:description", desc);
  meta("property", "og:image", img);
  meta("name", "twitter:title", title);
  meta("name", "twitter:description", desc);
  meta("name", "twitter:image", img);
}

/** A work's own page: name, its line and cover; a VideoObject when it is a film. */
export function setWorkMeta(work, slug, titleCase) {
  const name = titleCase(work.name) || "Work";
  const about =
    work.caption ||
    work.description ||
    [work.meta, work.client, work.year].filter(Boolean).join(" · ") ||
    `${name}, a work by Recreo, creative video studio in Barcelona & Madrid.`;
  const cover = work.img || work.images?.[0] || work.poster;
  const path = `/work/${slug}`;
  setPageMeta({
    title: `${name} | ${BRAND}`,
    description: about,
    path,
    image: cover,
    type: filmOf(work) ? "video.other" : "website",
  });
  setWorkSchema(work, name, about, path, cover);
}

const SCHEMA_ID = "seo-work-schema";

/** The work's film as search engines can watch it: a player address and a page. */
function filmOf(work) {
  if (work.vimeo) {
    return { embedUrl: vimeoEmbedUrl(work.vimeo, { controls: true }), contentPage: vimeoPageUrl(work.vimeo) };
  }
  const yt = work.youtube ? youtubeId(work.youtube) : "";
  if (yt) return { embedUrl: `https://www.youtube.com/embed/${yt}`, contentPage: `https://www.youtube.com/watch?v=${yt}` };
  if (typeof work.video === "string" && work.video) {
    return { contentUrl: absolute(work.video) };
  }
  return null;
}

function setWorkSchema(work, name, about, path, cover) {
  document.getElementById(SCHEMA_ID)?.remove();
  if (!work) return;
  const page = `${SITE_ORIGIN}${path}`;
  const data = {
    "@context": "https://schema.org",
    "@type": filmOf(work) ? "VideoObject" : "CreativeWork",
    name,
    description: oneLine(about, 300),
    url: page,
    thumbnailUrl: absolute(cover),
    image: absolute(cover),
    creator: { "@id": `${SITE_ORIGIN}/#studio` },
    ...(work.year ? { dateCreated: String(work.year) } : {}),
    ...(work.client ? { sourceOrganization: { "@type": "Organization", name: String(work.client) } } : {}),
  };
  const film = filmOf(work);
  if (film) {
    /* uploadDate is required for video results; the year is the best we know */
    if (work.year) data.uploadDate = `${work.year}-01-01`;
    if (film.embedUrl) data.embedUrl = film.embedUrl;
    if (film.contentUrl) data.contentUrl = film.contentUrl;
    if (film.contentPage) data.sameAs = film.contentPage;
  }
  const s = document.createElement("script");
  s.type = "application/ld+json";
  s.id = SCHEMA_ID;
  s.textContent = JSON.stringify(data);
  document.head.appendChild(s);
}

export function clearWorkSchema() {
  document.getElementById(SCHEMA_ID)?.remove();
}

/**
 * A plain <nav> of links to every work, for crawlers and screen readers.
 * Visually hidden (.lockup-sr); clicks are left to the router.
 */
export function renderWorkIndex(works, { slugOf, titleCase }) {
  if (document.getElementById("work-index")) return;
  const list = works.filter((w) => w && w.id != null && w.name);
  if (!list.length) return;
  const nav = document.createElement("nav");
  nav.id = "work-index";
  nav.className = "lockup-sr";
  nav.setAttribute("aria-label", "All works");
  const ul = document.createElement("ul");
  for (const w of list) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = `/work/${slugOf(w.id)}`;
    a.textContent = titleCase(w.name);
    /* Read and followed by crawlers and screen readers; kept out of the Tab order (it is invisible) */
    a.tabIndex = -1;
    li.appendChild(a);
    ul.appendChild(li);
  }
  nav.appendChild(ul);
  document.body.appendChild(nav);
}

/**
 * One visible heading per address for crawlers: the home's <h1> steps aside
 * while a screen (which has its own) or a work is open; a work's name is
 * given as an <h1> of its own.
 */
export function setHeadings({ screen, workName }) {
  const home = document.getElementById("home-title");
  if (home) home.hidden = screen !== "home" || Boolean(workName);
  let work = document.getElementById("work-title");
  if (!workName) {
    work?.remove();
    return;
  }
  if (!work) {
    work = document.createElement("h1");
    work.id = "work-title";
    work.className = "lockup-sr";
    document.body.prepend(work);
  }
  work.textContent = workName;
}
