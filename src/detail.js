import gsap from "gsap";
import { bindCursorTargets } from "./cursor.js";
import * as tileTransition from "./tile-transition3d.js";
import { getCatalog } from "./data/works-api.js";
import { createVimeoMedia } from "./vimeo-media.js";
import { createYouTubeMedia } from "./youtube-media.js";
import { vimeoRef } from "./data/vimeo.js";
import { youtubeId } from "./data/youtube.js";
import "./detail-case.css";

let detailEl = null;
let isOpen = false;
let isClosing = false;
let openTile = null;
/** When the detail last opened (performance.now), and how long the opening tap's own click is ignored (ms). */
let openedAt = -Infinity;
const OPENING_TAP_MS = 450;
let onOpenCb = null;
let onCloseCb = null;
let activeTween = null;
let playerCleanup = null;
let iframeReady = false;
let playerRevealQueued = false;

/* The work on show, and the ones Prev / Next walk through */
/** @type {ReturnType<typeof workFromProject> | null} */
let currentWork = null;
let navList = [];
/** Set by an opener that keeps its own source in step (the Works wheel). */
let changeCb = null;
let switchTween = null;
let stillsToken = 0;

/** Frames taken from the film for the strip under it. */
const STILL_COUNT = 4;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const EASE = {
  out: "expo.out",
  in: "power3.in",
  inOut: "power3.inOut",
  soft: "power2.out",
};

const DUR = {
  /* The tile's flight to the stage, and back to the grid */
  open: 0.95,
  close: 0.8,
  backdropOpen: 0.7,
  backdropClose: 0.6,
  ui: 0.75,
  playerReveal: 0.55,
  /* The flyer lets go once it has landed */
  landFade: 0.16,
  chromeStagger: 0.07,
};

/* The film takes over from the cover once the tile has landed */
const PLAYER_REVEAL_AT = DUR.open + 0.04;

export function initDetail({ onOpen, onClose } = {}) {
  onOpenCb = onOpen;
  onCloseCb = onClose;
}

function isReduced() {
  return reducedMotion.matches;
}

function motionDur(full) {
  return isReduced() ? 0.01 : full;
}

function killActive() {
  if (activeTween) {
    activeTween.kill();
    activeTween = null;
  }
  tileTransition.killTransition();
}

