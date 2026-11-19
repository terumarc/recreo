import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import logoUrl from "./assets/recreo-mark.svg";

const ROTATION_PERIOD = 9;
/** Canvas width as a share of the viewport, clamped so it reads on phones and stays modest on wide screens. */
export const VIEWPORT_WIDTH_RATIO = 0.085;
const MIN_WIDTH_PX = 78;
const MAX_WIDTH_PX = 132;
const NORMAL_EXPOSURE = 1.12;

const EXTRUDE = {
  depth: 16,
  bevelEnabled: true,
  bevelThickness: 1.1,
  bevelSize: 0.5,
  bevelSegments: 3,
  /* The traced mark is made of many short curves — a few segments each is plenty. */
  curveSegments: 5,
};

const MATERIAL = {
  color: 0xe9e9e6,
  metalness: 1,
  roughness: 0.18,
  envMapIntensity: 1.95,
  clearcoat: 0.28,
  clearcoatRoughness: 0.18,
  bumpScale: 0.0045,
  aoMapIntensity: 0.55,
};

const WEAR_TEX_SIZE = 512;

/** @type {{ roughnessMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; aoMap: THREE.CanvasTexture; dispose: () => void } | null} */
let wearTextures = null;

function pseudoRandom(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function smoothNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const n00 = pseudoRandom(ix, iy);
  const n10 = pseudoRandom(ix + 1, iy);
  const n01 = pseudoRandom(ix, iy + 1);
  const n11 = pseudoRandom(ix + 1, iy + 1);
  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

function fbm(x, y, octaves = 4) {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let i = 0; i < octaves; i++) {
    value += amplitude * smoothNoise(x * frequency, y * frequency);
    amplitude *= 0.5;
    frequency *= 2;
  }
  return value;
}

function setPixel(data, idx, value) {
  const channel = Math.round(THREE.MathUtils.clamp(value, 0, 1) * 255);
  data[idx] = channel;
  data[idx + 1] = channel;
  data[idx + 2] = channel;
  data[idx + 3] = 255;
}

function drawScratchLines(ctx, width, height, count, alphaRange, lineWidthRange) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < count; i++) {
    const x1 = Math.random() * width;
    const y1 = Math.random() * height;
    const angle = Math.random() * Math.PI;
    const length = 18 + Math.random() * 72;
    const alpha = alphaRange[0] + Math.random() * (alphaRange[1] - alphaRange[0]);
    const lineWidth =
      lineWidthRange[0] + Math.random() * (lineWidthRange[1] - lineWidthRange[0]);

    ctx.strokeStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + Math.cos(angle) * length, y1 + Math.sin(angle) * length);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBumpScratches(ctx, width, height, count) {
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  for (let i = 0; i < count; i++) {
    const x1 = Math.random() * width;
    const y1 = Math.random() * height;
    const angle = Math.random() * Math.PI;
    const length = 14 + Math.random() * 64;
    const alpha = 0.25 + Math.random() * 0.45;

    ctx.strokeStyle = `rgba(18,18,18,${alpha.toFixed(3)})`;
    ctx.lineWidth = 0.4 + Math.random() * 1.1;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + Math.cos(angle) * length, y1 + Math.sin(angle) * length);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Procedural worn-metal maps: roughness variation, micro-groove bump, pit AO.
 * @param {number} [size]
 */
function createWearTextures(size = WEAR_TEX_SIZE) {
  const roughCanvas = document.createElement("canvas");
  const bumpCanvas = document.createElement("canvas");
  const aoCanvas = document.createElement("canvas");
  roughCanvas.width = bumpCanvas.width = aoCanvas.width = size;
  roughCanvas.height = bumpCanvas.height = aoCanvas.height = size;

  const roughCtx = roughCanvas.getContext("2d");
  const bumpCtx = bumpCanvas.getContext("2d");
  const aoCtx = aoCanvas.getContext("2d");
  if (!roughCtx || !bumpCtx || !aoCtx) {
    throw new Error("logo3d: could not create wear texture context");
  }

  const roughData = roughCtx.createImageData(size, size);
  const aoData = aoCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const ny = y / size;
      const grain = fbm(x * 0.018, y * 0.018, 4);
      const patina = fbm(x * 0.05 + 12.4, y * 0.05 - 3.7, 3);
      const brush =
        Math.sin(nx * Math.PI * 28 + fbm(x * 0.04, y * 0.04, 2) * 2.6) * 0.5 + 0.5;

      const roughness = THREE.MathUtils.clamp(
        0.38 + grain * 0.18 + patina * 0.12 + brush * 0.1,
        0,
        1
      );
      const ao = THREE.MathUtils.clamp(0.58 + grain * 0.22 - patina * 0.28, 0.2, 1);

      const idx = (y * size + x) * 4;
      setPixel(roughData.data, idx, roughness);
      setPixel(aoData.data, idx, ao);
    }
  }

  roughCtx.putImageData(roughData, 0, 0);
  aoCtx.putImageData(aoData, 0, 0);

  drawScratchLines(roughCtx, size, size, 110, [0.06, 0.16], [0.4, 1.4]);
  drawScratchLines(roughCtx, size, size, 28, [0.12, 0.22], [1.2, 2.4]);

  bumpCtx.fillStyle = "#808080";
  bumpCtx.fillRect(0, 0, size, size);
  drawBumpScratches(bumpCtx, size, size, 95);
  drawBumpScratches(bumpCtx, size, size, 22);

  const configure = (texture) => {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1.8, 1.8);
    texture.anisotropy = 4;
    texture.needsUpdate = true;
  };

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  const aoMap = new THREE.CanvasTexture(aoCanvas);
  configure(roughnessMap);
  configure(bumpMap);
  configure(aoMap);

  return {
    roughnessMap,
    bumpMap,
    aoMap,
    dispose() {
      roughnessMap.dispose();
      bumpMap.dispose();
      aoMap.dispose();
    },
  };
}

