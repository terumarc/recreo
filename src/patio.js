import gsap from "gsap";
import { imageVariants, srcsetFor } from "./lib/responsive-image.js";
import { initDetail, openDetail, isDetailOpen } from "./detail.js";
import { currentScreen } from "./go.js";
import {
  getCatalog,
  ASPECT,
  orientationFromAspect,
} from "./data/works-api.js";
import { COVER_PLACEHOLDER, guardBrokenCovers } from "./data/cover.js";
import { previewOf } from "./data/preview.js";
import { setCursorCaption } from "./cursor.js";
import "./patio-live.css";
import "./patio-compact.css";
import "./patio-slate.css";
import { click as soundClick } from "./sound.js";

/**
 * "El patio" — infinite draggable 3D grid (phantom.land-style).
 * The tiles live on a virtual plane that wraps around on both axes and
 * is projected onto a sphere: tiles bulge toward the camera at the
 * viewport center and curve away toward the edges (fisheye), while the
 * whole world tilts in 3D according to the pan velocity.
 *
 * Pieces crossing the motto step back (the calm zone), the piece under the
 * mouse comes forward, and on first load the pieces arrive from the middle
 * outwards. Phones get a layout of their own ("Compact grid", below).
 */

/* Live tiles: the tile under the pointer plays its film (muted) in place */
/** How long the pointer must rest on a tile before its film starts (ms). */
const PREVIEW_DWELL_MS = 160;
/** The grid drifts under a still pointer, so the tile under it is re-checked every N frames. */
const PREVIEW_CHECK_FRAMES = 8;
/** The piece under the mouse is looked up every N frames (its name rides next to the cursor). */
const HOVER_CHECK_FRAMES = 3;
/** While a piece is pointed at, the others dim to this. */
const HOVER_OTHERS_ALPHA = 0.6;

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
/** Caption under each piece: its height and the gap above it (px)… */
const CAP_H = 30;
const CAP_GAP = 10;
/** …and how much of the cell the piece and its caption may fill. */
const SLATE_FILL = 0.74;
const DEFAULT_ZOOM = 1.02;
/** Drag speed (px per frame) at which the wall gives the most */
const FLOW_MAX_G = 38;

/* ---- Compact grid (phones, narrow windows) — see patio-compact.css ----
   Below COMPACT_MAX_W the slates are two to a row and a little taller than
   wide, under a much gentler dome so they do not look crooked on a narrow
   screen; pieces passing behind the motto dim and shrink (the calm band). */
/** Widest viewport that still gets the compact grid (px). Matches patio-compact.css. */
const COMPACT_MAX_W = 799;
/** Column width as a share of the viewport width: 0.44 → about 2¼ columns in view. */
const COMPACT_COL_W = 0.5;
/** Compact cells are a little taller than wide (reels sit well in them). */
const COMPACT_CELL_RATIO = 0.92;
/** How far a piece dims (0 → not at all, 1 → gone) and shrinks behind the motto. */
const CALM_DIM = 0.78;
const CALM_SHRINK = 0;

/* ---- Desktop grid ---- */
/** Cell size as a share of the viewport (and its floor in px): about 10–12 pieces in view. */
const CELL_W = 0.205;
const CELL_W_MIN = 210;
const CELL_H = 0.29;
const CELL_H_MIN = 210;

/* ---- Entrance: the pieces arrive from the middle of the view outwards ---- */
/** From the first piece to the last one in view (s). */
const ENTRANCE_SPREAD_S = 0.9;
/** How small a piece starts. */
const ENTRANCE_SCALE = 0.72;
/** If nothing starts the entrance (the intro failed), the grid shows itself after this (ms). */
const ENTRANCE_FALLBACK_MS = 6000;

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

/** Tiles are small: Vimeo covers are asked for at 640 px, not the 1280 px the detail uses. */
function tileSrc(src) {
  if (/vimeocdn\.com/i.test(src)) return src.replace(/-d_1280(?=\?|$)/, "-d_640");
  return src;
}

/** Local photos come in WebP copies: the tile takes the one its size needs */
function srcsetAttr(src) {
  const set = srcsetFor(src);
  return set ? ` srcset="${escapeAttr(set)}" sizes="(min-width: 800px) 36vw, 70vw"` : "";
}

