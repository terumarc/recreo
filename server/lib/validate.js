import { vimeoRef } from "../../src/data/vimeo.js";
import { splitEmbed, youtubeId } from "../../src/data/youtube.js";
import { MAX_PIECES, normalizePieces } from "../../src/data/pieces.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {unknown} body
 */
export function parseContactBody(body) {
  const raw = body && typeof body === "object" ? body : {};
  const name = String(raw.name ?? "").trim();
  const email = String(raw.email ?? "").trim().toLowerCase();
  const message = String(raw.message ?? "").trim();
  const website = String(raw.website ?? "").trim();
  const company = String(raw.company ?? "").trim();

  const errors = [];
  if (!name || name.length < 2) errors.push("name");
  if (!email || !EMAIL_RE.test(email)) errors.push("email");
  if (!message || message.length < 4) errors.push("message");
  if (name.length > 120) errors.push("name_too_long");
  if (email.length > 200) errors.push("email_too_long");
  if (message.length > 5000) errors.push("message_too_long");

  return {
    name,
    email,
    message,
    website,
    company,
    honeypot: Boolean(website || company),
    errors,
    ok: errors.length === 0,
  };
}

/**
 * Normalize a CMS work record.
 * @param {unknown} input
 * @param {{ requireId?: boolean }} [opts]
 */
export function parseWorkBody(input, { requireId = false } = {}) {
  const raw = input && typeof input === "object" ? { ...input } : {};
  const errors = [];

  let id = raw.id;
  if (id == null || id === "") {
    if (requireId) errors.push("id");
    else id = undefined;
  } else if (typeof id === "number") {
    /* numeric ids stay numeric */
  } else {
    const asNum = Number(String(id).trim());
    if (
      String(id).trim() !== "" &&
      Number.isFinite(asNum) &&
      !String(id).includes(":") &&
      !Number.isNaN(asNum)
    ) {
      id = asNum;
    } else {
      id = String(id).trim();
      if (!id) errors.push("id");
    }
  }

  const name = String(raw.name ?? "").trim();
  if (!name) errors.push("name");

  /* Sources: "local" (own, self-hosted file) or "instagram". Legacy values fold into "local". */
  let channel = String(raw.channel ?? "").trim() || undefined;
  let source = String(raw.source ?? "").trim() || undefined;
  if (source && source !== "instagram") source = "local";
  if (!channel) channel = source === "instagram" ? "instagram" : "film";
  if (!source) source = channel === "instagram" ? "instagram" : "local";

  let aspect = raw.aspect;
  if (aspect != null && aspect !== "") {
    aspect = Number(aspect);
    if (!Number.isFinite(aspect) || aspect <= 0) {
      errors.push("aspect");
      aspect = undefined;
    }
  } else {
    aspect = undefined;
  }

  let sort = raw.sort;
  if (sort != null && sort !== "") {
    sort = Number(sort);
    if (!Number.isFinite(sort)) sort = undefined;
  } else {
    sort = undefined;
  }

  /* Film streamed from Vimeo or YouTube. /cms sends what was typed in its one
     box as `embed`: it decides both fields (a work streams from one service,
     and an empty box clears both). Without `embed` the stored fields stand. */
  let vimeo = vimeoRef(raw.vimeo);
  let youtube = youtubeId(raw.youtube);
  if (raw.embed !== undefined && raw.embed !== null) {
    ({ vimeo, youtube } = splitEmbed(raw.embed));
    if (String(raw.embed).trim() && !vimeo && !youtube) errors.push("embed");
  }

  /* More videos and photos shown under the main film (src/data/pieces.js).
     One that cannot be shown (a link that is neither Vimeo nor YouTube, an
     empty row) is an error rather than silently dropped. */
  let pieces;
  if (Array.isArray(raw.pieces)) {
    pieces = normalizePieces(raw.pieces);
    if (pieces.length !== Math.min(raw.pieces.length, MAX_PIECES)) errors.push("pieces");
    if (!pieces.length) pieces = undefined;
  }

  const work = {
    id,
    name,
    meta: String(raw.meta ?? "").trim() || undefined,
    img: raw.img ? String(raw.img).trim() : undefined,
    images: Array.isArray(raw.images)
      ? raw.images.map(String).filter(Boolean)
      : undefined,
    video: raw.video ? String(raw.video).trim() : undefined,
    /* Kept in short form (src/data/vimeo.js, src/data/youtube.js). An own
       `video` file takes precedence over both; YouTube over Vimeo. */
    vimeo: vimeo || undefined,
    youtube: youtube || undefined,
    pieces,
    /* Light clip for the grid (see src/data/preview.js) */
    preview: raw.preview ? String(raw.preview).trim() : undefined,
    source,
    channel,
    url: raw.url ? String(raw.url).trim() : undefined,
    caption:
      raw.caption != null && String(raw.caption).trim()
        ? String(raw.caption)
        : undefined,
    description:
      raw.description != null && String(raw.description).trim()
        ? String(raw.description)
        : undefined,
    aspect,
    type: raw.type ? String(raw.type).trim() : undefined,
    year:
      raw.year != null && String(raw.year).trim()
        ? String(raw.year).trim()
        : undefined,
    client:
      raw.client != null && String(raw.client).trim()
        ? String(raw.client).trim()
        : undefined,
    /* Free text, one credit per line: "Role: Name" */
    credits:
      raw.credits != null && String(raw.credits).trim()
        ? String(raw.credits).slice(0, 4000)
        : undefined,
    sort,
    published: raw.published === false || raw.published === "false" ? false : true,
  };

  /* Prefer caption from description if caption empty */
  if (!work.caption && work.description) {
    work.caption = work.description;
  }

  for (const key of Object.keys(work)) {
    if (work[key] === undefined) delete work[key];
  }

  return { work, errors, ok: errors.length === 0 };
}