function formatTime(seconds) {
  if (!seconds || !Number.isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** `hidden` as an attribute: the IDL property does not exist on SVG icons. */
function setHidden(el, hidden) {
  el?.toggleAttribute("hidden", Boolean(hidden));
}

function destroyPlayer() {
  playerCleanup?.();
  playerCleanup = null;
}

function rectToBox(rect) {
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
}

/* Only the picture leaves the grid: the tile's caption stays where it is */
function sourceMedia(tileEl) {
  return tileEl?.querySelector(".tile__media") ?? tileEl;
}

function hideSourceTile(tileEl) {
  gsap.set(sourceMedia(tileEl), { visibility: "hidden" });
}

function showSourceTile(tileEl) {
  if (!tileEl) return;
  gsap.set(sourceMedia(tileEl), { clearProps: "visibility" });
}

function revealPlayer(posterEl) {
  const mediaEl =
    detailEl?.querySelector(".detail__player-iframe") ||
    detailEl?.querySelector(".detail__player-video");
  if (!mediaEl || !iframeReady) return;
  gsap.killTweensOf([mediaEl, posterEl]);
  gsap.to(mediaEl, {
    opacity: 1,
    duration: motionDur(DUR.playerReveal),
    ease: EASE.out,
  });
  gsap.to(posterEl, {
    autoAlpha: 0,
    duration: motionDur(DUR.playerReveal),
    ease: EASE.out,
  });
}

function queuePlayerReveal(posterEl) {
  playerRevealQueued = true;
  revealPlayer(posterEl);
}

/**
 * Recreo player — the site's own chrome over the film.
 *
 * `source` says where the film comes from:
 *   { src }    a self-hosted file (reels, films uploaded from /cms) → <video>
 *   { vimeo }  a film streamed from Vimeo → Vimeo's player with its bar hidden,
 *              driven through vimeo-media.js so the same chrome works for both.
 *   { youtube } the same from YouTube, through youtube-media.js.
 *              On touch screens Vimeo keeps its own bar instead: there the tap
 *              that starts the sound has to land inside Vimeo's player.
 */
function createVideoPlayer(container, source, title, posterEl) {
  destroyPlayer();
  container.innerHTML = "";
  iframeReady = false;
  playerRevealQueued = false;

  const src = source.src || "";
  const isCoarse = window.matchMedia("(pointer: coarse)").matches;
  const streamed = Boolean(source.vimeo || source.youtube);
  const nativeControls = streamed && isCoarse;
  const streamOpts = { title: title || "Recreo", nativeControls };
  /* (Named for the first service it wrapped: it is whichever stand-in is in use) */
  const vimeoMedia = source.youtube
    ? createYouTubeMedia(source.youtube, streamOpts)
    : source.vimeo
      ? createVimeoMedia(source.vimeo, streamOpts)
      : null;

  const frame = document.createElement("div");
  frame.className = "detail__player-frame is-loading";
  frame.classList.toggle("detail__player-frame--vimeo", Boolean(source.vimeo) && !source.youtube);
  frame.classList.toggle("detail__player-frame--youtube", Boolean(source.youtube));
  frame.classList.toggle("detail__player-frame--native", nativeControls);
  frame.setAttribute("role", "region");
  frame.setAttribute("aria-label", `Reproductor: ${title || "Recreo"}`);
  frame.tabIndex = 0;

  /* `video` is what the controls below talk to: the <video> itself, or the
     Vimeo stand-in with the same play / pause / time / events. `mediaEl` is
     what goes in the page. */
  const video = vimeoMedia ?? document.createElement("video");
  const mediaEl = vimeoMedia ? vimeoMedia.el : video;
  mediaEl.className = "detail__player-video detail__player-iframe";
  if (!vimeoMedia) {
    video.playsInline = true;
    video.preload = "auto";
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    if (posterEl?.src) video.poster = posterEl.src;
    video.src = src;
  }

  const scrim = document.createElement("div");
  scrim.className = "detail__player-scrim";
  scrim.setAttribute("aria-hidden", "true");

  const status = document.createElement("div");
  status.className = "detail__player-status";
  status.innerHTML = `
    <div class="detail__player-loading" aria-live="polite" aria-busy="true">
      <span class="detail__player-loading-bar" aria-hidden="true"></span>
      <span class="detail__player-loading-label">Cargando</span>
    </div>
    <div class="detail__player-error" hidden>
      <p class="detail__player-error-title">No se pudo cargar</p>
      <button type="button" class="detail__player-retry" data-cursor="Retry">Reintentar</button>
    </div>`;

  const chrome = document.createElement("div");
  chrome.className = "detail__player-chrome";
  chrome.innerHTML = `
    <button type="button" class="detail__hit" aria-label="Reproducir o pausar" tabindex="-1"></button>
    <button type="button" class="detail__ctrl detail__ctrl--center" aria-label="Reproducir" data-cursor="Play">
      <span class="detail__ctrl-mark" aria-hidden="true">
        <svg class="detail__ctrl-icon detail__ctrl-icon--play-lg" viewBox="0 0 24 24"><path d="M8.2 5.4v13.2L18.8 12z" fill="currentColor"/></svg>
      </span>
    </button>
    <div class="detail__player-bottom">
      <div class="detail__player-bar">
        <div class="detail__progress">
          <div class="detail__progress-track" aria-hidden="true">
            <div class="detail__progress-buffer"></div>
            <div class="detail__progress-fill"></div>
          </div>
          <input type="range" class="detail__progress-input" min="0" max="1" step="0.001" value="0" aria-label="Progreso del vídeo" />
        </div>
        <div class="detail__player-controls">
          <button type="button" class="detail__ctrl detail__ctrl--play" aria-label="Reproducir" data-cursor="Play">
            <svg class="detail__ctrl-icon detail__ctrl-icon--play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>
            <svg class="detail__ctrl-icon detail__ctrl-icon--pause" viewBox="0 0 24 24" aria-hidden="true" hidden><rect x="6.5" y="5" width="3" height="14" fill="currentColor"/><rect x="14.5" y="5" width="3" height="14" fill="currentColor"/></svg>
          </button>
          <span class="detail__time">
            <span class="detail__time-current">0:00</span><span class="detail__time-sep">—</span><span class="detail__time-duration">0:00</span>
          </span>
          <div class="detail__player-actions">
            <button type="button" class="detail__ctrl detail__ctrl--mute" aria-label="Silenciar" data-cursor="Mute">
              <svg class="detail__ctrl-icon detail__ctrl-icon--vol" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h3.6L12 19.2V4.8L7.6 9H4zm9.2 3c0-1.5-.8-2.8-2-3.5v7c1.2-.7 2-2 2-3.5z" fill="currentColor"/><path d="M13.2 4.5v1.6c2.7.9 4.6 3.4 4.6 6.4s-1.9 5.5-4.6 6.4v1.6c3.6-1 6.2-4.3 6.2-8s-2.6-7-6.2-8z" fill="currentColor"/></svg>
              <svg class="detail__ctrl-icon detail__ctrl-icon--muted" viewBox="0 0 24 24" aria-hidden="true" hidden><path d="M3.4 3.4l17.2 17.2-.9.9-2.9-2.9L12 19.2v-4.6L8.2 11H4V9h3.6L12 4.8v3.4L2.5 2.5z" fill="currentColor"/><path d="M15.4 9.1l1.2-1.2c1.3 1.1 2.2 2.8 2.2 4.6 0 .7-.1 1.3-.3 1.9l-1.3-1.3c.1-.2.2-.4.2-.6 0-1.5-.8-2.8-2-3.4z" fill="currentColor"/></svg>
            </button>
            <button type="button" class="detail__ctrl detail__ctrl--fs" aria-label="Pantalla completa" data-cursor="Full">
              <svg class="detail__ctrl-icon detail__ctrl-icon--fs" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5v1.6H5.6V9H4zm10 0V5.6H18.4V4H14v5h0zm0 6h0v5h4.4v-1.6H15.6V15H14zM4 15h1.6v3.4H9V20H4v-5z" fill="currentColor"/></svg>
              <svg class="detail__ctrl-icon detail__ctrl-icon--fs-exit" viewBox="0 0 24 24" aria-hidden="true" hidden><path d="M8.5 4v4.5H4V7h3V4h1.5zM16 4h1.5v3H21v1.5h-4.5V4zM4 16.5H8.5V21H7v-3H4v-1.5zM16.5 16.5H21V18h-3v3h-1.5v-4.5z" fill="currentColor"/></svg>
            </button>
          </div>
        </div>
      </div>
    </div>`;

  frame.appendChild(mediaEl);
  frame.appendChild(scrim);
  frame.appendChild(status);
  frame.appendChild(chrome);
  container.appendChild(frame);
  bindCursorTargets(frame);

  const playBtn = chrome.querySelector(".detail__ctrl--play");
  const centerPlayBtn = chrome.querySelector(".detail__ctrl--center");
  const hitBtn = chrome.querySelector(".detail__hit");
  const muteBtn = chrome.querySelector(".detail__ctrl--mute");
  const fsBtn = chrome.querySelector(".detail__ctrl--fs");
  const progressInput = chrome.querySelector(".detail__progress-input");
  const progressFill = chrome.querySelector(".detail__progress-fill");
  const progressBuffer = chrome.querySelector(".detail__progress-buffer");
  const timeCurrent = chrome.querySelector(".detail__time-current");
  const timeDuration = chrome.querySelector(".detail__time-duration");
  const iconPlay = chrome.querySelector(".detail__ctrl-icon--play");
  const iconPause = chrome.querySelector(".detail__ctrl-icon--pause");
  const iconVol = chrome.querySelector(".detail__ctrl-icon--vol");
  const iconMuted = chrome.querySelector(".detail__ctrl-icon--muted");
  const iconFs = chrome.querySelector(".detail__ctrl-icon--fs");
  const iconFsExit = chrome.querySelector(".detail__ctrl-icon--fs-exit");
  const errorEl = status.querySelector(".detail__player-error");
  const loadingEl = status.querySelector(".detail__player-loading");
  const retryBtn = status.querySelector(".detail__player-retry");

  let scrubbing = false;
  let idleTimer = null;
  let destroyed = false;

  const duration = () => (Number.isFinite(video.duration) ? video.duration : 0);

  const setProgressRatio = (ratio) => {
    const clamped = gsap.utils.clamp(0, 1, ratio || 0);
    progressFill.style.transform = `scaleX(${clamped})`;
    progressInput.value = String(clamped);
  };

  const setPlaying = (playing) => {
    const label = playing ? "Pausar" : "Reproducir";
    playBtn.setAttribute("aria-label", label);
    centerPlayBtn.setAttribute("aria-label", label);
    hitBtn.setAttribute("aria-label", label);
    setHidden(iconPlay, playing);
    setHidden(iconPause, !playing);
    chrome.classList.toggle("is-playing", playing);
    centerPlayBtn.dataset.cursor = playing ? "Pause" : "Play";
  };

  const setMuted = (muted) => {
    muteBtn.setAttribute("aria-label", muted ? "Activar sonido" : "Silenciar");
    muteBtn.dataset.cursor = muted ? "Unmute" : "Mute";
    setHidden(iconVol, muted);
    setHidden(iconMuted, !muted);
  };

  const setFullscreenUi = (active) => {
    fsBtn.setAttribute("aria-label", active ? "Salir de pantalla completa" : "Pantalla completa");
    fsBtn.dataset.cursor = active ? "Exit" : "Full";
    setHidden(iconFs, active);
    setHidden(iconFsExit, !active);
    frame.classList.toggle("is-fullscreen", active);
  };

  const setLoading = (loading) => {
    frame.classList.toggle("is-loading", loading);
    loadingEl.hidden = !loading;
    loadingEl.setAttribute("aria-busy", loading ? "true" : "false");
  };

  const setError = (errored) => {
    frame.classList.toggle("is-error", errored);
    errorEl.hidden = !errored;
    if (errored) {
      setLoading(false);
      frame.classList.remove("is-buffering");
      chrome.classList.add("is-visible");
    }
  };

  const showChrome = () => {
    chrome.classList.add("is-visible");
    chrome.classList.remove("is-idle");
    clearTimeout(idleTimer);
    if (!isCoarse) {
      idleTimer = setTimeout(() => {
        if (chrome.classList.contains("is-playing") && !frame.classList.contains("is-loading")) {
          chrome.classList.remove("is-visible");
          chrome.classList.add("is-idle");
        }
      }, 2400);
    }
  };

  const togglePlay = () => {
    if (destroyed || frame.classList.contains("is-error")) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  };

  const toggleMute = () => {
    video.muted = !video.muted;
    if (!video.muted && video.volume === 0) video.volume = 1;
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === frame) {
        await document.exitFullscreen();
      } else if (frame.requestFullscreen) {
        await frame.requestFullscreen();
      } else if (video.webkitEnterFullscreen) {
        /* iOS Safari: only the <video> itself can go fullscreen */
        video.webkitEnterFullscreen();
      } else if (vimeoMedia) {
        vimeoMedia.requestFullscreen();
      }
    } catch {
      /* fullscreen unavailable */
    }
  };

  const seekBy = (delta) => {
    const total = duration();
    if (!total) return;
    video.currentTime = gsap.utils.clamp(0, total, video.currentTime + delta);
  };

  playBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    togglePlay();
  });
  centerPlayBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    togglePlay();
  });
  hitBtn.addEventListener("click", togglePlay);

  muteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMute();
  });

  fsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleFullscreen();
  });

  progressInput.addEventListener("pointerdown", () => {
    scrubbing = true;
    showChrome();
  });
  progressInput.addEventListener("input", () => {
    const ratio = parseFloat(progressInput.value);
    setProgressRatio(ratio);
    timeCurrent.textContent = formatTime(ratio * duration());
  });
  const commitSeek = () => {
    const ratio = parseFloat(progressInput.value);
    const total = duration();
    if (total) video.currentTime = ratio * total;
    scrubbing = false;
  };
  progressInput.addEventListener("change", commitSeek);
  progressInput.addEventListener("pointerup", () => {
    if (scrubbing) commitSeek();
  });

  const onFsChange = () => {
    setFullscreenUi(document.fullscreenElement === frame);
  };
  document.addEventListener("fullscreenchange", onFsChange);

  const onKeydown = (e) => {
    if (!isOpen || destroyed) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
    if (e.key === " " || e.key === "k" || e.key === "K") {
      e.preventDefault();
      togglePlay();
      showChrome();
    } else if (e.key === "m" || e.key === "M") {
      e.preventDefault();
      toggleMute();
      showChrome();
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      toggleFullscreen();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seekBy(-5);
      showChrome();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      seekBy(5);
      showChrome();
    }
  };
  window.addEventListener("keydown", onKeydown);

  frame.addEventListener("pointermove", showChrome);
  frame.addEventListener("pointerenter", showChrome);
  frame.addEventListener("pointerleave", () => {
    if (!isCoarse && chrome.classList.contains("is-playing")) {
      chrome.classList.remove("is-visible");
      chrome.classList.add("is-idle");
    }
  });
  if (isCoarse) chrome.classList.add("is-visible");

  retryBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (destroyed) return;
    const wasQueued = playerRevealQueued;
    createVideoPlayer(container, source, title, posterEl);
    if (wasQueued) queuePlayerReveal(posterEl);
  });

  video.addEventListener("play", () => {
    setPlaying(true);
    setLoading(false);
    showChrome();
  });
  video.addEventListener("pause", () => {
    setPlaying(false);
    chrome.classList.add("is-visible");
    chrome.classList.remove("is-idle");
    clearTimeout(idleTimer);
  });
  video.addEventListener("waiting", () => {
    if (!chrome.classList.contains("is-playing")) setLoading(true);
    else frame.classList.add("is-buffering");
  });
  const onCanPlay = () => {
    setLoading(false);
    frame.classList.remove("is-buffering");
  };
  video.addEventListener("playing", onCanPlay);
  video.addEventListener("canplay", onCanPlay);
  video.addEventListener("durationchange", () => {
    timeDuration.textContent = formatTime(duration());
  });
  video.addEventListener("timeupdate", () => {
    const total = duration();
    if (scrubbing || !total) return;
    setProgressRatio(video.currentTime / total);
    timeCurrent.textContent = formatTime(video.currentTime);
  });
  video.addEventListener("progress", () => {
    let ratio;
    if (vimeoMedia) {
      ratio = vimeoMedia.bufferedRatio;
    } else {
      const total = duration();
      if (!total || !video.buffered.length) return;
      ratio = video.buffered.end(video.buffered.length - 1) / total;
    }
    progressBuffer.style.transform = `scaleX(${gsap.utils.clamp(0, 1, ratio)})`;
  });
  video.addEventListener("volumechange", () => setMuted(video.muted || video.volume === 0));
  video.addEventListener("ended", () => {
    setPlaying(false);
    showChrome();
  });

  /* A film whose shape is not the frame's is fitted inside it with bars at the
     sides (or top and bottom). The controls keep to the picture, not the bars. */
  const fitChromeToPicture = () => {
    if (destroyed) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const box = frame.getBoundingClientRect();
    let insetX = 0;
    let insetY = 0;
    if (vw && vh && box.width && box.height) {
      const film = vw / vh;
      const shape = box.width / box.height;
      if (film < shape) insetX = (box.width - box.height * film) / 2;
      else insetY = (box.height - box.width / film) / 2;
    }
    /* Under a pixel is rounding, not a bar */
    frame.style.setProperty("--picture-inset-x", `${insetX < 1 ? 0 : insetX.toFixed(1)}px`);
    frame.style.setProperty("--picture-inset-y", `${insetY < 1 ? 0 : insetY.toFixed(1)}px`);
  };
  video.addEventListener("loadedmetadata", fitChromeToPicture);
  video.addEventListener("resize", fitChromeToPicture);
  const frameResize =
    typeof ResizeObserver === "function" ? new ResizeObserver(fitChromeToPicture) : null;
  frameResize?.observe(frame);

  gsap.set(mediaEl, { opacity: 0 });
  setProgressRatio(0);
  setMuted(false);

  const onReady = () => {
    if (destroyed) return;
    timeDuration.textContent = formatTime(duration());
    setLoading(false);
    setError(false);
    iframeReady = true;
    if (playerRevealQueued) revealPlayer(posterEl);
    video.play().catch(() => {
      /* autoplay with sound blocked — the visitor starts it with the play button */
    });
    showChrome();
  };

  if (video.readyState >= 2) onReady();
  else video.addEventListener("loadeddata", onReady, { once: true });
  video.addEventListener("error", () => {
    if (!destroyed) setError(true);
  });

  playerCleanup = () => {
    destroyed = true;
    clearTimeout(idleTimer);
    frameResize?.disconnect();
    document.removeEventListener("fullscreenchange", onFsChange);
    window.removeEventListener("keydown", onKeydown);
    if (document.fullscreenElement === frame) {
      document.exitFullscreen().catch(() => {});
    }
    if (vimeoMedia) {
      vimeoMedia.destroy();
    } else {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    container.innerHTML = "";
    iframeReady = false;
    playerRevealQueued = false;
  };
}

