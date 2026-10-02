import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { PORT, STORAGE_DIR } from "./config.js";
import { ensureSeeded } from "./lib/db.js";
import { migrateWorks } from "./lib/migrate.js";

await ensureSeeded();
try {
  /* Copying covers into public/ only helps where this machine also serves the site */
  await migrateWorks({ copyCovers: !STORAGE_DIR });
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
