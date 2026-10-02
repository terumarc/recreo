/**
 * Force re-seed works.json from static catalog.
 * Usage: node server/seed/run.js [--force]
 */
import { ensureSeeded } from "../lib/db.js";

const force = process.argv.includes("--force");
const result = await ensureSeeded({ force });
console.log(result);