/* ---------- The work being shown ---------- */

function clampAspect(value) {
  return gsap.utils.clamp(0.45, 2.4, Number(value) > 0 ? Number(value) : 16 / 9);
}

/** Works the detail can show: own films, and reels that have their file. */
export function isWorkOpenable(p) {
  return isOpenable(p);
}

function isOpenable(p) {
  return Boolean(p) && (p.source !== "instagram" || Boolean(p.video));
}

/** What the detail needs to know about a work, from a catalog entry. */
function workFromProject(p) {
  const isReel = p.source === "instagram";
  return {
    id: String(p.id ?? ""),
    name: p.name || "",
    meta: p.meta || "",
    caption: p.caption || p.description || "",
    client: p.client || "",
    year: p.year || "",
    credits: p.credits || "",
    video: p.video || "",
    /* Streamed from Vimeo when the work has no file of its own */
    youtube: p.video ? "" : youtubeId(p.youtube),
    vimeo: p.video || youtubeId(p.youtube) ? "" : vimeoRef(p.vimeo),
    poster: p.img || (Array.isArray(p.images) ? p.images[0] : "") || "",
    alt: p.name ? `Fotograma de ${p.name}` : "",
    igUrl: isReel ? p.url || "" : "",
    url: isReel ? "" : p.url || "",
    aspect: clampAspect(p.aspect),
  };
}

