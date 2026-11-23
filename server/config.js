import { config as loadEnv } from "dotenv";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

loadEnv({ path: join(root, ".env") });

export const ROOT = root;

/**
 * Where the API keeps what it writes (works.json, contacts.json, uploaded media).
 * Locally: server/data + server/uploads. On a host, set STORAGE_DIR to a
 * persistent disk (e.g. the mount path of a volume) so nothing is lost on redeploy.
 */
export const STORAGE_DIR = process.env.STORAGE_DIR
  ? resolve(process.env.STORAGE_DIR)
  : "";
export const DATA_DIR = join(STORAGE_DIR || __dirname, "data");
export const UPLOADS_DIR = join(STORAGE_DIR || __dirname, "uploads");
export const PUBLIC_DIR = join(root, "public");
export const WORKS_FILE = join(DATA_DIR, "works.json");
export const CONTACTS_FILE = join(DATA_DIR, "contacts.json");
/** Sign-ups from /network, one document per person (see store.js collections). */
export const NETWORK_DIR = join(DATA_DIR, "network");
/** General texts of the public site, edited from the panel (Textos). */
export const SITE_FILE = join(DATA_DIR, "site.json");

export const PORT = Number(process.env.PORT || 8787);
export const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
/**
 * The CMS opens without a password (the studio's choice): anyone who reaches
 * /cms can edit the catalogue. To lock it again, set ADMIN_OPEN=false and an
 * ADMIN_TOKEN on the API host.
 */
export const ADMIN_OPEN = process.env.ADMIN_OPEN !== "false";
export const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
export const CONTACT_TO = process.env.CONTACT_TO || "hello.recreo@gmail.com";
export const CONTACT_FROM =
  process.env.CONTACT_FROM || "Recreo <onboarding@resend.dev>";

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX = 5;

/** Largest single upload accepted by the CMS (videos are streamed to disk). */
export const MAX_UPLOAD_BYTES =
  Number(process.env.MAX_UPLOAD_MB || 8192) * 1024 * 1024;

/**
 * Private panel: CRM and quotes live in Supabase (schema `recreo` of the
 * studio's project). The server talks to it with the secret key, which only
 * ever lives in the API host's variables — never in the browser or the repo.
 */
export const SUPABASE_URL = (
  process.env.SUPABASE_URL || "https://tqbagczpvjnpvwmxjwdx.supabase.co"
).replace(/\/+$/, "");
export const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || "";
export const SUPABASE_SCHEMA = process.env.SUPABASE_SCHEMA || "recreo";
