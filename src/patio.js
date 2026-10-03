import gsap from "gsap";
import { initDetail, openDetail, isDetailOpen } from "./detail.js";
import { isAboutOpen } from "./about.js";
import { isWorksOpen } from "./works.js";
import {
  getCatalog,
  ASPECT,
  orientationFromAspect,
} from "./data/works-api.js";
import { COVER_PLACEHOLDER, guardBrokenCovers } from "./data/cover.js";
import { previewOf } from "./data/preview.js";
import "./patio-live.css";

/**
 * "El patio" — infinite draggable 3D grid (phantom.land-style).
 * The tiles live on a virtual plane that wraps around on both axes and
 * is projected onto a sphere: tiles bulge toward the camera at the
 * viewport center and curve away toward the edges (fisheye), while the
 * whole world tilts in 3D according to the pan velocity.
 */

/* Live tiles: the tile under the pointer plays its film (muted) in place */
/** How long the pointer must rest on a tile before its film starts (ms). */
const PREVIEW_DWELL_MS = 160;
/** The grid drifts under a still pointer, so the tile under it is re-checked every N frames. */
const PREVIEW_CHECK_FRAMES = 8;

const CAROUSEL_INTERVAL_MS = 2800;
const CAROUSEL_FADE = 0.85;

const COLS = 16;
const ROWS = 12;
/** Default cinematic landscape (film). Portrait reels use ASPECT.portrait. */
const ASPECT_LANDSCAPE = ASPECT.landscape;
const ASPECT_PORTRAIT = ASPECT.portrait;
const ASPECT_MIN = 0.45;
const ASPECT_MAX = 2.4;
const TILE_FILL = 0.92; // fraction of cell — room for mixed portrait/landscape
const DEFAULT_ZOOM = 1.18;

function clampAspect(ratio) {
  return gsap.utils.clamp(ASPECT_MIN, ASPECT_MAX, ratio);
}

/** width/height — portrait < 1, landscape > 1, square ≈ 1 */
function resolveAspect(p) {
  if (typeof p.aspect === "number" && p.aspect > 0) return clampAspect(p.aspect);
  if (p.source === "instagram" && (p.type === "reel" || p.type === "carousel")) {
    return ASPECT_PORTRAIT;
  }
  return ASPECT_LANDSCAPE;
}

/** Fit a tile of given aspect into a grid cell (max size, centered). */
function fitTileInCell(cellW, cellH, ratio, fill = TILE_FILL) {
  const maxW = cellW * fill;
  const maxH = cellH * fill;
  let w = maxW;
  let h = w / ratio;
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  return { w, h };
}

function applyOrientationClass(el, ratio) {
  const orient = orientationFromAspect(ratio);
  el.dataset.aspect = String(ratio);
  el.dataset.orientation = orient;
  el.classList.remove("tile--portrait", "tile--landscape", "tile--square");
  el.classList.add(`tile--${orient}`);
}

/** @param {ReturnType<typeof getCatalog>} arr */
function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function cellIndex(col, row, cols, rows) {
  const c = ((col % cols) + cols) % cols;
  const r = ((row % rows) + rows) % rows;
  return r * cols + c;
}

/** True if any orthogonal/diagonal neighbor (incl. wrap) shares the same project id. */
function hasAdjacentDuplicates(grid, cols, rows) {
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const id = grid[i].id;
      const offsets = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ];
      for (const [dc, dr] of offsets) {
        const j = cellIndex(col + dc, row + dr, cols, rows);
        if (j !== i && grid[j].id === id) return true;
      }
    }
  }
  return false;
}

function swapWouldViolate(grid, a, b, cols, rows) {
  [grid[a], grid[b]] = [grid[b], grid[a]];
  const ok = !hasAdjacentDuplicates(grid, cols, rows);
  [grid[a], grid[b]] = [grid[b], grid[a]];
  return !ok;
}

