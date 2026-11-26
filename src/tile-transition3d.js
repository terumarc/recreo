import "./tile-transition3d.css";
import gsap from "gsap";

/**
 * Tile ⇄ detail transition.
 *
 * A tile on the home grid is not a rectangle on screen: the grid is a dome, so
 * every tile is tilted and foreshortened. The "flyer" is a copy of the tile's
 * picture that starts exactly on that tilted shape (its four corners as the
 * browser draws them), straightens up as it travels, and lands exactly on the
 * detail's media box — and the same in reverse on close. Nothing pops at
 * either end because both ends are measured, not assumed.
 *
 * The flyer is a DOM element drawn at its final size and bent with a
 * `matrix3d` (a four-corner projective warp), so the picture is sharp when it
 * lands. A flat tile (the Works wheel hands one over) is just the simple case.
 */

/** Travel curve: a short gather, a swift middle, a long soft landing. */
export const EASE_LIFT = cubicBezier(0.5, 0, 0.1, 1);
/** Return curve: leaves at once, settles into the grid. */
export const EASE_RETURN = cubicBezier(0.55, 0, 0.15, 1);

/** Corner radius of a tile's picture on the grid (px, in the tile's own space). */
const TILE_RADIUS = 4;
/** Hovered tiles show their picture this much enlarged (see .tile:hover in style.css). */
const HOVER_ZOOM = 1.08;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const canHover = window.matchMedia("(hover: hover)");

let layer = null;
/** @type {{ el: HTMLElement, clip: HTMLElement, pic: HTMLElement, shadow: HTMLElement, w: number, h: number } | null} */
let flyer = null;
let probes = null;
let activeTweens = [];

/* ---------- Small maths ---------- */

/** CSS-style cubic-bezier as a GSAP ease function. */
function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t) => (3 * ax * t + 2 * bx) * t + cx;

  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i += 1) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-5) return sampleY(t);
      const d = slopeX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    /* Newton did not settle: bisect */
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 24; i += 1) {
      const v = sampleX(t);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sampleY(t);
  };
}

const lerp = (a, b, t) => a + (b - a) * t;

/** The four corners of a screen rect: top-left, top-right, bottom-right, bottom-left. */
export function rectQuad(rect) {
  const { top, left, width, height } = rect;
  return [
    { x: left, y: top },
    { x: left + width, y: top },
    { x: left + width, y: top + height },
    { x: left, y: top + height },
  ];
}

function lerpQuad(a, b, t) {
  return a.map((p, i) => ({ x: lerp(p.x, b[i].x, t), y: lerp(p.y, b[i].y, t) }));
}

function isUsableQuad(q) {
  if (!q || q.length !== 4) return false;
  if (!q.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return false;
  /* Signed area: a quad with (almost) no area, or seen from behind, cannot be flown */
  let area = 0;
  for (let i = 0; i < 4; i += 1) {
    const p = q[i];
    const n = q[(i + 1) % 4];
    area += p.x * n.y - n.x * p.y;
  }
  return area / 2 > 4;
}

/**
 * matrix3d that draws a w × h box (origin at its top-left) onto four screen
 * points — the projective map of a square onto a quadrilateral.
 */
function quadMatrix(w, h, q) {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const dy3 = p0.y - p1.y + p2.y - p3.y;
  const den = dx1 * dy2 - dx2 * dy1;

  let g = 0;
  let k = 0;
  if (Math.abs(den) > 1e-9) {
    g = (dx3 * dy2 - dx2 * dy3) / den;
    k = (dx1 * dy3 - dx3 * dy1) / den;
  }

  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + k * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + k * p3.y;

  const m = [
    a / w, d / w, 0, g / w,
    b / h, e / h, 0, k / h,
    0, 0, 1, 0,
    p0.x, p0.y, 0, 1,
  ];
  return `matrix3d(${m.map((v) => +v.toFixed(8)).join(",")})`;
}

/* ---------- Measuring a tile as it is drawn ---------- */

function mediaOf(tileEl) {
  return tileEl.querySelector(".tile__media") ?? tileEl;
}

/**
 * Four zero-size markers pinned to the corners of the tile's picture. Asking
 * the browser where they are gives the picture's real outline on screen,
 * whatever 3D the grid has put it through.
 */
function ensureProbes(tileEl) {
  if (probes?.tile === tileEl) return probes;
  removeProbes();
  const els = [0, 1, 2, 3].map(() => {
    const el = document.createElement("span");
    el.className = "tile-probe";
    el.setAttribute("aria-hidden", "true");
    tileEl.appendChild(el);
    return el;
  });
  probes = { tile: tileEl, els };
  return probes;
}

function removeProbes() {
  probes?.els.forEach((el) => el.remove());
  probes = null;
}

/** Outline of the tile's picture on screen right now (tl, tr, br, bl). */
export function measureTile(tileEl) {
  const media = mediaOf(tileEl);
  const flat = rectQuad(media.getBoundingClientRect());
  if (media === tileEl) return flat;

  const { els } = ensureProbes(tileEl);
  const x = media.offsetLeft;
  const y = media.offsetTop;
  const w = media.offsetWidth;
  const h = media.offsetHeight;
  const at = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  const quad = els.map((el, i) => {
    el.style.left = `${at[i][0]}px`;
    el.style.top = `${at[i][1]}px`;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top };
  });
  return isUsableQuad(quad) ? quad : flat;
}

