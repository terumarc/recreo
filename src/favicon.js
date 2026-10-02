import { brandColorAt } from "./brand-colors.js";

const SIZE = 64;
const HOLD_MS = 1000;

/**
 * Animated favicon — recreofriends silhouette fill cycles the brand palette
 * (red / blue / black / lime). Independent of the motto word color.
 */
export function initFavicon() {
  let link = document.getElementById("favicon");
  if (!link) {
    link = document.createElement("link");
    link.id = "favicon";
    link.rel = "icon";
    document.head.appendChild(link);
  }

  // Drop competing icon links so the browser cannot stick to a stale SVG.
  for (const el of document.querySelectorAll('link[rel="icon"]')) {
    if (el !== link) el.remove();
  }

  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const img = new Image();
  img.decoding = "async";
  // White+alpha mark used as destination-in mask
  img.src = "/favicon-mark.png";

  let ready = false;
  let killed = false;
  let index = 0;
  let timer = null;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const paint = (color) => {
    if (!ready || killed) return;
    if (!img.naturalWidth || !img.naturalHeight) return;

    ctx.clearRect(0, 0, SIZE, SIZE);
    const pad = SIZE * 0.06;
    const scale = Math.min(
      (SIZE - pad * 2) / img.naturalWidth,
      (SIZE - pad * 2) / img.naturalHeight
    );
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    const x = (SIZE - w) / 2;
    const y = (SIZE - h) / 2;

    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(img, x, y, w, h);
    ctx.globalCompositeOperation = "source-over";

    link.type = "image/png";
    link.href = canvas.toDataURL("image/png");
  };

  const schedule = () => {
    if (killed || reduce) return;
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      index += 1;
      paint(brandColorAt(index));
      schedule();
    }, HOLD_MS);
  };

  const start = () => {
    ready = true;
    paint(brandColorAt(0));
    schedule();
  };

  img.onload = start;
  img.onerror = () => {
    // Keep static SVG fallback if mark fails to load
    link.type = "image/svg+xml";
    link.href = "/favicon.svg";
  };

  if (img.complete && img.naturalWidth) start();

  return () => {
    killed = true;
    if (timer) window.clearTimeout(timer);
  };
}