function repairAdjacentDuplicates(grid, cols, rows) {
  const total = cols * rows;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const id = grid[i].id;
      const offsets = [
        [1, 0],
        [0, 1],
        [1, 1],
        [-1, 1],
      ];
      for (const [dc, dr] of offsets) {
        const j = cellIndex(col + dc, row + dr, cols, rows);
        if (j === i || grid[j].id !== id) continue;
        for (let attempt = 0; attempt < 24; attempt++) {
          const k = Math.floor(Math.random() * total);
          if (k === i || k === j || grid[k].id === id) continue;
          if (swapWouldViolate(grid, i, k, cols, rows)) continue;
          [grid[i], grid[k]] = [grid[k], grid[i]];
          break;
        }
      }
    }
  }
}

/**
 * Build a shuffled grid layout: projects never sit orthogonally/diagonally
 * next to the same id (wrap-aware torus).
 */
function buildGridLayout(cols, rows) {
  const total = cols * rows;
  const catalog = getCatalog();
  const pool = [];

  for (const project of catalog) {
    for (let n = 0; n < 2; n++) pool.push(project);
  }

  while (pool.length < total) {
    pool.push(catalog[Math.floor(Math.random() * catalog.length)]);
  }
  pool.length = total;

  for (let attempt = 0; attempt < 100; attempt++) {
    shuffleInPlace(pool);
    repairAdjacentDuplicates(pool, cols, rows);
    if (!hasAdjacentDuplicates(pool, cols, rows)) return pool;
  }

  // Fallback: greedy placement if shuffle+repair did not converge.
  const grid = new Array(total);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const forbidden = new Set();
      const neighbors = [
        [col - 1, row],
        [col, row - 1],
        [col - 1, row - 1],
        [col + 1, row - 1],
      ];
      for (const [c, r] of neighbors) {
        if (c < 0 || r < 0) continue;
        forbidden.add(grid[cellIndex(c, r, cols, rows)]?.id);
      }
      if (col === cols - 1) forbidden.add(grid[cellIndex(0, row, cols, rows)]?.id);

      let candidates = shuffleInPlace(pool.filter((p) => !forbidden.has(p.id)));
      if (!candidates.length) {
        candidates = shuffleInPlace(catalog.filter((p) => !forbidden.has(p.id)));
      }
      if (!candidates.length) candidates = catalog;

      grid[i] = candidates[Math.floor(Math.random() * candidates.length)];
    }
  }

  return grid;
}

function escapeAttr(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Remote covers need CORS so the WebGL tile capture stays untainted; own files don't. */
function crossOriginAttr(src) {
  return /^https?:\/\//i.test(src) ? ' crossorigin="anonymous"' : "";
}

function tileMediaHTML(p) {
  const imgs = p.images?.length ? p.images : [p.img || COVER_PLACEHOLDER];
  const isCarousel = imgs.length > 1;
  const alt = p.name
    ? `Fotograma del proyecto ${p.name}`
    : "Trabajo Recreo Studios";
  const mediaClass = isCarousel ? "tile__media tile__media--carousel" : "tile__media";
  const imgTags = imgs
    .map(
      (src, i) =>
        `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" draggable="false" loading="${i === 0 ? "eager" : "lazy"}" decoding="async"${crossOriginAttr(src)} class="${i === 0 ? "is-active" : ""}" />`,
    )
    .join("");
  return `<div class="${mediaClass}">${imgTags}</div>`;
}

/** Creates the tile DOM synchronously (before the custom cursor binds [data-cursor]). */
export function buildPatio() {
  const plane = document.querySelector(".patio__plane");
  if (!plane) return;

  const layout = buildGridLayout(COLS, ROWS);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < COLS * ROWS; i++) {
    const p = layout[i];
    const tile = document.createElement("article");
    tile.className = "tile";
    tile.dataset.cursor = "Ver";
    tile.dataset.name = p.name || "";
    tile.dataset.meta = p.meta || "";
    const aspect = resolveAspect(p);
    applyOrientationClass(tile, aspect);
    tile.dataset.workId = String(p.id ?? "");
    if (p.caption) tile.dataset.caption = p.caption;
    if (p.video) tile.dataset.video = p.video;
    /* The grid plays the light clip when the work has one (see data/preview.js) */
    const preview = p.video ? previewOf(p) : "";
    if (preview) tile.dataset.preview = preview;
    if (p.source === "instagram") {
      tile.dataset.source = "instagram";
      tile.dataset.instagramUrl = p.url || "";
    } else if (p.url) {
      tile.dataset.url = p.url;
    }
    tile.innerHTML = tileMediaHTML(p);
    const media = tile.querySelector(".tile__media");
    if (media) media.style.aspectRatio = `${aspect}`;
    frag.appendChild(tile);
  }
  plane.appendChild(frag);

  /* Missing cover file → neutral placeholder instead of a broken image. */
  guardBrokenCovers(plane);
}