/* ---------- The flyer ---------- */

function ensureLayer() {
  if (layer) return layer;
  layer = document.createElement("div");
  layer.className = "tile-transition3d";
  layer.setAttribute("aria-hidden", "true");
  document.body.appendChild(layer);
  return layer;
}

/**
 * What the tile is showing right now: a playing film's current frame if there
 * is one, otherwise its cover. A tile that stands in for another element (the
 * Works wheel hands over a stand-in) names it in `tileEl.flyerSource`.
 */
function pictureSource(tileEl) {
  const scope = tileEl.flyerSource?.isConnected ? tileEl.flyerSource : mediaOf(tileEl);

  const video = scope.querySelector("video");
  if (video && video.readyState >= 2 && video.videoWidth) {
    return { el: video, w: video.videoWidth, h: video.videoHeight };
  }

  const img = scope.querySelector("img.is-active") || scope.querySelector("img");
  if (!img) return null;
  if (img.complete && img.naturalWidth) {
    return { el: img, w: img.naturalWidth, h: img.naturalHeight };
  }
  /* Not decoded yet (its src was only just set): the same picture is usually
     already on the page */
  const src = img.currentSrc || img.src;
  const twin =
    src &&
    [...document.images].find(
      (other) =>
        other !== img &&
        (other.currentSrc || other.src) === src &&
        other.complete &&
        other.naturalWidth
    );
  return twin ? { el: twin, w: twin.naturalWidth, h: twin.naturalHeight } : null;
}

/** Paint that picture, cropped as the tile crops it (object-fit: cover). */
function paintPicture(canvas, tileEl, w, h) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext("2d");
  const source = pictureSource(tileEl);
  if (!ctx || !source) return;

  const boxAr = w / h;
  const srcAr = source.w / source.h;
  let sw = source.w;
  let sh = source.h;
  if (srcAr > boxAr) sw = sh * boxAr;
  else sh = sw / boxAr;
  const sx = (source.w - sw) / 2;
  const sy = (source.h - sh) / 2;
  try {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source.el, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  } catch {
    /* A broken picture just leaves the plain card */
  }
}

function applyQuad(quad) {
  if (!flyer) return;
  flyer.quad = quad;
  flyer.el.style.transform = quadMatrix(flyer.w, flyer.h, quad);
}

function killActiveTweens() {
  activeTweens.forEach((t) => t.kill());
  activeTweens = [];
}

function trackTween(tween) {
  activeTweens.push(tween);
  return tween;
}

/**
 * Put a copy of the tile's picture on screen, drawn at the size it will have in
 * the detail (`rect`) and bent onto `quad`.
 *
 * @param {HTMLElement} tileEl
 * @param {{ width: number, height: number }} rect size of the detail's media box
 * @param {{x: number, y: number}[]} quad where it stands now (tl, tr, br, bl)
 */
