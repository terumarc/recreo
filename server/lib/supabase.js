import {
  SUPABASE_SCHEMA,
  SUPABASE_SERVICE_KEY,
  SUPABASE_URL,
} from "../config.js";

/**
 * Minimal client for Supabase's REST API (PostgREST), used only by the
 * private panel's routes (CRM, quotes, studio details). Runs on the server
 * with the secret key, so the tables keep RLS on with no public policies:
 * nobody can reach them from a browser.
 */

export class DbError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function dbConfigured() {
  return Boolean(SUPABASE_SERVICE_KEY);
}

function headers(extra = {}) {
  const h = {
    apikey: SUPABASE_SERVICE_KEY,
    "Accept-Profile": SUPABASE_SCHEMA,
    "Content-Profile": SUPABASE_SCHEMA,
    "Content-Type": "application/json",
    Accept: "application/json",
    ...extra,
  };
  /* Legacy service_role keys are JWTs and go in Authorization too; the newer
     sb_secret_… keys must only be sent as `apikey`. */
  if (SUPABASE_SERVICE_KEY.startsWith("eyJ")) {
    h.Authorization = `Bearer ${SUPABASE_SERVICE_KEY}`;
  }
  return h;
}

/**
 * @param {string} path  table + query string, e.g. "contactos?select=*"
 * @param {{ method?: string, body?: unknown, prefer?: string }} [opts]
 */
export async function db(path, { method = "GET", body, prefer } = {}) {
  if (!dbConfigured()) {
    throw new DbError(
      503,
      "La base de datos del panel no está conectada: falta SUPABASE_SERVICE_KEY en las variables de Vercel."
    );
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: headers(prefer ? { Prefer: prefer } : {}),
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const msg =
      (data && typeof data === "object" && (data.message || data.hint || data.details)) ||
      `Error de base de datos (${res.status})`;
    /* 23505 = unique violation (a company that is already in the CRM) */
    if (data && data.code === "23505") {
      throw new DbError(409, "Ya existe un registro con ese nombre.");
    }
    throw new DbError(res.status >= 500 ? 502 : 400, String(msg));
  }
  return data;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value) {
  return UUID_RE.test(String(value || ""));
}