function tileMediaHTML(p) {
  const imgs = (p.images?.length ? p.images : [p.img || COVER_PLACEHOLDER]).map(tileSrc);
  const isCarousel = imgs.length > 1;
  const alt = p.name
    ? `Still from ${p.name}`
    : "A Recreo work";
  const mediaClass = isCarousel ? "tile__media tile__media--carousel" : "tile__media";
  const imgTags = imgs
    .map(
      (src, i) =>
        `<img src="${escapeAttr(src)}"${srcsetAttr(src)} alt="${escapeAttr(alt)}" draggable="false" loading="${i === 0 ? "eager" : "lazy"}" decoding="async"${crossOriginAttr(src)} class="${i === 0 ? "is-active" : ""}" />`,
    )
    .join("");
  /* A tiny cover (a few hundred bytes from Vimeo) sits blurred behind the real one,
     so the wall shows its colours at once instead of grey boxes */
  const lqip = /vimeocdn\.com/i.test(imgs[0])
    ? imgs[0].replace(/-d_\d+(?=\?|$)/, "-d_48")
    : imageVariants(p.images?.[0] || p.img)?.lqip || "";
  const lqipAttr = lqip && lqip !== imgs[0] ? ` style="--lqip: url('${escapeAttr(lqip)}')"` : "";
  return `<div class="${mediaClass}${lqipAttr ? " has-lqip" : ""}"${lqipAttr}>${imgTags}</div>`;
}

/** Single covers fade in over their placeholder once decoded (carousels crossfade on their own). */
function revealWhenLoaded(media) {
  if (!media || media.classList.contains("tile__media--carousel")) return;
  const img = media.querySelector("img");
  if (!img) return;
  if (img.complete && img.naturalWidth) return;
  media.classList.add("is-waiting");
  const done = () => media.classList.remove("is-waiting");
  img.addEventListener("load", done, { once: true });
  img.addEventListener("error", done, { once: true });
}

/* ---- The cell: every piece hangs on the wall with its caption ----
   The title in bold caps under the piece, aligned to its left edge, its
   number set apart on the right; client, what it is and the year below, in
   small caps. Registration marks at the corners instead of grid lines. */

/** "EVRA — QUIETLY ACTIVE" → { client: "EVRA", title: "QUIETLY ACTIVE" } */
function splitName(p) {
  const name = String(p.name || "").trim();
  const m = /^(.+?)\s+[—–]\s+(.+)$/.exec(name);
  if (m) return { client: p.client || m[1], title: m[2] };
  return { client: p.client || "", title: name };
}

function slateHTML(p, number) {
  const { client, title } = splitName(p);
  const kind = String(p.meta || "").split(/\s+·\s+/)[0]?.trim() || "";
  const meta = [client, kind, p.year ? String(p.year) : ""].filter(Boolean).join(" · ");
  const num = String(number).padStart(2, "0");
  return `<div class="tile__cap" aria-hidden="true">
    <p class="tile__line"><span class="tile__title">${escapeAttr(title)}</span><span class="tile__num">${num}</span></p>
    <p class="tile__info">${escapeAttr(meta)}</p>
  </div>`;
}