/**
 * Auto-rotate multi-image tiles (Instagram carousels). Same cell, crossfade.
 * Pauses on hover. Returns a disposer for HMR / re-init.
 */
function initTileCarousels(tileEls, reduced) {
  if (reduced) return () => {};
  const disposers = [];

  tileEls.forEach((el) => {
    const media = el.querySelector(".tile__media--carousel");
    if (!media) return;
    const imgs = Array.from(media.querySelectorAll("img"));
    if (imgs.length < 2) return;

    gsap.set(imgs, { opacity: 0 });
    gsap.set(imgs[0], { opacity: 1 });
    let index = 0;
    let paused = false;
    let timer = null;

    const advance = () => {
      if (paused) return;
      const next = (index + 1) % imgs.length;
      gsap.to(imgs[index], { opacity: 0, duration: CAROUSEL_FADE, ease: "power2.inOut", overwrite: "auto" });
      gsap.to(imgs[next], { opacity: 1, duration: CAROUSEL_FADE, ease: "power2.inOut", overwrite: "auto" });
      imgs[index].classList.remove("is-active");
      imgs[next].classList.add("is-active");
      index = next;
    };

    const start = () => {
      if (timer) return;
      timer = window.setInterval(advance, CAROUSEL_INTERVAL_MS);
    };
    const stop = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    const onEnter = () => {
      paused = true;
      stop();
    };
    const onLeave = () => {
      paused = false;
      start();
    };

    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    // Stagger start so neighboring carousels don't sync.
    const delay = window.setTimeout(start, Math.random() * CAROUSEL_INTERVAL_MS);

    disposers.push(() => {
      clearTimeout(delay);
      stop();
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      gsap.killTweensOf(imgs);
    });
  });

  return () => disposers.forEach((d) => d());
}

/**
 * Boots the grid. Returns a paused entrance timeline (or null when
 * `reduced` is true) so the caller can play it on first load.
 */
