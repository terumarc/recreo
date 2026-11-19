import { Hono } from "hono";
import { loadWorksDb, publicWorks } from "../lib/db.js";
import { slugify } from "../../src/data/slug.js";

/**
 * Link previews.
 *
 * The site is a single page drawn in the browser, so the apps that build a
 * preview card for a pasted link (WhatsApp, LinkedIn, iMessage, Slack, X…) —
 * which never run its code — would all see the same generic page. Their
 * requests are sent here instead (see the user-agent rules in vercel.json) and
 * get a tiny page that says what the link really is: the work's name, a line
 * about it and its cover. People are never sent here; they get the real site.
 *
 *   GET /share/work/<slug>     a work  (slug = its id, as in the site's address)
 *   GET /share/page/<name>     home · works · studio · services · contact (team = studio)
 */

const BRAND = "RECREO®";
const SITE_TITLE = `${BRAND} — Hacemos vídeo que se siente`;
const SITE_DESCRIPTION =
  "Recreo — estudio creativo de vídeo. Dirección, producción y postproducción de historias que se sienten antes de entenderse.";
/** Shown when a page has no picture of its own (public/og.jpg). */
const DEFAULT_IMAGE = "/og.jpg";

const PAGES = {
  home: { path: "/", title: SITE_TITLE, description: SITE_DESCRIPTION },
  works: {
    path: "/works",
    title: `Works — ${BRAND}`,
    description: "Todos los trabajos de Recreo: campañas, piezas de marca, fashion films y reels.",
  },
  studio: {
    path: "/studio",
    title: `Studio — ${BRAND}`,
    description: "Quién hace Recreo y qué hacemos.",
  },
  services: {
    path: "/studio/services",
    title: `Services — ${BRAND}`,
    description:
      "Producción de vídeo, campañas completas, identidad de marca y contenido con IA.",
  },
  contact: {
    path: "/contact",
    title: `Contact — ${BRAND}`,
    description: "Cuéntanos tu proyecto. Barcelona y Madrid.",
  },
};
/* Old address */
PAGES.team = PAGES.studio;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** "ALFIE'S MISSION" → "Alfie's Mission", as the site writes names. */
function titleCase(name) {
  const raw = String(name || "").trim();
  if (!raw || raw !== raw.toUpperCase()) return raw;
  return raw
    .split(/(\s+)/)
    .map((word) =>
      /\d/.test(word) || word.length < 2 ? word : word.charAt(0) + word.slice(1).toLowerCase()
    )
    .join("");
}

function oneLine(text, max = 200) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/**
 * The address people use for the site: PUBLIC_ORIGIN when set, otherwise the
 * host the request was made to before it was forwarded here.
 */
function publicOrigin(c) {
  const fixed = (process.env.PUBLIC_ORIGIN || "").replace(/\/+$/, "");
  if (fixed) return fixed;
  const host = (c.req.header("x-forwarded-host") || c.req.header("host") || "")
    .split(",")[0]
    .trim();
  /* Only a plain host name is trusted to build links from */
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return "";
  const local = /^(localhost|127\.|\[::1\])/i.test(host);
  return `${local ? "http" : "https"}://${host}`;
}

function absolute(origin, url) {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  return `${origin}${url.startsWith("/") ? "" : "/"}${url}`;
}

function page({ title, description, url, image, type = "website" }) {
  const t = escapeHtml(title);
  const d = escapeHtml(description);
  const u = escapeHtml(url);
  const i = escapeHtml(image);
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${t}</title>
    <meta name="description" content="${d}" />
    <link rel="canonical" href="${u}" />
    <meta property="og:site_name" content="${escapeHtml(BRAND)}" />
    <meta property="og:type" content="${escapeHtml(type)}" />
    <meta property="og:title" content="${t}" />
    <meta property="og:description" content="${d}" />
    <meta property="og:url" content="${u}" />
    ${i ? `<meta property="og:image" content="${i}" />` : ""}
    <meta name="twitter:card" content="${i ? "summary_large_image" : "summary"}" />
    <meta name="twitter:title" content="${t}" />
    <meta name="twitter:description" content="${d}" />
    ${i ? `<meta name="twitter:image" content="${i}" />` : ""}
  </head>
  <body>
    <h1>${t}</h1>
    <p>${d}</p>
    <p><a href="${u}">${u}</a></p>
  </body>
</html>
`;
}

function send(c, html, status = 200) {
  return c.html(html, status, {
    /* Preview crawlers keep their own copy; a short life here keeps edits visible */
    "Cache-Control": "public, max-age=300",
  });
}

export const shareRoutes = new Hono();

shareRoutes.get("/work/:slug", async (c) => {
  const origin = publicOrigin(c);
  const slug = c.req.param("slug").toLowerCase();
  const db = await loadWorksDb();
  const work = publicWorks(db.works).find((w) => slugify(String(w.id)) === slug);

  if (!work) {
    const home = PAGES.home;
    return send(
      c,
      page({ ...home, url: `${origin}/`, image: absolute(origin, DEFAULT_IMAGE) }),
      404
    );
  }

  const name = titleCase(work.name) || "Trabajo";
  const about =
    oneLine(work.caption || work.description) ||
    [work.meta, work.client, work.year].filter(Boolean).join(" · ") ||
    SITE_DESCRIPTION;

  return send(
    c,
    page({
      title: `${name} — ${BRAND}`,
      description: about,
      url: `${origin}/work/${slugify(String(work.id))}`,
      image: absolute(origin, work.img || work.images?.[0] || DEFAULT_IMAGE),
      type: work.video ? "video.other" : "website",
    })
  );
});

shareRoutes.get("/page/:name", (c) => {
  const origin = publicOrigin(c);
  const info = PAGES[c.req.param("name")] ?? PAGES.home;
  return send(
    c,
    page({
      title: info.title,
      description: info.description,
      url: `${origin}${info.path}`,
      image: absolute(origin, DEFAULT_IMAGE),
    })
  );
});
