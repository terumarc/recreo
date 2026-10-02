import { Hono } from "hono";
import { findWork, loadWorksDb, publicWorks } from "../lib/db.js";

export const worksRoutes = new Hono();

worksRoutes.get("/", async (c) => {
  const channel = c.req.query("channel") || "all";
  const db = await loadWorksDb();
  const works = publicWorks(db.works, { channel });
  return c.json({
    ok: true,
    works,
    updatedAt: db.updatedAt,
    count: works.length,
  });
});

worksRoutes.get("/:id", async (c) => {
  const db = await loadWorksDb();
  const work = findWork(db.works, c.req.param("id"));
  if (!work || work.published === false) {
    return c.json({ ok: false, error: "Not found" }, 404);
  }
  return c.json({ ok: true, work });
});
