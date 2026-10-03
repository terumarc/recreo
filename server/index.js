import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { join } from "node:path";
import { PORT, STORAGE_DIR, UPLOADS_DIR } from "./config.js";
import { ensureSeeded } from "./lib/db.js";
import { migrateWorks } from "./lib/migrate.js";

await ensureSeeded();
try {
  /* Covers still hot-linked from another site are copied into our own storage:
     public/works/ where this machine also serves the site, the uploads volume
     (served at /uploads/covers) on a host. */
  await migrateWorks(
    STORAGE_DIR
      ? { coverDir: join(UPLOADS_DIR, "covers"), coverUrl: "/uploads/covers" }
      : {}
  );
} catch (err) {
  console.warn("[migrate] skipped:", err?.message || err);
}

const app = createApp();

serve(
  {
    fetch: app.fetch,
    port: PORT,
  },
  (info) => {
    console.log(`[recreo-api] http://localhost:${info.port}`);
    console.log(
      `[recreo-api] contact · works · admin · cms media → /uploads`
    );
  }
);
