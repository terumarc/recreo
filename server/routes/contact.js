import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import {
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
} from "../config.js";
import { createRateLimiter } from "../lib/rate-limit.js";
import { sendContactEmail } from "../lib/email.js";
import { parseContactBody } from "../lib/validate.js";
import { loadContactsDb, saveContactsDb } from "../lib/db.js";

const limiter = createRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX,
});

function clientKey(c) {
  const xf = c.req.header("x-forwarded-for");
  if (xf) return xf.split(",")[0].trim();
  return c.req.header("x-real-ip") || "local";
}

export const contactRoutes = new Hono();

contactRoutes.post("/", async (c) => {
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "Invalid JSON" }, 400);
  }

  const parsed = parseContactBody(body);

  /* Honeypot: pretend success, do not store */
  if (parsed.honeypot) {
    return c.json({ ok: true });
  }

  if (!parsed.ok) {
    return c.json(
      { ok: false, error: "Validation failed", fields: parsed.errors },
      400
    );
  }

  const rl = limiter.check(clientKey(c));
  if (!rl.ok) {
    c.header(
      "Retry-After",
      String(Math.ceil(rl.retryAfterMs / 1000) || 60)
    );
    return c.json({ ok: false, error: "Too many requests" }, 429);
  }

  const submission = {
    id: randomUUID(),
    name: parsed.name,
    email: parsed.email,
    message: parsed.message,
    createdAt: new Date().toISOString(),
    ip: clientKey(c),
  };

  try {
    const db = await loadContactsDb();
    db.submissions.push(submission);
    if (db.submissions.length > 2000) {
      db.submissions = db.submissions.slice(-1500);
    }
    await saveContactsDb(db);
  } catch (err) {
    console.error("[contact] persist failed:", err);
    return c.json({ ok: false, error: "Could not save message" }, 500);
  }

  const mail = await sendContactEmail({
    name: parsed.name,
    email: parsed.email,
    message: parsed.message,
  });

  return c.json({
    ok: true,
    id: submission.id,
    emailed: Boolean(mail.sent),
  });
});
