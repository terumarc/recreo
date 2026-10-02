import * as THREE from "three";
import gsap from "gsap";

export const EASE_OUT = gsap.parseEase("expo.out");
export const EASE_IN = gsap.parseEase("power3.in");

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let container = null;
let renderer = null;
let scene = null;
let camera = null;
let mesh = null;
let captureState = null;
let currentRect = null;
let activeTweens = [];

function isEnabled() {
  return !reducedMotion.matches;
}

function ensureScene() {
  if (renderer) return;

  container = document.createElement("div");
  container.className = "tile-transition3d";
  container.setAttribute("aria-hidden", "true");
  document.body.appendChild(container);

  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(0, 1, 1, 0, -10, 10);
  camera.position.z = 1;

  resize();
  window.addEventListener("resize", resize);
}

function resize() {
  if (!renderer || !camera) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.left = 0;
  camera.right = w;
  camera.top = h;
  camera.bottom = 0;
  camera.updateProjectionMatrix();
}

function lerpRect(a, b, t) {
  const p = gsap.utils.clamp(0, 1, t);
  return {
    top: gsap.utils.interpolate(a.top, b.top, p),
    left: gsap.utils.interpolate(a.left, b.left, p),
    width: gsap.utils.interpolate(a.width, b.width, p),
    height: gsap.utils.interpolate(a.height, b.height, p),
  };
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawTileComposite(ctx, tileEl, tileW, tileH, { includeInfo = true } = {}) {
  const tileRect = tileEl.getBoundingClientRect();
  const mediaEl = tileEl.querySelector(".tile__media");
  const img = mediaEl?.querySelector("img");
  const nameEl = tileEl.querySelector(".tile__name");
  const metaEl = tileEl.querySelector(".tile__meta");

  ctx.clearRect(0, 0, tileW, tileH);

  if (mediaEl && img?.complete && img.naturalWidth > 0) {
    const mediaRect = mediaEl.getBoundingClientRect();
    const mx = mediaRect.left - tileRect.left;
    const my = mediaRect.top - tileRect.top;
    const mw = mediaRect.width;
    const mh = mediaRect.height;

    roundRect(ctx, mx, my, mw, mh, 4);
    ctx.save();
    ctx.clip();
    try {
      // Requires crossorigin="anonymous" on tile imgs (patio.js) so the canvas stays untainted for WebGL.
      ctx.drawImage(img, mx, my, mw, mh);
    } catch {
      ctx.fillStyle = "#141414";
      ctx.fillRect(mx, my, mw, mh);
    }
    ctx.restore();
  }

  if (!includeInfo || !nameEl) return;

  const infoEl = tileEl.querySelector(".tile__info");
  if (!infoEl) return;

  const infoRect = infoEl.getBoundingClientRect();
  const nameStyle = getComputedStyle(nameEl);
  const metaStyle = metaEl ? getComputedStyle(metaEl) : null;

  const nameY = infoRect.top - tileRect.top + parseFloat(nameStyle.fontSize) * 0.85;
  const nameX = infoRect.left - tileRect.left;

  ctx.font = `${nameStyle.fontWeight} ${nameStyle.fontSize} ${nameStyle.fontFamily}`;
  ctx.fillStyle = nameStyle.color;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(nameEl.textContent ?? "", nameX, nameY);

  if (metaEl && metaStyle) {
    const metaRect = metaEl.getBoundingClientRect();
    const metaX = metaRect.right - tileRect.left;
    const metaY = metaRect.top - tileRect.top + parseFloat(metaStyle.fontSize) * 0.85;
    ctx.font = `${metaStyle.fontWeight} ${metaStyle.fontSize} ${metaStyle.fontFamily}`;
    ctx.fillStyle = metaStyle.color;
    ctx.textAlign = "right";
    ctx.fillText(metaEl.textContent ?? "", metaX, metaY);
    ctx.textAlign = "left";
  }
}

function captureTileTexture(tileEl, { includeInfo = true } = {}) {
  const tileRect = tileEl.getBoundingClientRect();
  const w = Math.max(1, Math.round(tileRect.width));
  const h = Math.max(1, Math.round(tileRect.height));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("tile-transition3d: 2d context unavailable");

  drawTileComposite(ctx, tileEl, w, h, { includeInfo });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  return { texture, canvas, w, h, tileEl };
}

function applyRect(rect) {
  if (!mesh) return;
  currentRect = { ...rect };
  const h = window.innerHeight;
  mesh.position.set(rect.left + rect.width / 2, h - rect.top - rect.height / 2, 0);
  mesh.scale.set(rect.width, rect.height, 1);
}

function render() {
  if (!renderer || !scene || !camera || !mesh) return;
  renderer.render(scene, camera);
}

function disposeMesh() {
  if (!mesh) return;
  mesh.geometry.dispose();
  mesh.material.map?.dispose();
  mesh.material.dispose();
  scene.remove(mesh);
  mesh = null;
}

function killActiveTweens() {
  activeTweens.forEach((t) => t.kill());
  activeTweens = [];
}

function trackTween(tween) {
  activeTweens.push(tween);
  tween.eventCallback("onComplete", () => {
    activeTweens = activeTweens.filter((t) => t !== tween);
  });
  tween.eventCallback("onKill", () => {
    activeTweens = activeTweens.filter((t) => t !== tween);
  });
  return tween;
}

function easeFn(ease) {
  if (typeof ease === "function") return ease;
  if (ease === "in") return EASE_IN;
  return EASE_OUT;
}

/**
 * Show a captured tile plane at a screen rect.
 * @param {HTMLElement} tileEl
 * @param {{ top: number, left: number, width: number, height: number }} rect
 */
export function showTileAt(tileEl, rect) {
  if (!isEnabled()) return null;

  ensureScene();
  killActiveTweens();
  disposeMesh();

  captureState = captureTileTexture(tileEl, { includeInfo: true });
  const { texture } = captureState;

  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    opacity: 1,
  });

  mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 1;
  scene.add(mesh);

  container.style.visibility = "visible";
  applyRect(rect);
  render();
  return mesh;
}

