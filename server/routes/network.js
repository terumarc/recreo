import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { NETWORK_DIR } from "../config.js";
import { createRateLimiter } from "../lib/rate-limit.js";
import { sendNetworkAlert, sendNetworkWelcome } from "../lib/email.js";
import { parseNetworkBody } from "../lib/validate.js";
import { readRecords, writeRecord } from "../lib/store.js";

/**
 * POST /api/network — someone joins the Recreo network from /network.
 * Each sign-up is its own record (store.js collections); signing up again
 * with the same email updates that person's record instead of adding a
 * second one. The studio gets an email; the panel lists them under Red.
 */

const limiter = createRateLimiter({ windowMs: 10 * 60_000, max: 6 });

function clientKey(c) {
  const xf = c.req.header("x-forwarded-for");
  if (xf) return xf.split(",")[0].trim();
  return c.req.header("x-real-ip") || "local";
}

export const networkRoutes = new Hono();

networkRoutes.post("/", async (c) => {
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "Invalid JSON" }, 400);
  }

  const parsed = parseNetworkBody(body);
  if (parsed.honeypot) return c.json({ ok: true });
  if (!parsed.ok) {
    return c.json({ ok: false, error: "Validation failed", fields: parsed.errors }, 400);
  }

  const rl = limiter.check(clientKey(c));
  if (!rl.ok) {
    c.header("Retry-After", String(Math.ceil(rl.retryAfterMs / 1000) || 60));
    return c.json({ ok: false, error: "Too many requests" }, 429);
  }

  const now = new Date().toISOString();
  let previous = null;
  try {
    previous = (await readRecords(NETWORK_DIR)).find((r) => r.email === parsed.value.email) || null;
  } catch (err) {
    console.warn("[network] could not check for an earlier sign-up:", err?.message || err);
  }

  const record = {
    ...parsed.value,
    id: previous?.id || randomUUID(),
    createdAt: previous?.createdAt || now,
    updatedAt: now,
    estado: previous?.estado || "Nuevo",
    nota: previous?.nota || null,
    consent: { ...parsed.value.consent, at: now },
  };

  try {
    await writeRecord(NETWORK_DIR, record.id, record);
  } catch (err) {
    console.error("[network] persist failed:", err);
    return c.json({ ok: false, error: "Could not save" }, 500);
  }

  const [alert] = await Promise.all([
    sendNetworkAlert(record),
    previous ? Promise.resolve(null) : sendNetworkWelcome(record),
  ]);

  return c.json({ ok: true, updated: Boolean(previous), emailed: Boolean(alert.sent) });
});