/** The same, from the tile that was clicked (catalog first, the tile's own data as fallback). */
function workFromTile(tileEl) {
  const id = tileEl.dataset.workId ?? "";
  const entry = id
    ? getCatalog().find((p) => String(p.id) === String(id))
    : null;
  const work = entry
    ? workFromProject(entry)
    : {
        id: String(id),
        name: tileEl.dataset.name ?? "",
        meta: tileEl.dataset.meta ?? "",
        caption: tileEl.dataset.caption ?? "",
        client: "",
        year: "",
        credits: "",
        video: tileEl.dataset.video ?? "",
        youtube: tileEl.dataset.video ? "" : youtubeId(tileEl.dataset.youtube),
        vimeo:
          tileEl.dataset.video || tileEl.dataset.youtube ? "" : vimeoRef(tileEl.dataset.vimeo),
        poster: "",
        alt: "",
        igUrl: tileEl.dataset.instagramUrl ?? "",
        url: tileEl.dataset.url ?? "",
        aspect: 16 / 9,
      };

  /* What the tile is showing wins for cover and proportion: the flight lands on it */
  const img =
    tileEl.querySelector(".tile__media img.is-active") ||
    tileEl.querySelector(".tile__media img");
  if (img?.src) work.poster = img.src;
  if (img?.alt) work.alt = img.alt;
  work.aspect = getTileAspect(tileEl);
  return work;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Client, year and credits ("Role: Name" per line) as label / value pairs. */
function factsHTML(work) {
  const pairs = [];
  if (work.client) pairs.push(["Cliente", work.client]);
  if (work.year) pairs.push(["Año", work.year]);
  String(work.credits || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const cut = line.indexOf(":");
      if (cut > 0) pairs.push([line.slice(0, cut).trim(), line.slice(cut + 1).trim()]);
      else pairs.push(["", line]);
    });
  return pairs
    .map(
      ([label, value]) =>
        `<div class="detail__fact">${label ? `<dt>${escapeHtml(label)}</dt>` : ""}<dd>${escapeHtml(value)}</dd></div>`
    )
    .join("");
}