export function initPatio(reduced = false) {
  const patio = document.querySelector(".patio");
  const viewport = document.querySelector(".patio__viewport");
  const zoomEl = document.querySelector(".patio__zoom");
  const world = document.querySelector(".patio__world");
  const els = gsap.utils.toArray(".patio__plane .tile");
  if (!patio || !viewport || !zoomEl || !world || !els.length) return null;

  // Allow HMR / re-init without stale listeners blocking wheel or click.
  patio._patioDispose?.();

  let gridPaused = false;
  let frozenTileEl = null;
  const disposeCarousels = initTileCarousels(els, reduced);
  initDetail({
    onOpen: (tileEl) => {
      frozenTileEl = tileEl;
      gridPaused = true;
      patio.classList.add("patio--dimmed");
      /* The detail has already taken the frame it flies with */
      stopPreview(true);
    },
    onClose: () => {
      frozenTileEl = null;
      gridPaused = false;
      patio.classList.remove("patio--dimmed");
    },
  });

  const tiles = els.map((el, i) => ({
    el,
    i,
    col: i % COLS,
    row: Math.floor(i / COLS),
    aspect: clampAspect(parseFloat(el.dataset.aspect) || ASPECT_LANDSCAPE),
    baseX: 0,
    baseY: 0,
    w: 0,
    h: 0,
    setX: gsap.quickSetter(el, "x", "px"),
    setY: gsap.quickSetter(el, "y", "px"),
    setZ: gsap.quickSetter(el, "z", "px"),
    setRX: gsap.quickSetter(el, "rotationX", "deg"),
    setRY: gsap.quickSetter(el, "rotationY", "deg"),
    setScale: gsap.quickSetter(el, "scale"),
    setAlpha: gsap.quickSetter(el, "opacity"),
    scale: 1,
  }));

  /* ---- layout: uniform cells, mixed tile aspects (portrait / square / landscape) ---- */
  let wrapX = gsap.utils.wrap(0, 1);
  let wrapY = gsap.utils.wrap(0, 1);
  let vw = window.innerWidth;
  let vh = window.innerHeight;
  let cellW = 260;
  let cellH = 280;

  function sizeTile(t) {
    const { w, h } = fitTileInCell(cellW, cellH, t.aspect);
    t.el.style.width = `${w}px`;
    const media = t.el.querySelector(".tile__media");
    if (media) media.style.aspectRatio = `${t.aspect}`;
    applyOrientationClass(t.el, t.aspect);
    t.w = w;
    t.h = h;
    t.baseX = t.col * cellW + (cellW - w) / 2;
    t.baseY = t.row * cellH + (cellH - h) / 2;
  }

  function layout() {
    vw = window.innerWidth;
    vh = patio.clientHeight || window.innerHeight;
    // Slightly taller cells so 9:16 portraits keep presence without letterboxing.
    cellW = Math.max(vw * 0.32, 240);
    cellH = Math.max(vh * 0.42, 280);

    // The wrap range spans the whole plane; 1.5 cells of headroom on the
    // leading edge so tiles never pop in/out inside the viewport.
    wrapX = gsap.utils.wrap(-cellW * 1.5, COLS * cellW - cellW * 1.5);
    wrapY = gsap.utils.wrap(-cellH * 1.5, ROWS * cellH - cellH * 1.5);

    tiles.forEach(sizeTile);
  }
  layout();

  /* Refine aspect from natural image size once decoded (carousels: lead frame). */
  tiles.forEach((t) => {
    const img =
      t.el.querySelector(".tile__media img.is-active") ||
      t.el.querySelector(".tile__media img");
    if (!img) return;
    const applyFromImg = () => {
      if (!img.naturalWidth || !img.naturalHeight) return;
      const next = clampAspect(img.naturalWidth / img.naturalHeight);
      if (Math.abs(next - t.aspect) < 0.02) return;
      t.aspect = next;
      sizeTile(t);
    };
    if (img.complete) applyFromImg();
    else img.addEventListener("load", applyFromImg, { once: true });
  });

  const ac = new AbortController();
  const { signal } = ac;
  window.addEventListener("resize", layout, { signal });

  /* ---- render loop: lerped pan + velocity-driven 3D tilt ---- */
  const pos = { x: 0, y: 0 };
  const target = { x: 0, y: 0 };
  const tilt = { x: 0, y: 0 };
  let dragging = false;
  // Wheel/pinch zoom on the plane: 1 = normal, up to ZOOM_MAX, always
  // returns to >= 1 so the wrap headroom never becomes visible.
  const ZOOM_MAX = 1.75;
  let zoom = DEFAULT_ZOOM;
  let zoomTarget = DEFAULT_ZOOM;
  let dragScale = 1;
  let dragScaleTarget = 1;
  // Apply zoom via inline transform — avoids GSAP scale quickSetter fighting rotation setters.
  function applyZoomScale(s) {
    zoomEl.style.transform = Math.abs(s - 1) < 0.0005 ? "" : `scale(${s})`;
  }
  // The entrance timeline owns tile opacity while it plays; the fisheye
  // falloff takes over (lerped, no jump) once it finishes.
  let entranceDone = reduced;
  tiles.forEach((t) => (t.alpha = 1));

  const setRotX = gsap.quickSetter(world, "rotationX", "deg");
  const setRotY = gsap.quickSetter(world, "rotationY", "deg");

  let frame = 0;

  function render() {
    // Slow diagonal drift while idle keeps the grid alive
    if (!dragging && !gridPaused && !reduced) {
      target.x -= 0.28;
      target.y -= 0.14;
    }

    const prevX = pos.x;
    const prevY = pos.y;
    pos.x += (target.x - pos.x) * 0.09;
    pos.y += (target.y - pos.y) * 0.09;
    const vx = pos.x - prevX;
    const vy = pos.y - prevY;

    // Fisheye: project each tile onto a sphere. Center of the viewport
    // bulges toward the camera; edges recede and rotate tangent to the
    // sphere surface, so the plane reads as a curved dome.
    const cx = vw / 2;
    const cy = vh / 2;
    const BULGE = Math.min(vw, vh) * 0.78;
    const TILE_ROT = 46;
    const CORNER_SCALE = 0.17; // 1.08 at center → ~1.45 at corners (d2 ≈ 2.2)


    for (const t of tiles) {
      if (frozenTileEl && t.el === frozenTileEl) continue;

      const x = wrapX(t.baseX + pos.x);
      const y = wrapY(t.baseY + pos.y);
      const nx = (x + t.w / 2 - cx) / cx;
      const ny = (y + t.h / 2 - cy) / cy;
      const d2 = Math.min(nx * nx + ny * ny, 2.4);

      t.setX(x);
      t.setY(y);
      // Strong fisheye bowl — center recedes, edges wrap toward the lens.
      t._z = -BULGE * (0.82 - d2 * 1.14) - BULGE * 0.12;
      t.setZ(t._z);
      t.setRY(-nx * TILE_ROT * (1 + d2 * 0.08));
      t.setRX(ny * TILE_ROT * (1 + d2 * 0.08));

      if (entranceDone) {
        const targetAlpha = gsap.utils.clamp(0.58, 1, 0.62 + d2 * 0.42);
        t.alpha += (targetAlpha - t.alpha) * 0.1;
        t.setAlpha(t.alpha);

        const targetScale = 1.08 + d2 * CORNER_SCALE;
        t.scale += (targetScale - t.scale) * 0.12;
        t.setScale(t.scale);
      }

      t._d2 = d2;
    }

    if (!reduced) {
      tilt.x += (gsap.utils.clamp(-8, 8, vy * 0.22) - tilt.x) * 0.075;
      tilt.y += (gsap.utils.clamp(-8, 8, -vx * 0.22) - tilt.y) * 0.075;
      setRotX(tilt.x);
      setRotY(tilt.y);
    }

    zoom += (zoomTarget - zoom) * 0.12;
    dragScale += (dragScaleTarget - dragScale) * 0.1;
    applyZoomScale(zoom * dragScale);

    frame += 1;
    if (frame % PREVIEW_CHECK_FRAMES === 0) checkPreview();
  }
  gsap.ticker.add(render);

  /* ---- wheel / trackpad-pinch zoom on the whole 3D scene ---- */
  const onWheel = (e) => {
    // About owns its own scroller — never steal wheel while open
    if (isDetailOpen() || isAboutOpen() || isWorksOpen() || gridPaused) return;
    e.preventDefault();
    const delta =
      e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
    const step = e.ctrlKey ? 0.004 : 0.002;
    zoomTarget = gsap.utils.clamp(DEFAULT_ZOOM, ZOOM_MAX, zoomTarget - delta * step);
  };
  window.addEventListener("wheel", onWheel, { passive: false, signal });

  /* ---- drag with momentum + zoom-out while grabbing ---- */
  let lastX = 0;
  let lastY = 0;
  let velX = 0;
  let velY = 0;
  // Click-vs-drag: quick tap on a tile opens detail; hold+move pans the grid.
  let downX = 0;
  let downY = 0;
  let downTime = 0;
  let downTile = null;
  let activePointer = null;
  let dragged = false;
  const CLICK_SLOP = 12;
  const TAP_MAX_MS = 500;

  /** Screen-space hit test — 3D transforms break elementFromPoint / closest(".tile"). */
  function findTileAt(clientX, clientY) {
    let best = null;
    let bestZ = -Infinity;
    for (const t of tiles) {
      const x = wrapX(t.baseX + pos.x);
      const y = wrapY(t.baseY + pos.y);
      if (clientX < x || clientX > x + t.w || clientY < y || clientY > y + t.h) continue;
      const z = t._z ?? 0;
      if (z > bestZ) {
        bestZ = z;
        best = t.el;
      }
    }
    return best;
  }

  /* ---- live tiles: the one under the pointer plays its film, muted ----
     With a mouse it is the tile being pointed at; on touch screens, the tile
     nearest the middle of the view. One film at a time. */
  const canHover = window.matchMedia("(hover: hover)").matches;
  const saveData = Boolean(navigator.connection?.saveData);
  const pointer = { x: -1, y: -1, over: false };
  /** @type {{ tile: HTMLElement, video: HTMLVideoElement } | null} */
  let preview = null;
  let previewWanted = null;
  let previewTimer = 0;

  function stopPreview(now = false) {
    window.clearTimeout(previewTimer);
    previewWanted = null;
    if (!preview) return;
    const { video } = preview;
    preview = null;
    const remove = () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.remove();
    };
    if (now) {
      remove();
      return;
    }
    /* Let the cover come back through before the film is taken away */
    video.classList.remove("is-ready");
    window.setTimeout(remove, 320);
  }

  function startPreview(tileEl, { full = false } = {}) {
    const film = tileEl.dataset.video;
    const light = full ? "" : tileEl.dataset.preview;
    const src = light || film;
    const media = tileEl.querySelector(".tile__media");
    if (!src || !media) return;
    stopPreview();

    const video = document.createElement("video");
    video.className = "tile__video";
    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.setAttribute("aria-hidden", "true");
    video.preload = "auto";
    video.src = src;
    video.addEventListener(
      "playing",
      () => {
        if (preview?.video === video) video.classList.add("is-ready");
      },
      { once: true }
    );
    /* No light clip after all → the film itself; no film either → the cover stays */
    video.addEventListener(
      "error",
      () => {
        if (preview?.video !== video) return;
        stopPreview(true);
        if (light && film && light !== film) startPreview(tileEl, { full: true });
      },
      { once: true }
    );

    media.appendChild(video);
    preview = { tile: tileEl, video };
    video.play().catch(() => {});
  }

  /** The tile that should be playing right now, if any. */
  function previewCandidate() {
    if (reduced || saveData || document.hidden) return null;
    if (dragging || gridPaused) return null;
    if (isDetailOpen() || isAboutOpen() || isWorksOpen()) return null;
    /* Another screen is up over the grid, or the menu / contact panel is open */
    if (document.body.classList.contains("screen-open")) return null;
    if (document.querySelector(".nav.is-open, .contact.is-open")) return null;

    if (canHover) {
      if (!pointer.over) return null;
      const el = findTileAt(pointer.x, pointer.y);
      /* Not one that is still fading in with the grid's entrance */
      if (!el?.dataset.video || Number(gsap.getProperty(el, "opacity")) < 0.4) return null;
      return el;
    }

    /* Touch: the film tile nearest the middle of the view */
    let best = null;
    let bestDist = Math.min(cellW, cellH) * 0.55;
    for (const t of tiles) {
      if (!t.el.dataset.video) continue;
      const x = wrapX(t.baseX + pos.x) + t.w / 2;
      const y = wrapY(t.baseY + pos.y) + t.h / 2;
      const dist = Math.hypot(x - vw / 2, y - vh / 2);
      if (dist < bestDist) {
        bestDist = dist;
        best = t.el;
      }
    }
    return best;
  }

  function checkPreview() {
    const want = previewCandidate();
    if (want === (preview?.tile ?? null)) {
      /* Still the same tile (or still none): drop any pending change of mind */
      if (previewWanted && previewWanted !== want) {
        window.clearTimeout(previewTimer);
        previewWanted = null;
      }
      return;
    }
    if (!want) {
      stopPreview();
      return;
    }
    if (previewWanted === want) return;
    window.clearTimeout(previewTimer);
    previewWanted = want;
    previewTimer = window.setTimeout(() => {
      previewWanted = null;
      if (previewCandidate() === want) startPreview(want);
    }, PREVIEW_DWELL_MS);
  }

  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      /* Over a link, a button or an open panel the grid is not what is being pointed at */
      pointer.over = !(
        e.target instanceof Element &&
        e.target.closest("a, button, input, textarea, .nav__panel, .contact__panel")
      );
    },
    { passive: true, signal }
  );
  document.documentElement.addEventListener(
    "pointerleave",
    () => {
      pointer.over = false;
    },
    { signal }
  );

  patio.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest("a, button") || isDetailOpen()) return;
    dragging = true;
    dragged = false;
    activePointer = e.pointerId;
    patio.setPointerCapture(e.pointerId);
    patio.classList.add("is-dragging");
    lastX = e.clientX;
    lastY = e.clientY;
    velX = velY = 0;
    downX = e.clientX;
    downY = e.clientY;
    downTime = performance.now();
    downTile = findTileAt(e.clientX, e.clientY);
    dragScaleTarget = 0.92;
  }, { signal });

  patio.addEventListener("pointermove", (e) => {
    if (!dragging || e.pointerId !== activePointer) return;
    const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
    // Movement beyond slop → pan intent, never open detail.
    if (!dragged && dist > CLICK_SLOP) dragged = true;
    if (!dragged) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    target.x += dx;
    target.y += dy;
    velX = dx;
    velY = dy;
  }, { signal });

  function release(e, isCancel) {
    if (!dragging || e.pointerId !== activePointer) return;
    dragging = false;
    activePointer = null;
    if (patio.hasPointerCapture(e.pointerId)) {
      patio.releasePointerCapture(e.pointerId);
    }
    patio.classList.remove("is-dragging");
    dragScaleTarget = 1;
    if (!reduced) {
      target.x += velX * 12;
      target.y += velY * 12;
    }
    const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
    const duration = performance.now() - downTime;
    const isTap =
      !dragged && duration < TAP_MAX_MS && dist <= CLICK_SLOP;
    const tile = downTile || findTileAt(e.clientX, e.clientY);
    if (!isCancel && isTap && tile && !isDetailOpen()) {
      /* Film works always open the detail (cover only until a video is uploaded). */
      if (tile.dataset.source !== "instagram" || tile.dataset.video) {
        openDetail(tile);
      } else if (tile.dataset.instagramUrl) {
        window.open(tile.dataset.instagramUrl, "_blank", "noopener,noreferrer");
      }
    }
    downTile = null;
    dragged = false;
  }
  patio.addEventListener("pointerup", (e) => release(e, false), { signal });
  patio.addEventListener("pointercancel", (e) => release(e, true), { signal });

  patio._patioDispose = () => {
    stopPreview(true);
    ac.abort();
    disposeCarousels();
    gsap.ticker.remove(render);
    patio._patioDispose = null;
  };

  if (reduced) return null;

  /* ---- entrance: staggered tile reveal on first load ---- */
  const entrance = gsap.timeline({
    paused: true,
    onComplete: () => (entranceDone = true),
  });
  entrance.from(els, {
    autoAlpha: 0,
    scale: 0.6,
    duration: 1.4,
    ease: "power3.out",
    stagger: { each: 0.045, from: "start" },
    immediateRender: false,
  });
  return entrance;
}
