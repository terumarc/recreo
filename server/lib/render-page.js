import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  PAGE_META,
  HOME_DESCRIPTION,
  SITE_ORIGIN,
  absoluteUrl,
  oneLine,
  titleCase,
  workMeta,
  workSchema,
  workSlug,
} from "../../src/data/seo-meta.js";

/**
 * The site's page with the right <head> already in it.
 *
 * The site is drawn in the browser, so every address used to arrive with the
 * home's title and description; Google runs the code and fixes that, but Bing,
 * LinkedIn and AI crawlers often do not. Here the built index.html is taken and
 * the tags for the address asked for are written in before it is sent: title,
 * description, canonical, share tags, the work's JSON-LD, its name as <h1>,
 * and a list of links to every work. People get exactly the same page; the
 * browser code takes over from there (src/seo.js).
 */

let template = null;

/** dist/index.html: bundled with the function (vercel.json includeFiles), else fetched from the site. */
async function loadTemplate(request) {
  if (template) return template;
  for (const dir of [process.cwd(), join(process.cwd(), "..")]) {
    try {
      template = await readFile(join(dir, "dist", "index.html"), "utf8");
      return template;
    } catch {
      /* not bundled here */
    }
  }
  /* Same deployment, so the asset names match; the visitor's cookie passes
     Vercel's preview protection when it is on */
  const url = new URL(request.url);
  const host = (request.headers.get("x-forwarded-host") || url.host).split(",")[0].trim();
  const proto = /^(localhost|127\.)/.test(host) ? "http" : "https";
  const res = await fetch(`${proto}://${host}/index.html`, {
    headers: { cookie: request.headers.get("cookie") || "", "user-agent": "recreo-render" },
  });
  if (!res.ok) throw new Error(`index.html: ${res.status}`);
  const html = await res.text();
  if (!html.includes("</head>")) throw new Error("index.html: not the page");
  template = html;
  return template;
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** JSON inside <script>: nothing in it may close the tag. */
function jsonScript(data) {
  return JSON.stringify(data).replaceAll("<", "\\u003c");
}

/** Replace one tag (matched loosely) or add it before </head>. */
function setTag(html, pattern, tag) {
  return pattern.test(html) ? html.replace(pattern, tag) : html.replace("</head>", `    ${tag}\n  </head>`);
}

function withHead(html, { title, description, path, image, type = "website", noindex = false, schema }) {
  const url = `${SITE_ORIGIN}${path}`;
  const d = esc(oneLine(description || HOME_DESCRIPTION));
  const t = esc(title);
  const img = esc(absoluteUrl(image));
  const metaName = (name, content) =>
    [new RegExp(`<meta\\s+name="${name}"[^>]*>`), `<meta name="${name}" content="${content}" />`];
  const metaProp = (prop, content) =>
    [new RegExp(`<meta\\s+property="${prop}"[^>]*>`), `<meta property="${prop}" content="${content}" />`];

  let out = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${t}</title>`);
  const tags = [
    metaName("description", d),
    metaName(
      "robots",
      noindex ? "noindex, follow" : "index, follow, max-image-preview:large, max-video-preview:-1"
    ),
    [/<link\s+rel="canonical"[^>]*>/, `<link rel="canonical" href="${esc(url)}" />`],
    metaProp("og:url", esc(url)),
    metaProp("og:type", esc(type)),
    metaProp("og:title", t),
    metaProp("og:description", d),
    metaProp("og:image", img),
    metaName("twitter:title", t),
    metaName("twitter:description", d),
    metaName("twitter:image", img),
  ];
  for (const [pattern, tag] of tags) out = setTag(out, pattern, tag);
  /* A picture of its own: the size declared for og.jpg no longer applies */
  if (image) out = out.replace(/\s*<meta property="og:image:(width|height)"[^>]*>/g, "");
  if (schema) {
    out = out.replace(
      "</head>",
      `    <script type="application/ld+json" id="seo-work-schema">${jsonScript(schema)}</script>\n  </head>`
    );
  }
  return out;
}

/** Hidden links to every work, plus (on a work) its name and line, right after <body>. */
function withBody(html, { works, work }) {
  const links = works
    .filter((w) => w && w.id != null && w.name)
    .map((w) => `<li><a href="/work/${esc(workSlug(w.id))}" tabindex="-1">${esc(titleCase(w.name))}</a></li>`)
    .join("");
  let top = "";
  if (work) {
    const m = workMeta(work);
    top =
      `\n    <h1 id="work-title" class="lockup-sr">${esc(m.name)}</h1>` +
      `\n    <p id="work-about" class="lockup-sr">${esc(oneLine(m.about, 600))}</p>`;
  }
  const nav = links
    ? `\n    <nav id="work-index" class="lockup-sr" aria-label="All works"><ul>${links}</ul></nav>`
    : "";
  let out = html.replace(/<body([^>]*)>/, `<body$1>${top}`);
  if (work) out = out.replace(/(<h1\s+id="home-title")/, "$1 hidden");
  return out.replace("</body>", `${nav}\n  </body>`);
}

/**
 * @param {Request} request
 * @param {{ page?: string, work?: object | null, works: object[], missing?: boolean, path?: string }} what
 */
export async function renderPage(request, { page, work, works, missing = false, path = "/" }) {
  const html = await loadTemplate(request);
  if (work) {
    const m = workMeta(work);
    return withBody(withHead(html, { ...m, schema: workSchema(work) }), { works, work });
  }
  if (missing) {
    return withBody(
      withHead(html, {
        title: `Wrong turn — ${PAGE_META.home.title.split(" |")[0]}`,
        description: "This page isn't part of the playground.",
        path,
        noindex: true,
      }),
      { works }
    );
  }
  return withBody(withHead(html, PAGE_META[page] || PAGE_META.home), { works });
}