function parts(el = detailEl) {
  return {
    el,
    stage: el.querySelector(".detail__stage"),
    media: el.querySelector(".detail__media"),
    poster: el.querySelector(".detail__poster"),
    player: el.querySelector(".detail__player"),
    head: el.querySelector(".detail__head"),
    foot: el.querySelector(".detail__foot"),
    titleEl: el.querySelector(".detail__title"),
    metaEl: el.querySelector(".detail__meta"),
    descEl: el.querySelector(".detail__desc"),
    factsEl: el.querySelector(".detail__facts"),
    stillsEl: el.querySelector(".detail__stills"),
    linkEl: el.querySelector(".detail__link"),
    spacer: el.querySelector(".detail__media-spacer"),
    backdrop: el.querySelector(".detail__backdrop"),
    closeBtn: el.querySelector(".detail__close"),
    navEl: el.querySelector(".detail__nav"),
    countEl: el.querySelector(".detail__count"),
  };
}

/** Everything that fades as one when the detail opens, closes or changes work. */
function chromeOf(p) {
  return {
    above: [p.titleEl, p.metaEl],
    below: [p.descEl, p.factsEl, p.stillsEl, p.linkEl],
  };
}

function navIndex(work = currentWork) {
  return work ? navList.findIndex((w) => w.id === work.id) : -1;
}

/** Fill the detail with a work: texts, cover, player, frames strip, counter. */
function renderWork(work) {
  const p = parts();
  currentWork = work;

  p.poster.src = work.poster || "";
  p.poster.alt = work.alt || "";
  p.player.innerHTML = "";

  /* Own file → the site's player on it. A YouTube or Vimeo film → the same
     player on their stream. None → the cover stays as the hero. */
  const playerTitle = work.name || work.meta || "Recreo";
  if (work.video) {
    createVideoPlayer(p.player, { src: work.video }, playerTitle, p.poster);
  } else if (work.youtube) {
    createVideoPlayer(p.player, { youtube: work.youtube }, playerTitle, p.poster);
  } else if (work.vimeo) {
    createVideoPlayer(p.player, { vimeo: work.vimeo }, playerTitle, p.poster);
  } else {
    destroyPlayer();
  }
  p.el.classList.toggle("detail--no-video", !work.video && !work.vimeo && !work.youtube);

  p.titleEl.textContent = work.name || (work.igUrl && work.video ? "Reel" : "");
  p.metaEl.textContent = work.meta;

  /* Only what the work really has: no stock description */
  p.descEl.textContent = work.caption;
  p.descEl.hidden = !work.caption;
  const facts = factsHTML(work);
  p.factsEl.innerHTML = facts;
  p.factsEl.hidden = !facts;

  const external = work.igUrl || work.url;
  p.linkEl.hidden = !external;
  if (external) {
    p.linkEl.href = external;
    p.linkEl.textContent = work.igUrl ? "Ver en Instagram" : "Ver proyecto";
  } else {
    p.linkEl.removeAttribute("href");
    p.linkEl.textContent = "";
  }

  p.stillsEl.innerHTML = "";
  p.stillsEl.hidden = !work.video;
  p.stillsEl.style.setProperty("--still-ar", String(work.aspect));
  scheduleStills(work);

  const index = navIndex(work);
  const many = index >= 0 && navList.length > 1;
  p.navEl.hidden = !many;
  if (many) {
    const pad = (n) => String(n).padStart(2, "0");
    p.countEl.textContent = `(${pad(index + 1)} / ${pad(navList.length)})`;
  }

  if (p.spacer) p.spacer.style.aspectRatio = `${work.aspect}`;
}

/**
 * Place the stage for a work. The foot is measured once it is filled, so a
 * work with frames or credits gets the room it needs and the film gives a
 * little; a work with nothing under it keeps the film as large as before.
 */
function layoutFor(work) {
  const { stage, head, foot } = parts();
  const place = (m) => {
    /* The stage's own flow must match the numbers the media box is placed with */
    head.style.minHeight = `${m.headReserve}px`;
    gsap.set(stage, {
      position: "fixed",
      top: m.stage.top,
      left: m.stage.left,
      width: m.stage.width,
      gap: `${m.stageGap}px`,
      zIndex: 91,
    });
  };

  let metrics = layoutMetrics(work.aspect);
  place(metrics);
  const need = Math.ceil(foot.offsetHeight);
  if (need > metrics.footReserve + 1) {
    metrics = layoutMetrics(work.aspect, need);
    place(metrics);
  }
  return metrics;
}

/* ---------- Frames strip: four moments of the film, each one a way in ---------- */

function once(target, type, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("timeout"));
    }, timeoutMs);
    const ok = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error("media error"));
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(type, ok);
      target.removeEventListener("error", fail);
    };
    target.addEventListener(type, ok, { once: true });
    target.addEventListener("error", fail, { once: true });
  });
}

function scheduleStills(work) {
  const token = ++stillsToken;
  if (!work.video) return;
  /* After the film itself has had a moment to start loading */
  window.setTimeout(() => {
    if (token === stillsToken && isOpen && !isClosing) buildStills(work, token);
  }, 1100);
}

async function buildStills(work, token) {
  const host = detailEl?.querySelector(".detail__stills");
  if (!host) return;

  const probe = document.createElement("video");
  probe.muted = true;
  probe.playsInline = true;
  probe.preload = "auto";
  probe.src = work.video;

  try {
    if (probe.readyState < 1) await once(probe, "loadedmetadata", 10_000);
    const duration = probe.duration;
    if (!Number.isFinite(duration) || duration < 2 || !probe.videoWidth) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const height = Math.round((host.clientHeight || 56) * dpr);
    const width = Math.round(height * (probe.videoWidth / probe.videoHeight));

    for (let i = 0; i < STILL_COUNT; i += 1) {
      if (token !== stillsToken) return;
      const t = (duration * (i + 0.5)) / STILL_COUNT;
      probe.currentTime = t;
      await once(probe, "seeked", 10_000);
      if (token !== stillsToken) return;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "detail__still";
      btn.dataset.time = t.toFixed(2);
      btn.dataset.cursor = "Play";
      btn.setAttribute("aria-label", `Ir al minuto ${formatTime(t)}`);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")?.drawImage(probe, 0, 0, width, height);
      btn.appendChild(canvas);
      host.appendChild(btn);
      bindCursorTargets(host);
      if (!isReduced()) {
        gsap.from(btn, { autoAlpha: 0, y: 6, duration: 0.45, ease: EASE.out });
      }
    }
  } catch {
    /* No frames: the strip just stays empty */
  } finally {
    probe.removeAttribute("src");
    probe.load();
  }
}