/** Creates the tile DOM synchronously (before the custom cursor binds [data-cursor]). */
export function buildPatio() {
  const plane = document.querySelector(".patio__plane");
  if (!plane) return;

  const layout = buildGridLayout(COLS, ROWS);
  /* Each work keeps one number wherever it turns up on the wall */
  const numberOf = new Map(getCatalog().map((p, i) => [p.id, i + 1]));
  const frag = document.createDocumentFragment();
  for (let i = 0; i < COLS * ROWS; i++) {
    const p = layout[i];
    const tile = document.createElement("article");
    tile.className = "tile";
    /* No [data-cursor]: the grid does its own hit test (3D transforms break the
       browser's) and puts the work's name next to the cursor itself */
    tile.dataset.name = p.name || "";
    tile.dataset.meta = p.meta || "";
    const aspect = resolveAspect(p);
    applyOrientationClass(tile, aspect);
    tile.dataset.workId = String(p.id ?? "");
    if (p.caption) tile.dataset.caption = p.caption;
    if (p.video) tile.dataset.video = p.video;
    else if (p.youtube) tile.dataset.youtube = p.youtube;
    else if (p.vimeo) tile.dataset.vimeo = p.vimeo;
    /* The grid plays the light clip when the work has one (see data/preview.js) */
    const preview = p.video ? previewOf(p) : "";
    if (preview) tile.dataset.preview = preview;
    if (p.source === "instagram") {
      tile.dataset.source = "instagram";
      tile.dataset.instagramUrl = p.url || "";
    } else if (p.url) {
      tile.dataset.url = p.url;
    }
    tile.innerHTML = slateHTML(p, numberOf.get(p.id) ?? i + 1) + tileMediaHTML(p);
    const media = tile.querySelector(".tile__media");
    if (media) media.style.aspectRatio = `${aspect}`;
    revealWhenLoaded(media);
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
      gsap.to(imgs[index], { opacity: 0, duration: CAROUSEL_FADE, ease: "expo.inOut", overwrite: "auto" });
      gsap.to(imgs[next], { opacity: 1, duration: CAROUSEL_FADE, ease: "expo.inOut", overwrite: "auto" });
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
 * `reduced` is true) so the caller can play it on first load. A paused
 * timeline placed inside another one stays paused: the caller un-pauses it
 * as it adds it (`tl.add(entrance.paused(false), at)`).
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
      explored();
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
    /* quickSetter cannot take the "scale" shorthand (it throws): set both axes */
    setScaleX: gsap.quickSetter(el, "scaleX"),
    setScaleY: gsap.quickSetter(el, "scaleY"),
    setAlpha: gsap.quickSetter(el, "opacity"),
    scale: 1,
    alpha: 1,
    /** Entrance: in view yet, and when it is due (performance.now ms). */
    shown: reduced,
    showAt: 0,
    /** Vertical wrap: the whole plane's on desktop, the column's own on compact. */
    wrapY: null,
  }));
  const tileOf = new Map(tiles.map((t) => [t.el, t]));

  /* ---- layout: uniform cells, mixed tile aspects (portrait / square / landscape) ---- */
  let wrapX = gsap.utils.wrap(0, 1);
  let wrapY = gsap.utils.wrap(0, 1);
  let vw = window.innerWidth;
  let vh = window.innerHeight;
  let cellW = 260;
  let cellH = 280;
  /* Compact grid: on when the viewport is narrow (see the constants on top) */
  let compact = false;
  let baseZoom = DEFAULT_ZOOM;
  const perspective = parseFloat(getComputedStyle(viewport).perspective) || 880;
  /**
   * The calm zone: where the motto sits (viewport px). Pieces crossing it step
   * back so the words always read. Compact: a band from edge to edge (the motto
   * is as wide as the phone). Desktop: an oval round the motto.
   */
  const calm = { top: 0, bottom: 0, fade: 1, reach: 1, x: 0, y: 0, rx: 1, ry: 1 };
  const statementEl = document.querySelector(".corners__statement");

  function measureCalm() {
    const r = statementEl?.getBoundingClientRect();
    const ok = r && r.height > 0 && r.width > 0;
    const h = ok ? r.height : vh * 0.2;
    const w = ok ? r.width : Math.min(vw * 0.6, 560);
    const mid = ok ? r.top + r.height / 2 : vh / 2;
    calm.top = mid - h / 2;
    calm.bottom = mid + h / 2;
    /* A piece starts to step back this far before it touches the band… */
    calm.fade = cellW * 0.25;
    /* …and is fully back once it is this far into it */
    calm.reach = h * 0.3;
    /* The oval: as tall as the motto's box and a third wider — the changing
       verb is painted on a layer of its own and can run past the box */
    calm.x = ok ? r.left + r.width / 2 : vw / 2;
    calm.y = mid;
    calm.rx = (w / 2) * 1.34;
    calm.ry = h / 2;
  }

  /* The wall is moving: the motto flaps away and comes back once it is still
     (motto.js). While it is away nothing dims behind it. */
  let docked = false;
  function explored() {
    window.dispatchEvent(new Event("recreo:wall-active"));
  }

  /** 0 → the piece is clear of the motto, 1 → it is right behind it. */
  function behindMotto(box) {
    if (docked) return 0;
    let m;
    if (compact) {
      /* How far the piece reaches into the band (negative while clear of it).
         Measured on its edges, not its middle: a tall reel is behind the words
         long before its middle is. */
      const depth = Math.min(box.bottom, calm.bottom) - Math.max(box.top, calm.top);
      m = (depth + calm.fade) / (calm.fade + calm.reach);
    } else {
      /* The point of the piece nearest the middle of the oval: well inside the
         oval → fully back; easing out to nothing just outside it */
      const px = gsap.utils.clamp(box.left, box.right, calm.x);
      const py = gsap.utils.clamp(box.top, box.bottom, calm.y);
      const dx = (px - calm.x) / calm.rx;
      const dy = (py - calm.y) / calm.ry;
      m = (1.1 - (dx * dx + dy * dy)) / 0.5;
    }
    m = gsap.utils.clamp(0, 1, m);
    return m * m * (3 - 2 * m);
  }

  /* The tile is the whole cell; the piece and its caption sit in the middle
     as one block (patio-slate.css places them from --mw, --mh and --cap) */
  function sizeTile(t) {
    /* A hair of air round each cell: cells that meet edge to edge on the
       curved wall cut through each other in 3D, and the browser has to split
       them every frame. The middle of each cell stays where it was. */
    const gap = Math.round(Math.min(cellW, cellH) * 0.06);
    const w = cellW - gap * 2;
    const h = cellH - gap * 2;
    t.el.style.width = `${w}px`;
    t.el.style.height = `${h}px`;
    const media = t.el.querySelector(".tile__media");
    if (media) {
      const cap = compact ? CAP_H * 0.85 + CAP_GAP * 0.7 : CAP_H + CAP_GAP;
      const fill = compact ? 0.94 : SLATE_FILL / 0.88;
      const fit = fitTileInCell(w, h - cap / fill, t.aspect, fill);
      media.style.width = `${fit.w}px`;
      media.style.height = `${fit.h}px`;
      media.style.aspectRatio = `${t.aspect}`;
      t.el.style.setProperty("--mw", `${fit.w}px`);
      t.el.style.setProperty("--mh", `${fit.h}px`);
      t.el.style.setProperty("--cap", `${cap}px`);
    }
    applyOrientationClass(t.el, t.aspect);
    t.w = w;
    t.h = h;
    t.baseX = t.col * cellW + gap;
    t.baseY = t.row * cellH + gap;
    t.wrapY = wrapY;
  }

  function layout() {
    vw = window.innerWidth;
    vh = patio.clientHeight || window.innerHeight;
    const wasCompact = compact;
    compact = vw <= COMPACT_MAX_W;
    patio.classList.toggle("patio--compact", compact);
    if (compact) {
      cellW = gsap.utils.clamp(150, 320, vw * COMPACT_COL_W);
      cellH = cellW * COMPACT_CELL_RATIO;
    } else {
      cellW = Math.max(vw * CELL_W, CELL_W_MIN);
      cellH = Math.max(vh * CELL_H, CELL_H_MIN);
    }
    /* The compact grid is sized by its cells alone: no resting zoom on top */
    baseZoom = compact ? 1 : DEFAULT_ZOOM;
    if (compact !== wasCompact && typeof zoomTarget === "number") zoomTarget = baseZoom;
    measureCalm();

    // The wrap range spans the whole plane; 1.5 cells of headroom on the
    // leading edge so tiles never pop in/out inside the viewport.
    wrapX = gsap.utils.wrap(-cellW * 1.5, COLS * cellW - cellW * 1.5);
    wrapY = gsap.utils.wrap(-cellH * 1.5, ROWS * cellH - cellH * 1.5);

    tiles.forEach(sizeTile);
  }
  // Wheel/pinch zoom on the plane: from the resting zoom up to ZOOM_MAX, never
  // below it, so the wrap headroom never becomes visible.
  const ZOOM_MAX = 1.75;
  let zoom = DEFAULT_ZOOM;
  let zoomTarget = DEFAULT_ZOOM;
  layout();
  zoom = zoomTarget = baseZoom;
  /* The motto takes its final size once the display face is in */
  document.fonts?.ready?.then(measureCalm).catch(() => {});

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
      /* Compact: a new height moves everything under it in the column */
      sizeTile(t);
    };
    if (img.complete) applyFromImg();
    else img.addEventListener("load", applyFromImg, { once: true });
  });

  const ac = new AbortController();
  const { signal } = ac;
  window.addEventListener("resize", layout, { signal });
  window.addEventListener("recreo:motto", (e) => { docked = !e.detail?.shown; }, { signal });

  /* ---- render loop: lerped pan + velocity-driven 3D tilt ---- */
  const pos = { x: 0, y: 0 };
  const target = { x: 0, y: 0 };
  const tilt = { x: 0, y: 0 };
  let dragging = false;
  let dragScale = 1;
  let dragScaleTarget = 1;
  // Apply zoom via inline transform — avoids GSAP scale quickSetter fighting rotation setters.
  /** Smoothed speed of the wall, for the give along the drag */
  const flow = { x: 0, y: 0, moving: false };
  function applyZoomScale(s) {
    /* Plus the give along the drag (see `flow` in the render loop) */
    const gx = s * (1 + (Math.abs(flow?.x || 0) / FLOW_MAX_G) * 0.04);
    const gy = s * (1 + (Math.abs(flow?.y || 0) / FLOW_MAX_G) * 0.04);
    zoomEl.style.transform =
      Math.abs(gx - 1) < 0.0005 && Math.abs(gy - 1) < 0.0005 ? "" : `scale(${gx.toFixed(4)}, ${gy.toFixed(4)})`;
  }
  /* Entrance: until it starts every piece is held back (hidden, small); from
     then on each one is let go at its own moment — the nearer the middle of the
     view, the sooner — and eases to its place in the render loop. Reduced
     motion: everything is simply there. */
  let entranceStarted = reduced;
  if (!reduced) {
    for (const t of tiles) {
      t.alpha = 0;
      t.scale = ENTRANCE_SCALE;
      t.setAlpha(0);
    }
  }

  function startEntrance() {
    if (entranceStarted) return;
    entranceStarted = true;
    const now = performance.now();
    const reachPx = Math.hypot(vw, vh) / 2;
    for (const t of tiles) {
      const box = screenBox(t);
      const dist = Math.hypot((box.left + box.right) / 2 - vw / 2, (box.top + box.bottom) / 2 - vh / 2);
      t.showAt = now + Math.min(dist / reachPx, 1.15) * ENTRANCE_SPREAD_S * 1000;
    }
  }
  const entranceFallback = window.setTimeout(startEntrance, ENTRANCE_FALLBACK_MS);

  const setRotX = gsap.quickSetter(world, "rotationX", "deg");
  const setRotY = gsap.quickSetter(world, "rotationY", "deg");

  let frame = 0;
  /** Drag speed at which the wall gives the most (px per frame) */
  const FLOW_MAX = FLOW_MAX_G;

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

    // The screen: the sheet of slates bends round the viewer like a wide
    // cinema screen. Each cell is laid on a curve on both axes (a gentle
    // cushion) and turned to face the middle, so neighbouring cells still meet
    // edge to edge and the hairlines between them read as one curved grid.
    const cx = vw / 2;
    const cy = vh / 2;
    /* Compact: a much flatter screen — on a narrow one the full curve makes
       the cells at the sides look crooked */
    const RH = vw * (compact ? 2.2 : 1.15);
    const RV = vh * (compact ? 3.2 : 1.7);
    const Z_MAX = perspective * 0.62;
    const DEG = 180 / Math.PI;
    const now = entranceStarted && !reduced ? performance.now() : 0;
    const cullMargin = Math.max(cellW, cellH) * 0.35;

    for (const t of tiles) {
      if (frozenTileEl && t.el === frozenTileEl) continue;

      const x = wrapX(t.baseX + pos.x);
      const y = t.wrapY(t.baseY + pos.y);
      const u = x + t.w / 2 - cx;
      const v = y + t.h / 2 - cy;
      const nx = u / cx;
      const ny = v / cy;
      const d2 = Math.min(nx * nx + ny * ny, 2.4);
      const ax = gsap.utils.clamp(-1.1, 1.1, u / RH);
      const ay = gsap.utils.clamp(-1.1, 1.1, v / RV);

      t._x = cx + RH * Math.sin(ax) - t.w / 2;
      t._y = cy + RV * Math.sin(ay) - t.h / 2;
      t.setX(t._x);
      t.setY(t._y);
      t._z = Math.min(Z_MAX, RH * (1 - Math.cos(ax)) + RV * (1 - Math.cos(ay)));
      t.setZ(t._z);
      t.setRY(-ax * DEG);
      t.setRX(ay * DEG);

      /* Cells well off the screen are not drawn at all: the browser then only
         stacks the thirty-odd that can be seen instead of all of them */
      const k = (perspective / Math.max(1, perspective - t._z)) * zoom * dragScale;
      const pcx = cx + (t._x + t.w / 2 - cx) * k;
      const pcy = cy + (t._y + t.h / 2 - cy) * k;
      const hw = (t.w * k) / 2 + cullMargin;
      const hh = (t.h * k) / 2 + cullMargin;
      const off = pcx + hw < 0 || pcx - hw > vw || pcy + hh < 0 || pcy - hh > vh;
      if (off !== t.off) {
        t.off = off;
        t.el.style.visibility = off ? "hidden" : "";
      }

      if (!t.shown && entranceStarted && now >= t.showAt) t.shown = true;

      let targetAlpha = 0;
      let targetScale = ENTRANCE_SCALE;
      if (t.shown) {
        /* The calm zone — except for the piece being pointed at, which comes
           forward so it can be seen (and plays, if it has a film) */
        const behind = t.el === hoverTile ? 0 : behindMotto(screenBox(t));
        targetAlpha = 1 - behind * CALM_DIM;
        /* A piece is being pointed at: the rest step back a little */
        if (hoverTile && t.el !== hoverTile) targetAlpha *= HOVER_OTHERS_ALPHA;
        targetScale = 1 - behind * CALM_SHRINK;
      }

      t.alpha += (targetAlpha - t.alpha) * 0.1;
      t.setAlpha(t.alpha);

      t.scale += (targetScale - t.scale) * 0.12;
      t.setScaleX(t.scale);
      t.setScaleY(t.scale);

      t._d2 = d2;
    }

    /* The wall gives a little in the direction of travel — it stretches
       along the drag with its speed and settles as it slows. Folded into the
       zoom transform the scene already has, so it adds no work. */
    if (!reduced) {
      flow.x += (gsap.utils.clamp(-FLOW_MAX, FLOW_MAX, vx) - flow.x) * 0.14;
      flow.y += (gsap.utils.clamp(-FLOW_MAX, FLOW_MAX, vy) - flow.y) * 0.14;
      const moving = Math.abs(flow.x) + Math.abs(flow.y) > 1.2;
      if (moving !== flow.moving) {
        flow.moving = moving;
        document.body.classList.toggle("wall-moving", moving);
      }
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
    if (frame % HOVER_CHECK_FRAMES === 0) checkHover();
    if (frame % PREVIEW_CHECK_FRAMES === 0) checkPreview();
  }
  gsap.ticker.add(render);

  /* ---- wheel / trackpad-pinch zoom on the whole 3D scene ---- */
  const onWheel = (e) => {
    // Screens (Works, Studio, Contact) own their own scrolling — never steal the wheel
    if (isDetailOpen() || currentScreen() !== "home" || gridPaused) return;
    e.preventDefault();
    const delta =
      e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
    const step = e.ctrlKey ? 0.004 : 0.002;
    zoomTarget = gsap.utils.clamp(baseZoom, ZOOM_MAX, zoomTarget - delta * step);
    explored();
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
  /**
   * Where a tile really is on screen: its layout box taken through the zoom
   * and the dome's depth (the turn of the piece is left out — it only narrows
   * the box a little).
   */
  function screenBox(t) {
    const x = t._x ?? wrapX(t.baseX + pos.x);
    const y = t._y ?? t.wrapY(t.baseY + pos.y);
    const s = zoom * dragScale;
    const k = (s * perspective) / (perspective - s * (t._z ?? 0));
    const midX = vw / 2 + (x + t.w / 2 - vw / 2) * k;
    const midY = vh / 2 + (y + t.h / 2 - vh / 2) * k;
    const halfW = (t.w / 2) * t.scale * k;
    const halfH = (t.h / 2) * t.scale * k;
    return { left: midX - halfW, top: midY - halfH, right: midX + halfW, bottom: midY + halfH };
  }

  function findTileAt(clientX, clientY) {
    let best = null;
    let bestZ = -Infinity;
    for (const t of tiles) {
      const box = screenBox(t);
      if (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) continue;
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
  /** The piece under the mouse (re-read with the preview check); it leaves the calm zone. */
  let hoverTile = null;

  function stopPreview(now = false) {
    window.clearTimeout(previewTimer);
    previewWanted = null;
    if (!preview) return;
    const { video, tile } = preview;
    preview = null;
    if (!canHover) tile.classList.remove("is-hot");
    /* The film flew into the open work (tile-transition3d.js): it is not ours any more */
    if (video.dataset.flown) return;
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
        if (preview?.video !== video) return;
        video.classList.add("is-ready");
        if (!canHover) tileEl.classList.add("is-hot");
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

  /** Is the grid what the visitor is looking at (nothing open over it, not being dragged)? */
  function gridIsFree() {
    if (dragging || gridPaused || document.hidden) return false;
    if (isDetailOpen() || currentScreen() !== "home") return false;
    /* Another screen is up over the grid, or the menu is open */
    if (document.body.classList.contains("screen-open")) return false;
    if (document.querySelector(".nav.is-open")) return false;
    return true;
  }

  /** The piece under the mouse: it comes forward, the rest dim, its name rides next to the cursor. */
  function checkHover() {
    let el = null;
    if (canHover && pointer.over && gridIsFree()) {
      el = findTileAt(pointer.x, pointer.y);
      /* Not one that is still to arrive with the grid's entrance */
      if (el && !tileOf.get(el)?.shown) el = null;
    }
    if (el === hoverTile) return;
    hoverTile?.classList.remove("is-hot");
    hoverTile = el;
    if (el) soundClick();
    /* The slate already carries the name: the cell lights up instead of a caption */
    el?.classList.add("is-hot");
  }

  /** The tile that should be playing right now, if any. */
  function previewCandidate() {
    if (reduced || saveData || !gridIsFree()) return null;

    if (canHover) return hoverTile?.dataset.video ? hoverTile : null;

    /* Touch: the film tile nearest the middle of the view — on the compact grid,
       nearest the middle of the clear space under the motto instead */
    const focusX = vw / 2;
    const focusY = compact ? calm.bottom + (vh - calm.bottom) * 0.42 : vh / 2;
    let best = null;
    let bestDist = Math.min(cellW, cellH) * (compact ? 0.7 : 0.55);
    for (const t of tiles) {
      if (!t.el.dataset.video) continue;
      const x = wrapX(t.baseX + pos.x) + t.w / 2;
      const y = t.wrapY(t.baseY + pos.y) + t.h / 2;
      const dist = Math.hypot(x - focusX, y - focusY);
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
        e.target.closest("a, button, input, textarea, .nav__panel")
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
    if (!dragged && dist > CLICK_SLOP) {
      dragged = true;
      explored();
    }
    if (!dragged) return;
    explored();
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
    setCursorCaption(null);
    window.clearTimeout(entranceFallback);
    stopPreview(true);
    ac.abort();
    disposeCarousels();
    gsap.ticker.remove(render);
    patio._patioDispose = null;
  };

  if (reduced) return null;

  /* ---- entrance: the caller places this on its intro timeline; all it does
     is let the pieces go (see startEntrance) and last as long as they take ---- */
  const entrance = gsap.timeline({ paused: true });
  entrance.call(startEntrance, null, 0).to({}, { duration: ENTRANCE_SPREAD_S + 0.6 }, 0);
  return entrance;
}
