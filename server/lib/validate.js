import { vimeoRef } from "../../src/data/vimeo.js";
import { splitEmbed, youtubeId } from "../../src/data/youtube.js";
import { MAX_PIECES, normalizePieces } from "../../src/data/pieces.js";
import {
  NETWORK_ROLES,
  NETWORK_EXPERIENCE,
  NETWORK_CONSENT_VERSION,
} from "../../src/data/network.js";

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
    /* Optional, one service per line ("Direction", "Postproduction"…): the
       [Services] text of the caption over the film */
    services:
      raw.services != null && String(raw.services).trim()
        ? String(raw.services).slice(0, 1000)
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

/* ---------- /network sign-ups ---------- */

function text(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max + 1);
}

/** "vimeo.com/x" → "https://vimeo.com/x"; anything that is not a web address → "". */
function webUrl(value) {
  let s = String(value ?? "").trim();
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return "";
    return u.href.slice(0, 500);
  } catch {
    return "";
  }
}

/** "@name", "instagram.com/name/" or "name" → "name" */
function instagramHandle(value) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  const m = s.match(/instagram\.com\/([A-Za-z0-9._]+)/i);
  const handle = (m ? m[1] : s).replace(/^@/, "").replace(/\/+$/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(handle) ? handle.toLowerCase() : "";
}

/**
 * What arrives from the /network form. Required: name, email, city, main role,
 * a reel or portfolio link and the privacy consent. The rest is optional.
 * @param {unknown} body
 */
export function parseNetworkBody(body) {
  const raw = body && typeof body === "object" ? body : {};
  const errors = [];

  const name = text(raw.name, 120);
  const email = String(raw.email ?? "").trim().toLowerCase();
  const city = text(raw.city, 80);
  const role = String(raw.role ?? "");
  const rawReel = String(raw.reel ?? "").trim();
  const reel = webUrl(rawReel);
  const rawIg = String(raw.instagram ?? "").trim();
  const instagram = instagramHandle(rawIg);
  const phone = text(raw.phone, 30);
  const experience = String(raw.experience ?? "");
  const gear = text(raw.gear, 300);
  const travel = raw.travel === true || raw.travel === "yes" ? true : raw.travel === false || raw.travel === "no" ? false : null;
  const referral = text(raw.referral, 300);
  const note = String(raw.note ?? "").trim().slice(0, 2001);
  const consent = raw.consent === true || raw.consent === "on" || raw.consent === "true";
  const also = (Array.isArray(raw.also) ? raw.also : [])
    .map(String)
    .filter((r, i, all) => NETWORK_ROLES.includes(r) && r !== role && all.indexOf(r) === i)
    .slice(0, 6);

  if (name.length < 2 || name.length > 120) errors.push("name");
  if (!EMAIL_RE.test(email) || email.length > 200) errors.push("email");
  if (city.length < 2 || city.length > 80) errors.push("city");
  if (!NETWORK_ROLES.includes(role)) errors.push("role");
  if (!reel) errors.push("reel");
  if (rawIg && !instagram) errors.push("instagram");
  if (phone && !/^[+\d][\d\s().-]{5,29}$/.test(phone)) errors.push("phone");
  if (experience && !NETWORK_EXPERIENCE.includes(experience)) errors.push("experience");
  if (gear.length > 300) errors.push("gear");
  if (referral.length > 300) errors.push("referral");
  if (note.length > 2000) errors.push("note");
  if (!consent) errors.push("consent");

  const honeypot = Boolean(String(raw.website ?? "").trim() || String(raw.company ?? "").trim());

  return {
    ok: errors.length === 0,
    errors,
    honeypot,
    value: {
      name,
      email,
      city,
      role,
      also,
      experience: experience || null,
      reel,
      instagram: instagram || null,
      phone: phone || null,
      gear: gear || null,
      travel,
      referral: referral || null,
      note: note || null,
      consent: { accepted: true, version: NETWORK_CONSENT_VERSION },
      source: text(raw.source, 60) || null,
    },
  };
}