function getWearTextures() {
  if (!wearTextures) wearTextures = createWearTextures();
  return wearTextures;
}

/** @type {HTMLElement | null} */
let containerEl = null;
let viewportRatio = VIEWPORT_WIDTH_RATIO;

/** True while the browser has taken the WebGL context away (see setupScene). */
let contextLost = false;
/** @type {THREE.WebGLRenderer | null} */
let renderer = null;
/** @type {THREE.Scene | null} */
let scene = null;
/** @type {THREE.PerspectiveCamera | null} */
let camera = null;
/** @type {THREE.Mesh | null} */
let logoMesh = null;
/** @type {THREE.Clock | null} */
let clock = null;
let reduceMotion = false;
let mouseX = 0;
let mouseY = 0;
let tiltX = 0;
let tiltZ = 0;

function fitCameraToLogo() {
  if (!camera || !logoMesh) return;

  const box = new THREE.Box3().setFromObject(logoMesh);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  const fovRad = (camera.fov * Math.PI) / 180;
  const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.22;

  camera.position.set(0, 0, dist);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
}

function resize(container) {
  if (!renderer || !camera) return;

  const width = Math.round(
    THREE.MathUtils.clamp(window.innerWidth * viewportRatio, MIN_WIDTH_PX, MAX_WIDTH_PX)
  );
  const height = Math.round(width * 0.82);

  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  container.style.width = `${width}px`;
  container.style.height = `${height}px`;

  fitCameraToLogo();
}

/**
 * One extrusion per solid island. SVGLoader.createShapes resolves the fill rule,
 * so enclosed areas (the inside of the ring, the gap between the figures) stay open.
 */
function extrudeLogoParts(paths) {
  const geometries = [];

  for (const path of paths) {
    for (const shape of SVGLoader.createShapes(path)) {
      geometries.push(new THREE.ExtrudeGeometry(shape, EXTRUDE));
    }
  }

  return geometries;
}

function buildLogoMesh(paths) {
  const parts = extrudeLogoParts(paths);

  if (!parts.length) {
    throw new Error("logo3d: no extrudable shapes in the mark");
  }

  // Keep every SVG island in its original layout, then merge once so all strokes
  // share a single pivot and rotate as one rigid mesh.
  const geometry =
    parts.length === 1
      ? parts[0]
      : mergeGeometries(parts);

  if (!geometry) {
    parts.forEach((part) => part.dispose());
    throw new Error("logo3d: failed to merge logo subpath geometries");
  }

  if (parts.length > 1) {
    parts.forEach((part) => part.dispose());
  }

  geometry.center();
  geometry.scale(1, -1, 1);
  geometry.computeVertexNormals();

  const wear = getWearTextures();

  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshPhysicalMaterial({
      color: MATERIAL.color,
      metalness: MATERIAL.metalness,
      roughness: MATERIAL.roughness,
      envMapIntensity: MATERIAL.envMapIntensity,
      clearcoat: MATERIAL.clearcoat,
      clearcoatRoughness: MATERIAL.clearcoatRoughness,
      roughnessMap: wear.roughnessMap,
      bumpMap: wear.bumpMap,
      bumpScale: MATERIAL.bumpScale,
      aoMap: wear.aoMap,
      aoMapIntensity: MATERIAL.aoMapIntensity,
    })
  );
  mesh.rotation.order = "YXZ";
  return mesh;
}