/** Redraw texture without tile labels (detail head replaces them mid-flight). */
export function hideTileInfo() {
  if (!captureState || !mesh) return;
  const { canvas, texture, w, h, tileEl } = captureState;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  drawTileComposite(ctx, tileEl, w, h, { includeInfo: false });
  texture.needsUpdate = true;
  render();
}

/**
 * Animate the flying plane between two screen rects.
 * @returns {gsap.core.Tween | null}
 */
export function flyTo(fromRect, toRect, { duration = 1.05, ease = "out", onUpdate } = {}) {
  if (!isEnabled() || !mesh) return null;

  const from = { ...fromRect };
  const to = { ...toRect };
  const state = { t: 0 };
  const eased = easeFn(ease);

  applyRect(from);

  return trackTween(
    gsap.to(state, {
      t: 1,
      duration,
      ease: "none",
      onUpdate: () => {
        const t = eased(state.t);
        applyRect(lerpRect(from, to, t));
        render();
        onUpdate?.(t);
      },
    })
  );
}

/** Fade the WebGL plane out and dispose resources. */
export function fadeOut({ duration = 0.16, ease = "in", onComplete } = {}) {
  if (!mesh) {
    onComplete?.();
    return null;
  }

  const eased = easeFn(ease);
  const from = mesh.material.opacity;
  const state = { t: 0 };

  return trackTween(
    gsap.to(state, {
      t: 1,
      duration,
      ease: "none",
      onUpdate: () => {
        if (!mesh) return;
        mesh.material.opacity = from * (1 - eased(state.t));
        render();
      },
      onComplete: () => {
        hide();
        onComplete?.();
      },
    })
  );
}

/** Immediately hide and dispose the transition overlay. */
export function hide() {
  killActiveTweens();
  disposeMesh();
  captureState = null;
  currentRect = null;
  if (container) container.style.visibility = "hidden";
}

export function killTransition() {
  hide();
}

export function isTransitionEnabled() {
  return isEnabled();
}

export function getCurrentRect() {
  return currentRect ? { ...currentRect } : null;
}
