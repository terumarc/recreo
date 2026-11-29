import { Hono } from "hono";
import { loadWorksDb, publicWorks } from "../lib/db.js";
import { slugify } from "../../src/data/slug.js";
import { translateWork } from "../../src/data/catalog-words.js";
import { renderPage } from "../lib/render-page.js";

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
const SITE_TITLE = `${BRAND} — Video you can feel`;
const SITE_DESCRIPTION =
  "Recreo is a creative video studio in Barcelona & Madrid. Direction, production and post-production for stories you feel before you understand them.";
/**
 * The one address search engines should know the site by. Preview copies
 * (*.vercel.app) and the bare domain point here through rel=canonical and the
 * sitemap, so they never compete with it in results.
 */
export const SITE_ORIGIN = (process.env.PUBLIC_ORIGIN || "https://www.recreostudios.com").replace(
  /\/+$/,
  ""
);
/** Shown when a page has no picture of its own (public/og.jpg). */
const DEFAULT_IMAGE = "/og.jpg";

const PAGES = {
  home: { path: "/", title: SITE_TITLE, description: SITE_DESCRIPTION },
  works: {
    path: "/works",
    title: `Works — ${BRAND}`,
    description: "Every Recreo work: campaigns, brand pieces, fashion films and reels.",
  },
  studio: {
    path: "/studio",
    title: `Studio — ${BRAND}`,
    description: "Who makes Recreo, and what we do.",
  },
  services: {
    path: "/studio/services",
    title: `Services — ${BRAND}`,
    description:
      "Video production, full campaigns, brand identity and AI content.",
  },
  contact: {
    path: "/contact",
    title: `Contact — ${BRAND}`,
    description: "Tell us about your project. Barcelona & Madrid.",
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
  /* Vercel previews: links still point at the real site */
  if (/\.vercel\.app$/i.test(c.req.header("x-forwarded-host") || c.req.header("host") || "")) {
    return SITE_ORIGIN;
  }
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
<html lang="en">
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
    <meta property="og:locale" content="en_GB" />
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

/* ---------- Sitemap (served at /sitemap.xml, see vercel.json) ---------- */

function xml(value) {
  return escapeHtml(value).replaceAll("'", "&apos;");
}

shareRoutes.get("/sitemap.xml", async (c) => {
  const origin = SITE_ORIGIN;
  const db = await loadWorksDb();
  /* A catalog never saved yet carries the 1970 placeholder: leave the date out */
  const lastmod = (db.updatedAt || "").slice(0, 10);
  const dated = lastmod > "2000";
  const pages = ["/", "/works", "/studio", "/studio/services", "/contact", "/network"];

  const entries = [
    ...pages.map((path) => ({
      loc: `${origin}${path}`,
      priority: path === "/" ? "1.0" : "0.8",
      image: null,
    })),
    ...publicWorks(db.works).map((w) => ({
      loc: `${origin}/work/${slugify(String(w.id))}`,
      priority: "0.6",
      image: w.img || w.images?.[0]
        ? { loc: absolute(origin, w.img || w.images[0]), title: titleCase(w.name) }
        : null,
    })),
  ];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${entries
  .map(
    (e) => `  <url>
    <loc>${xml(e.loc)}</loc>${dated ? `\n    <lastmod>${lastmod}</lastmod>` : ""}
    <priority>${e.priority}</priority>${
      e.image
        ? `\n    <image:image><image:loc>${xml(e.image.loc)}</image:loc>${
            e.image.title ? `<image:title>${xml(e.image.title)}</image:title>` : ""
          }</image:image>`
        : ""
    }
  </url>`
  )
  .join("\n")}
</urlset>
`;
  return c.body(body, 200, {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": "public, max-age=3600",
  });
});

/* ---------- The site's page with its <head> filled in (all visitors) ----------
 *
 *   GET /share/render/work/<slug>    a work's address (/work/<slug>)
 *   GET /share/render/page/<name>    works · studio · services · contact
 *
 * vercel.json sends those addresses here; see server/lib/render-page.js. If
 * anything goes wrong the plain page is still what people need: they are sent
 * to the same address with ?spa=1, which vercel.json serves as the static page.
 */

function plainPage(c, path) {
  return c.redirect(`${path}?spa=1`, 302);
}

function sendPage(c, html, status = 200) {
  return c.html(html, status, {
    /* Vercel's CDN keeps it (cleared on every deploy); browsers always ask again */
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
  });
}

async function siteWorks() {
  const db = await loadWorksDb();
  return publicWorks(db.works).map((w) => {
    const copy = { ...w };
    translateWork(copy);
    return copy;
  });
}

shareRoutes.get("/render/work/:slug", async (c) => {
  const slug = c.req.param("slug").toLowerCase();
  const path = `/work/${slug}`;
  let works = [];
  try {
    works = await siteWorks();
  } catch (err) {
    console.warn("[render] works:", err?.message || err);
  }
  const work = works.find((w) => slugify(String(w.id)) === slug) ?? null;
  try {
    const html = await renderPage(c.req.raw, { work, works, missing: !work, path });
    return sendPage(c, html, work ? 200 : 404);
  } catch (err) {
    console.error("[render]", err);
    return plainPage(c, path);
  }
});

shareRoutes.get("/render/page/:name", async (c) => {
  const name = c.req.param("name");
  let works = [];
  try {
    works = await siteWorks();
  } catch (err) {
    console.warn("[render] works:", err?.message || err);
  }
  try {
    const html = await renderPage(c.req.raw, { page: name, works });
    return sendPage(c, html);
  } catch (err) {
    console.error("[render]", err);
    return plainPage(c, PAGES[name]?.path || "/");
  }
});