export function mount(tileEl, rect, quad) {
  if (reducedMotion.matches) return false;
  ensureLayer();
  killActiveTweens();
  layer.textContent = "";

  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);

  const el = document.createElement("div");
  el.className = "tile-flyer";
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;

  const shadow = document.createElement("div");
  shadow.className = "tile-flyer__shadow";
  const clip = document.createElement("div");
  clip.className = "tile-flyer__clip";
  /* A film playing in the tile flies as itself, still playing, so nothing
     freezes on the way; it stays until the detail's player takes over
     (patio.js leaves a flown film alone). Otherwise a painted copy. */
  const source = pictureSource(tileEl);
  let pic;
  let live = false;
  if (source?.el instanceof HTMLVideoElement && source.el.closest(".tile") === tileEl) {
    pic = source.el;
    pic.dataset.flown = "1";
    pic.classList.add("tile-flyer__pic", "tile-flyer__pic--live");
    live = true;
  } else {
    pic = document.createElement("canvas");
    pic.className = "tile-flyer__pic";
    paintPicture(pic, tileEl, w, h);
  }

  clip.appendChild(pic);
  if (live) pic.play?.().catch(() => {});
  el.append(shadow, clip);
  layer.appendChild(el);

  flyer = { el, clip, pic, shadow, w, h, quad: null, tile: tileEl, live };
  applyQuad(quad);
  layer.style.visibility = "visible";
  return true;
}

/**
 * Scale of the tile's picture on the grid against its size in the detail —
 * what turns a radius on the tile into the same radius on the flyer.
 */
function tileScale(tileEl) {
  if (!flyer) return 1;
  const media = mediaOf(tileEl);
  return flyer.w / Math.max(1, media.offsetWidth || media.getBoundingClientRect().width);
}

/**
 * Fly between two outlines.
 *
 * @param {object} opts
 * @param {{x:number,y:number}[]} opts.from
 * @param {{x:number,y:number}[] | (() => {x:number,y:number}[])} opts.to a quad, or a function
 *   measured every frame (the tile may still be settling)
 * @param {boolean} [opts.toTile] true when flying back to the grid
 * @param {number} [opts.detailRadius] corner radius of the detail's media box (px)
 * @returns {gsap.core.Tween | null}
 */
export function fly({
  from,
  to,
  toTile = false,
  detailRadius = 6,
  duration = 1,
  ease = EASE_LIFT,
  onUpdate,
} = {}) {
  if (!flyer) return null;
  const { tile, clip, pic, shadow } = flyer;

  const tileRadius = TILE_RADIUS * tileScale(tile);
  const hovered = canHover.matches && tile.matches(":hover");
  const tileZoom = hovered ? HOVER_ZOOM : 1;

  const flat = detailRadius === 0;
  if (flat) {
    clip.style.borderRadius = "0px";
    shadow.style.display = "none";
  }

  const state = { t: 0 };
  const draw = () => {
    if (!flyer) return;
    const p = ease(state.t);
    const target = typeof to === "function" ? to() : to;
    applyQuad(lerpQuad(from, target, p));

    /* 0 on the grid … 1 in the detail */
    const lift = toTile ? 1 - p : p;
    /* A full-screen film has square corners and no lift: then the picture is
       only moved, never repainted, so the flight stays on the compositor */
    if (!flat) {
      const radius = lerp(tileRadius, detailRadius, lift);
      clip.style.borderRadius = shadow.style.borderRadius = `${radius.toFixed(2)}px`;
      shadow.style.opacity = lift.toFixed(3);
    }
    if (tileZoom !== 1) pic.style.transform = `scale(${lerp(tileZoom, 1, lift).toFixed(4)})`;
    onUpdate?.(p);
  };
  draw();

  return trackTween(gsap.to(state, { t: 1, duration, ease: "none", onUpdate: draw }));
}

/** The flyer has landed: let it go. */
export function fadeOut({ duration = 0.16, onComplete } = {}) {
  if (!flyer) {
    onComplete?.();
    return null;
  }
  return trackTween(
    gsap.to(flyer.el, {
      opacity: 0,
      duration,
      ease: "expo.out",
      onComplete: () => {
        hide();
        onComplete?.();
      },
    })
  );
}

/** Is the flyer a film that is still playing? */
export function isLive() {
  return Boolean(flyer?.live);
}

/** Remove the flyer at once. */
export function hide() {
  killActiveTweens();
  if (flyer?.live) {
    const video = flyer.pic;
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
  if (layer) {
    layer.textContent = "";
    layer.style.visibility = "hidden";
  }
  flyer = null;
  removeProbes();
}

export function killTransition() {
  hide();
}

export function isTransitionEnabled() {
  return !reducedMotion.matches;
}
