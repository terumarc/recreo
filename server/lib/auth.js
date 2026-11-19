import { createHash, timingSafeEqual } from "node:crypto";
import { ADMIN_OPEN, ADMIN_TOKEN } from "../config.js";

/* The CMS is reachable from the internet once deployed: after a few wrong
   tokens from one address, that address is refused (right token or not) until
   the window has passed. */
const FAILED_WINDOW_MS = 15 * 60_000;
const FAILED_MAX = 10;
/** @type {Map<string, number[]>} address → times of recent wrong tokens */
const failures = new Map();

function recentFailures(key, now = Date.now()) {
  const list = (failures.get(key) || []).filter((t) => now - t < FAILED_WINDOW_MS);
  if (list.length) failures.set(key, list);
  else failures.delete(key);
  return list;
}

function clientKey(c) {
  const xf = c.req.header("x-forwarded-for");
  if (xf) return xf.split(",")[0].trim();
  return c.req.header("x-real-ip") || "local";
}

/** Compare without leaking how many leading characters matched. */
function sameToken(given, expected) {
  const a = createHash("sha256").update(String(given)).digest();
  const b = createHash("sha256").update(String(expected)).digest();
  return timingSafeEqual(a, b);
}

/**
 * Require Authorization: Bearer <ADMIN_TOKEN> or X-Admin-Token — unless the
 * CMS is open (ADMIN_OPEN, see config.js), in which case everyone is let in.
 * @param {import("hono").Context} c
 * @returns {Response | null}
 */
export function requireAdmin(c) {
  if (ADMIN_OPEN) return null;

  if (!ADMIN_TOKEN) {
    return c.json(
      {
        ok: false,
        error: "Admin disabled — set ADMIN_TOKEN in .env",
      },
      503
    );
  }

  const header = c.req.header("authorization") || "";
  const bearer = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const alt = c.req.header("x-admin-token")?.trim();
  const token = bearer || alt || "";

  /* No password at all = the panel or the CMS checking whether it is locked:
     answer "locked" without counting it as a wrong guess. */
  if (!token) return c.json({ ok: false, error: "Unauthorized" }, 401);

  const key = clientKey(c);
  const failed = recentFailures(key);
  if (failed.length >= FAILED_MAX) {
    const wait = FAILED_WINDOW_MS - (Date.now() - failed[0]);
    c.header("Retry-After", String(Math.max(1, Math.ceil(wait / 1000))));
    return c.json({ ok: false, error: "Too many attempts — try again later" }, 429);
  }

  if (!sameToken(token, ADMIN_TOKEN)) {
    failures.set(key, [...failed, Date.now()]);
    return c.json({ ok: false, error: "Unauthorized" }, 401);
  }

  return null;
}
