import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { cors } from "hono/cors";
import { contactRoutes } from "./routes/contact.js";
import { networkRoutes } from "./routes/network.js";
import { worksRoutes } from "./routes/works.js";
import { adminRoutes } from "./routes/admin.js";
import { shareRoutes } from "./routes/share.js";
import { panelRoutes, siteRoutes } from "./routes/panel.js";
import { UPLOADS_DIR } from "./config.js";

export function createApp() {
  const app = new Hono();

  app.use(
    "*",
    cors({
      origin: (origin) => origin || "*",
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: [
        "Content-Type",
        "Authorization",
        "X-Admin-Token",
      ],
    })
  );

  app.get("/api/health", (c) =>
    c.json({ ok: true, service: "recreo-api", ts: new Date().toISOString() })
  );

  app.route("/api/contact", contactRoutes);
  /* Public: sign-ups to the Recreo network (/network) */
  app.route("/api/network", networkRoutes);
  app.route("/api/works", worksRoutes);
  app.route("/api/admin", adminRoutes);
  /* Private panel: CRM, quotes, site texts (same password as the CMS) */
  app.route("/api/panel", panelRoutes);
  /* Public: the general texts of the site, as edited in the panel */
  app.route("/api/site", siteRoutes);
  /* Link previews for the apps that build a card from a pasted address */
  app.route("/share", shareRoutes);

  /* Uploaded media, from UPLOADS_DIR (which may be a mounted volume). On
     Vercel uploads live in Blob, at their own addresses. */
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    app.use(
      "/uploads/*",
      serveStatic({
        root: UPLOADS_DIR,
        rewriteRequestPath: (path) => path.replace(/^\/uploads/, ""),
      })
    );
  }

  app.notFound((c) => c.json({ ok: false, error: "Not found" }, 404));

  app.onError((err, c) => {
    console.error("[api]", err);
    return c.json({ ok: false, error: "Internal error" }, 500);
  });

  return app;
}
