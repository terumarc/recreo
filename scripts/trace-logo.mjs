/**
 * One-time build script: vectorize src/assets/logo.png into src/assets/logo.svg.
 *
 * The PNG is a black handwritten "R." mark (transparent/white background).
 * Potrace gives us a single smooth path where enclosed counters (like the
 * hole in the R's loop) are even-odd subpaths — exactly what Three.js
 * SVGLoader.createShapes() needs to punch holes in the extrusion.
 *
 * Run:  node scripts/trace-logo.mjs
 * The resulting SVG is committed; potrace stays a devDependency only.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import potrace from "potrace";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcPng = path.join(root, "src", "assets", "logo.png");
const outSvg = path.join(root, "src", "assets", "logo.svg");

potrace.trace(
  srcPng,
  {
    threshold: 128,
    turdSize: 4, // drop stray speckles
    optTolerance: 0.2,
    alphaMax: 1,
    color: "#000000",
    background: "transparent",
  },
  (err, svg) => {
    if (err) {
      console.error(err);
      process.exit(1);
    }
    fs.writeFileSync(outSvg, svg, "utf8");
    const subpaths = (svg.match(/M/g) || []).length;
    console.log(`logo.svg written (${subpaths} subpath(s))`);
  }
);
