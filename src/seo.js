import {
  PAGE_META,
  HOME_DESCRIPTION,
  absoluteUrl,
  oneLine,
  workMeta,
  workSchema,
  SITE_ORIGIN,
} from "./data/seo-meta.js";

/**
 * Search engines and the head of the page, in the browser.
 *
 * The server already sends each address with its own tags (server/lib/render-page.js);
 * this keeps them right while people move around without reloading. The words
 * live in src/data/seo-meta.js, shared by both.
 *
 * It also writes a plain list of links to every work (visually hidden) when
 * the server has not, so crawlers can reach each work from the site itself:
 * the tiles on the home are drawn for dragging, not as links.
 */

export { PAGE_META };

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
  const img = absoluteUrl(image);
  document.title = title;
  meta("name", "description", desc);
  meta(
    "name",
    "robots",
    noindex ? "noindex, follow" : "index, follow, max-image-preview:large, max-video-preview:-1"
  );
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

const SCHEMA_ID = "seo-work-schema";

/** A work's own page: name, its line and cover, and its JSON-LD. */
export function setWorkMeta(work) {
  const m = workMeta(work);
  setPageMeta(m);
  document.getElementById(SCHEMA_ID)?.remove();
  const s = document.createElement("script");
  s.type = "application/ld+json";
  s.id = SCHEMA_ID;
  s.textContent = JSON.stringify(workSchema(work));
  document.head.appendChild(s);
}

export function clearWorkSchema() {
  document.getElementById(SCHEMA_ID)?.remove();
}

/**
 * A plain <nav> of links to every work, for crawlers and screen readers.
 * Visually hidden (.lockup-sr) and out of the Tab order.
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
 * given as an <h1> of its own (the server may already have written it).
 */
export function setHeadings({ screen, workName }) {
  const home = document.getElementById("home-title");
  if (home) home.hidden = screen !== "home" || Boolean(workName);
  let work = document.getElementById("work-title");
  if (!workName) {
    work?.remove();
    document.getElementById("work-about")?.remove();
    return;
  }
  if (!work) {
    work = document.createElement("h1");
    work.id = "work-title";
    work.className = "lockup-sr";
    document.body.prepend(work);
  }
  if (work.textContent !== workName) {
    work.textContent = workName;
    /* The server's line about the work belonged to the first one */
    document.getElementById("work-about")?.remove();
  }
}