function onMouseMove(event) {
  mouseX = (event.clientX / window.innerWidth) * 2 - 1;
  mouseY = (event.clientY / window.innerHeight) * 2 - 1;
}

function animate() {
  if (!renderer || !camera || !scene) return;

  requestAnimationFrame(animate);

  if (contextLost) return;
  if (document.body.classList.contains("detail-open")) return;

  const dt = clock?.getDelta() ?? 0;

  if (!reduceMotion && logoMesh) {
    logoMesh.rotation.y += ((Math.PI * 2) / ROTATION_PERIOD) * dt;

    const targetTiltX = mouseY * 0.12;
    const targetTiltZ = -mouseX * 0.12;
    const lerp = 0.06;
    tiltX += (targetTiltX - tiltX) * lerp;
    tiltZ += (targetTiltZ - tiltZ) * lerp;
    logoMesh.rotation.x = tiltX;
    logoMesh.rotation.z = tiltZ;
  }

  renderer.render(scene, camera);
}

function setupScene(container) {
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = NORMAL_EXPOSURE;
  container.appendChild(renderer.domElement);

  /* The browser can take the WebGL context away (GPU reset, too many contexts,
     a long sleep). A canvas without one shows a broken-picture box, so step
     back to the flat mark until the context returns. */
  const canvas = renderer.domElement;
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault(); // allows the browser to restore it
    contextLost = true;
    container.classList.remove("is-ready");
  });
  canvas.addEventListener("webglcontextrestored", () => {
    contextLost = false;
    if (!logoMesh) return;
    container.classList.add("is-ready");
    if (reduceMotion && camera) renderer.render(scene, camera);
  });

  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
  scene.add(camera);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envMap = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();

  scene.environment = envMap;

  const key = new THREE.DirectionalLight(0xffffff, 0.78);
  key.position.set(3, 4, 5);
  scene.add(key);

  const rim = new THREE.DirectionalLight(0xd8e4ff, 0.52);
  rim.position.set(-4, -1, 3);
  scene.add(rim);

  const fill = new THREE.DirectionalLight(0xffffff, 0.22);
  fill.position.set(0, -3, 2);
  scene.add(fill);

  return scene;
}

/**
 * Metallic extruded 3D mark — the brand in the top-left corner (it links home), slow spin, optional mouse tilt.
 * Resolves once the SVG mesh is built and the first frame is ready.
 * @param {string} [containerSelector]
 * @returns {Promise<void>}
 */
export function initLogo3d(containerSelector = "#logo-canvas") {
  return new Promise((resolve) => {
    const container = document.querySelector(containerSelector);
    if (!container) {
      resolve();
      return;
    }

    containerEl = container;
    reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    viewportRatio = VIEWPORT_WIDTH_RATIO;

    if (!reduceMotion) {
      window.addEventListener("mousemove", onMouseMove, { passive: true });
    }

    const scene = setupScene(container);
    clock = new THREE.Clock();
    resize(container);
    window.addEventListener("resize", () => resize(container));

    if (!reduceMotion) {
      animate();
    }

    const loader = new SVGLoader();
    loader.load(
      logoUrl,
      (data) => {
        logoMesh = buildLogoMesh(data.paths);
        scene.add(logoMesh);

        resize(container);

        if (reduceMotion && renderer && camera) {
          /* No spin: show it at a three-quarter angle so the depth still reads. */
          logoMesh.rotation.y = -0.5;
          renderer.render(scene, camera);
        }

        if (!contextLost) container.classList.add("is-ready");
        resolve();
      },
      undefined,
      (err) => {
        console.error("logo3d: failed to load the mark", err);
        resolve();
      }
    );
  });
}