function playFrom(seconds) {
  const video = detailEl?.querySelector(".detail__player-video");
  if (!video || !Number.isFinite(seconds)) return;
  video.currentTime = seconds;
  video.play().catch(() => {});
}

/* ---------- Prev / Next: another work without leaving the detail ---------- */

/** On the home grid: the tile of a work nearest the middle of the view. */
export function nearestGridTile(workId) {
  let best = null;
  let bestDist = Infinity;
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  document.querySelectorAll(".patio__plane .tile").forEach((tile) => {
    if (tile.dataset.workId !== String(workId)) return;
    const r = tile.getBoundingClientRect();
    const dist = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy);
    if (dist < bestDist) {
      bestDist = dist;
      best = tile;
    }
  });
  return best;
}

/** Where the film will fly back to when the detail closes now follows the work. */
function retarget(work) {
  if (changeCb) {
    changeCb(work);
    return;
  }
  const tile = nearestGridTile(work.id);
  if (!tile || tile === openTile) return;
  showSourceTile(openTile);
  hideSourceTile(tile);
  openTile = tile;
  onOpenCb?.(tile);
}

function step(dir) {
  if (!isOpen || isClosing) return;
  /* Pressed again before the last change settled: finish that one and move on */
  if (switchTween) {
    switchTween.progress(1);
    switchTween = null;
  }
  const index = navIndex();
  const n = navList.length;
  if (index < 0 || n < 2) return;
  const next = navList[(((index + dir) % n) + n) % n];

  /* Still arriving: let the film land first */
  if (activeTween) activeTween.progress(1);
  tileTransition.hide();

  const p = parts();
  const { above, below } = chromeOf(p);
  const swap = () => {
    renderWork(next);
    const metrics = layoutFor(next);
    gsap.set(p.media, { ...metrics.media });
    gsap.set(p.poster, { autoAlpha: 1 });
    gsap.set(p.player, { autoAlpha: 1 });
    retarget(next);
    window.dispatchEvent(
      new CustomEvent("recreo:detail-change", { detail: { id: next.id } })
    );
  };

  if (isReduced()) {
    swap();
    queuePlayerReveal(p.poster);
    return;
  }

  const shift = Math.min(64, window.innerWidth * 0.06) * dir;
  switchTween = gsap.timeline({
    onComplete: () => {
      switchTween = null;
    },
  });
  switchTween
    .to(above, { autoAlpha: 0, y: -10, duration: 0.2, ease: EASE.in }, 0)
    .to(below, { autoAlpha: 0, y: 10, duration: 0.2, ease: EASE.in }, 0)
    .to(p.media, { autoAlpha: 0, x: -shift, duration: 0.24, ease: "power2.in" }, 0)
    .add(() => {
      swap();
      gsap.set(p.media, { x: shift });
    })
    .to(p.media, { autoAlpha: 1, x: 0, duration: 0.55, ease: EASE.out, clearProps: "x" })
    .to(above, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.05, ease: EASE.out }, "<0.06")
    .to(below, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.05, ease: EASE.out }, "<0.06")
    .add(() => queuePlayerReveal(p.poster), "<0.2");
}

function buildDetail() {
  if (detailEl?.querySelector(".detail__stage")) return detailEl;
  if (detailEl) {
    detailEl.remove();
    detailEl = null;
  }

  detailEl = document.createElement("div");
  detailEl.className = "detail";
  detailEl.innerHTML = `
    <div class="detail__backdrop" data-detail-close></div>
    <div class="detail__stage">
      <header class="detail__head">
        <h2 class="detail__title"></h2>
        <p class="detail__meta"></p>
      </header>
      <div class="detail__media-spacer" aria-hidden="true"></div>
      <footer class="detail__foot">
        <div class="detail__text">
          <p class="detail__desc" hidden></p>
          <dl class="detail__facts" hidden></dl>
        </div>
        <div class="detail__side">
          <div class="detail__stills" role="group" aria-label="Momentos del vídeo" hidden></div>
          <a class="detail__link" target="_blank" rel="noopener" hidden></a>
        </div>
      </footer>
      <div class="detail__media">
        <img class="detail__poster" alt="" />
        <div class="detail__player"></div>
      </div>
    </div>
    <nav class="detail__nav" aria-label="Otros trabajos" hidden>
      <button class="detail__step detail__step--prev" type="button" aria-label="Trabajo anterior" data-cursor="Prev" data-detail-prev>Prev</button>
      <p class="detail__count" aria-live="polite"></p>
      <button class="detail__step detail__step--next" type="button" aria-label="Trabajo siguiente" data-cursor="Next" data-detail-next>Next</button>
    </nav>
    <button class="detail__close" type="button" aria-label="Cerrar" data-cursor="Cerrar" data-detail-close>
      <svg viewBox="0 0 24 24" aria-hidden="true" class="detail__close-icon">
        <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square"/>
      </svg>
    </button>`;

  document.body.appendChild(detailEl);
  bindCursorTargets(detailEl);

  /* A tap on a tile opens the detail on pointerup; on a touch screen the
     browser then sends the click of that same tap, which now lands on the
     detail (its backdrop closes it). That click is not for the detail. */
  detailEl.addEventListener(
    "click",
    (e) => {
      if (performance.now() - openedAt > OPENING_TAP_MS) return;
      e.stopPropagation();
      e.preventDefault();
    },
    true
  );

  detailEl.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const still = e.target.closest(".detail__still");
    if (still) {
      playFrom(Number(still.dataset.time));
      return;
    }
    if (e.target.closest("[data-detail-prev]")) step(-1);
    else if (e.target.closest("[data-detail-next]")) step(1);
    else if (e.target.closest("[data-detail-close]")) closeDetail();
  });
  window.addEventListener("keydown", (e) => {
    if (!isOpen) return;
    if (e.key === "Escape") {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
        return;
      }
      closeDetail();
      return;
    }
    if (document.fullscreenElement) return;
    /* Up / down walk through the works (left / right belong to the player when there is one) */
    const sideways = !currentWork?.video && !currentWork?.vimeo && !currentWork?.youtube;
    if (e.key === "ArrowDown" || e.key === "PageDown" || (sideways && e.key === "ArrowRight")) {
      e.preventDefault();
      step(1);
    } else if (e.key === "ArrowUp" || e.key === "PageUp" || (sideways && e.key === "ArrowLeft")) {
      e.preventDefault();
      step(-1);
    }
  });

  return detailEl;
}

/**
 * @param {number} [aspect]
 * @param {number} [footNeed] height the foot's content needs (px), when measured
 */
function layoutMetrics(aspect = 16 / 9, footNeed = 0) {
  const gutter =
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gutter")) || 32;
  const isMobile = window.innerWidth < 800;
  const headReserve = isMobile ? 68 : 52;
  const footBase = isMobile ? 96 : 68;
  /* Room the foot may take from the film, at most */
  const footReserve = Math.min(
    Math.max(footBase, footNeed),
    Math.max(footBase, window.innerHeight * (isMobile ? 0.3 : 0.26))
  );
  /* Small screens: Prev / Next sit in a dock along the bottom edge */
  const dockReserve = isMobile ? 44 : 0;
  const stageGap = isMobile ? 12 : 14;
  const vPad = gutter * 0.75;
  const ratio = gsap.utils.clamp(0.45, 2.4, aspect || 16 / 9);

  const availW = window.innerWidth - gutter * 2;
  const availH = window.innerHeight - vPad * 2 - dockReserve;
  const maxMediaH = availH - headReserve - footReserve - stageGap * 2;
  const maxMediaW = Math.min(window.innerWidth * (isMobile ? 0.94 : 0.72), availW);

  let width = maxMediaW;
  let height = width / ratio;
  if (height > maxMediaH) {
    height = maxMediaH;
    width = height * ratio;
  }
  // Portrait: prefer height-first so tall work fills the stage.
  if (ratio < 1) {
    height = Math.min(maxMediaH, availH * (isMobile ? 0.62 : 0.72));
    width = height * ratio;
    if (width > maxMediaW) {
      width = maxMediaW;
      height = width / ratio;
    }
  }

  const totalStageH = headReserve + stageGap + height + stageGap + footReserve;
  const stageTop = (window.innerHeight - dockReserve - totalStageH) / 2;
  const stageLeft = (window.innerWidth - width) / 2;
  const mediaTop = stageTop + headReserve + stageGap;

  return {
    aspect: ratio,
    headReserve,
    footReserve,
    stageGap,
    stage: { top: stageTop, left: stageLeft, width },
    media: {
      top: mediaTop,
      left: stageLeft,
      width,
      height,
      borderRadius: isMobile ? "4px" : "6px",
    },
  };
}

function getTileAspect(tileEl) {
  const fromData = parseFloat(tileEl?.dataset?.aspect);
  if (fromData > 0) return gsap.utils.clamp(0.45, 2.4, fromData);
  const media = tileEl?.querySelector(".tile__media");
  const img =
    media?.querySelector("img.is-active") || media?.querySelector("img");
  if (img?.naturalWidth && img?.naturalHeight) {
    return gsap.utils.clamp(0.45, 2.4, img.naturalWidth / img.naturalHeight);
  }
  const rect = media?.getBoundingClientRect();
  if (rect?.width && rect?.height) return gsap.utils.clamp(0.45, 2.4, rect.width / rect.height);
  return 16 / 9;
}

/**
 * @param {HTMLElement} tileEl the tile the film flies out of (and back into)
 * @param {object} [opts]
 * @param {object[]} [opts.list] catalog entries Prev / Next walk through (default: every work)
 * @param {(work: { id: string }) => void} [opts.onChange] called when Prev / Next shows
 *   another work, for an opener that moves its own source tile (the Works wheel)
 */
export function openDetail(tileEl, { list, onChange } = {}) {
  if (isOpen || !tileEl) return;

  const el = buildDetail();
  const p = parts(el);
  const { stage, media, poster, player, head, foot, backdrop, closeBtn, navEl } = p;
  const { above, below } = chromeOf(p);
  const reduced = isReduced();

  killActive();
  switchTween?.kill();
  switchTween = null;
  gsap.killTweensOf([el, stage, media, head, foot, poster, backdrop, closeBtn, player, navEl, ...above, ...below]);

  navList = (Array.isArray(list) ? list : getCatalog()).filter(isOpenable).map(workFromProject);
  changeCb = typeof onChange === "function" ? onChange : null;

  const work = workFromTile(tileEl);
  /* Set before the work is rendered: its frames strip only loads for an open detail */
  isOpen = true;
  isClosing = false;
  openTile = tileEl;
  openedAt = performance.now();

  gsap.set(el, { autoAlpha: 1, visibility: "visible" });
  renderWork(work);
  const metrics = layoutFor(work);
  const mediaDest = metrics.media;

  gsap.set(poster, { autoAlpha: 1 });
  gsap.set(player, { autoAlpha: 1 });
  gsap.set(media, {
    position: "fixed",
    ...mediaDest,
    autoAlpha: 0,
    x: 0,
    zIndex: 92,
    force3D: true,
  });

  /* The tile as the grid draws it right now (tilted, foreshortened): the flyer
     starts exactly there and lands exactly on the media box as it was laid out. */
  const landBox = rectToBox(media.getBoundingClientRect());
  const sourceQuad = reduced ? null : tileTransition.measureTile(tileEl);
  const flying = sourceQuad
    ? tileTransition.mount(tileEl, landBox, sourceQuad)
    : false;

  gsap.set([head, foot], { autoAlpha: 1 });
  gsap.set(above, { autoAlpha: 0, y: -14 });
  gsap.set(below, { autoAlpha: 0, y: 12 });
  gsap.set(navEl, { autoAlpha: 0 });
  gsap.set(backdrop, { autoAlpha: 0 });
  gsap.set(closeBtn, { autoAlpha: 0, scale: 0.88, rotation: 0 });

  hideSourceTile(tileEl);

  el.classList.add("is-open");
  document.body.classList.add("detail-open");
  onOpenCb?.(tileEl);
  window.dispatchEvent(
    new CustomEvent("recreo:detail-open", { detail: { id: work.id } })
  );

  if (reduced) {
    gsap.set(backdrop, { autoAlpha: 1 });
    gsap.set(media, { ...mediaDest, autoAlpha: 1 });
    gsap.set([...above, ...below, closeBtn, navEl], { autoAlpha: 1, y: 0, scale: 1, rotation: 0 });
    tileTransition.hide();
    queuePlayerReveal(poster);
    return;
  }

  activeTween = gsap.timeline({
    defaults: { ease: EASE.out },
    onComplete: () => {
      activeTween = null;
    },
  });

  activeTween.addLabel("open", 0);
  /* The grid goes dark as the tile lifts off it */
  activeTween.to(
    backdrop,
    { autoAlpha: 1, duration: DUR.backdropOpen, ease: EASE.soft },
    "open"
  );

  const flyTween = flying
    ? tileTransition.fly({
        from: sourceQuad,
        to: tileTransition.rectQuad(landBox),
        detailRadius: parseFloat(mediaDest.borderRadius) || 0,
        duration: DUR.open,
        ease: tileTransition.EASE_LIFT,
      })
    : null;
  if (flyTween) activeTween.add(flyTween, "open");

  activeTween
    .addLabel("chrome", 0.4)
    .to(above, { autoAlpha: 1, y: 0, duration: DUR.ui, stagger: DUR.chromeStagger }, "chrome")
    .to(
      below,
      { autoAlpha: 1, y: 0, duration: DUR.ui, stagger: DUR.chromeStagger },
      `chrome+=${DUR.chromeStagger * 2}`
    )
    .to(
      closeBtn,
      { autoAlpha: 1, scale: 1, rotation: 0, duration: 0.55 },
      `chrome+=${DUR.chromeStagger * 3}`
    )
    .to(navEl, { autoAlpha: 1, duration: 0.55 }, `chrome+=${DUR.chromeStagger * 4}`)
    /* Landed: the real media box is already underneath when the flyer lets go */
    .addLabel("land", DUR.open)
    .set(media, { autoAlpha: 1 }, "land")
    .add(() => {
      tileTransition.fadeOut({ duration: DUR.landFade });
    }, "land")
    .add(() => queuePlayerReveal(poster), PLAYER_REVEAL_AT);
}

export function closeDetail() {
  if (!isOpen || isClosing || !openTile || !detailEl) return;

  /* Mid-change to another work: settle on it first */
  if (switchTween) {
    switchTween.progress(1);
    switchTween = null;
  }

  const el = detailEl;
  const tile = openTile;
  const p = parts(el);
  const { stage, media, head, foot, poster, player, backdrop, closeBtn, navEl } = p;
  const { above, below } = chromeOf(p);
  const reduced = isReduced();

  isClosing = true;
  stillsToken += 1;
  killActive();
  gsap.killTweensOf([el, stage, media, head, foot, poster, backdrop, closeBtn, player, navEl, ...above, ...below]);
  window.dispatchEvent(new CustomEvent("recreo:detail-close"));

  const finishClose = () => {
    destroyPlayer();
    tileTransition.hide();
    isOpen = false;
    isClosing = false;
    el.classList.remove("is-open");
    gsap.set(el, { autoAlpha: 0, visibility: "hidden" });
    gsap.set(media, {
      clearProps: "top,left,width,height,borderRadius,autoAlpha,force3D,transform",
    });
    document.body.classList.remove("detail-open");
    showSourceTile(tile);
    openTile = null;
    activeTween = null;
    currentWork = null;
    changeCb = null;
    onCloseCb?.();
  };

  const runClose = () => {
    if (reduced) {
      showSourceTile(tile);
      finishClose();
      return;
    }

    /* From where the media box really is, back onto the tile as the grid
       draws it — measured every frame, the grid may still be settling. */
    const mediaBox = rectToBox(media.getBoundingClientRect());
    const flying = tileTransition.mount(
      tile,
      mediaBox,
      tileTransition.rectQuad(mediaBox)
    );

    gsap.set(media, { autoAlpha: 0 });
    gsap.set(poster, { autoAlpha: 1 });

    activeTween = gsap.timeline({
      defaults: { ease: EASE.in },
      onComplete: finishClose,
    });

    activeTween
      .addLabel("dismiss", 0)
      .to(above, { autoAlpha: 0, y: -12, duration: 0.3, stagger: 0.04, ease: EASE.in }, "dismiss")
      .to(below, { autoAlpha: 0, y: 12, duration: 0.3, stagger: 0.03, ease: EASE.in }, "dismiss")
      .to(navEl, { autoAlpha: 0, duration: 0.2 }, "dismiss")
      .to(closeBtn, { autoAlpha: 0, scale: 0.9, rotation: -8, duration: 0.26 }, "dismiss")
      .to(player, { autoAlpha: 0, duration: 0.2, ease: EASE.in }, "dismiss")
      .add(() => destroyPlayer(), 0.26)
      .to(
        backdrop,
        { autoAlpha: 0, duration: DUR.backdropClose, ease: EASE.inOut },
        0.1
      );

    const flyBack = flying
      ? tileTransition.fly({
          from: tileTransition.rectQuad(mediaBox),
          to: () => tileTransition.measureTile(tile),
          toTile: true,
          detailRadius: parseFloat(getComputedStyle(media).borderRadius) || 0,
          duration: DUR.close,
          ease: tileTransition.EASE_RETURN,
        })
      : null;
    if (flyBack) activeTween.add(flyBack, 0.08);

    /* Landed on the grid: the tile's own picture is back before the flyer goes */
    activeTween
      .add(() => showSourceTile(tile))
      .to({}, { duration: 0.05 });
  };

  requestAnimationFrame(() => {
    if (!openTile) return;
    runClose();
  });
}

/** Id of the work on show (null when the detail is closed or closing). */
export function currentWorkId() {
  return isOpen && !isClosing && currentWork ? currentWork.id : null;
}

export function isDetailOpen() {
  return isOpen;
}
