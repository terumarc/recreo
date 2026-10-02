import gsap from "gsap";
import { Flip } from "gsap/Flip";
import { bindCursorTargets } from "./cursor.js";
import * as tileTransition from "./tile-transition3d.js";

gsap.registerPlugin(Flip);

let detailEl = null;
let isOpen = false;
let isClosing = false;
let openTile = null;
let lastFlyerDest = null;
let onOpenCb = null;
let onCloseCb = null;
let activeTween = null;
let playerCleanup = null;
let iframeReady = false;
let playerRevealQueued = false;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const EASE = {
  out: "expo.out",
  in: "power3.in",
  inOut: "power3.inOut",
  soft: "power2.out",
};

const DUR = {
  open: 1.12,
  close: 0.95,
  backdropOpen: 0.85,
  backdropClose: 0.7,
  ui: 0.75,
  playerReveal: 0.55,
  landFade: 0.22,
  chromeStagger: 0.07,
};

const PLAYER_REVEAL_AT = 0.72;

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

function getMediaRect(tileEl) {
  const media = tileEl.querySelector(".tile__media");
  return (media ?? tileEl).getBoundingClientRect();
}

function getTileRect(tileEl) {
  return tileEl.getBoundingClientRect();
}

function rectToBox(rect) {
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
}

function hideSourceTile(tileEl) {
  gsap.set(tileEl, { visibility: "hidden" });
}

function showSourceTile(tileEl) {
  if (!tileEl) return;
  gsap.set(tileEl, { clearProps: "visibility" });
}

function flyerDest(tileEl, sourceRect, aspect) {
  const sourceMediaRect = getMediaRect(tileEl);
  const infoH = Math.max(0, sourceRect.height - sourceMediaRect.height);
  const { media: mediaDest } = layoutMetrics(aspect ?? getTileAspect(tileEl));
  const scale = mediaDest.width / Math.max(1, sourceMediaRect.width);
  return {
    top: mediaDest.top,
    left: mediaDest.left,
    width: mediaDest.width,
    height: mediaDest.height + infoH * scale,
    mediaDest,
  };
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
 * Recreo player — HTML5 <video> for self-hosted files (film works + Instagram reels),
 * wrapped in the site's own chrome. No third-party embeds.
 */
function createVideoPlayer(container, src, title, posterEl) {
  destroyPlayer();
  container.innerHTML = "";
  iframeReady = false;
  playerRevealQueued = false;

  const frame = document.createElement("div");
  frame.className = "detail__player-frame is-loading";
  frame.setAttribute("role", "region");
  frame.setAttribute("aria-label", `Reproductor: ${title || "Recreo"}`);
  frame.tabIndex = 0;

  const video = document.createElement("video");
  video.className = "detail__player-video detail__player-iframe";
  video.playsInline = true;
  video.preload = "auto";
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  if (posterEl?.src) video.poster = posterEl.src;
  video.src = src;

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

  frame.appendChild(video);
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
  const isCoarse = window.matchMedia("(pointer: coarse)").matches;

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
    createVideoPlayer(container, src, title, posterEl);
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
    const total = duration();
    if (!total || !video.buffered.length) return;
    const end = video.buffered.end(video.buffered.length - 1);
    progressBuffer.style.transform = `scaleX(${gsap.utils.clamp(0, 1, end / total)})`;
  });
  video.addEventListener("volumechange", () => setMuted(video.muted || video.volume === 0));
  video.addEventListener("ended", () => {
    setPlaying(false);
    showChrome();
  });

  gsap.set(video, { opacity: 0 });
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
    document.removeEventListener("fullscreenchange", onFsChange);
    window.removeEventListener("keydown", onKeydown);
    if (document.fullscreenElement === frame) {
      document.exitFullscreen().catch(() => {});
    }
    video.pause();
    video.removeAttribute("src");
    video.load();
    container.innerHTML = "";
    iframeReady = false;
    playerRevealQueued = false;
  };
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
        <p class="detail__desc">Proyecto del archivo Recreo. Dirección, producción y postproducción audiovisual.</p>
        <a class="detail__link" target="_blank" rel="noopener" hidden></a>
      </footer>
      <div class="detail__media">
        <img class="detail__poster" alt="" />
        <div class="detail__player"></div>
      </div>
    </div>
    <button class="detail__close" type="button" aria-label="Cerrar" data-cursor="Cerrar" data-detail-close>
      <svg viewBox="0 0 24 24" aria-hidden="true" class="detail__close-icon">
        <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="square"/>
      </svg>
    </button>`;

  document.body.appendChild(detailEl);
  bindCursorTargets(detailEl);

  detailEl.addEventListener("click", (e) => {
    if (e.target.closest("[data-detail-close]")) closeDetail();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    closeDetail();
  });

  return detailEl;
}

function layoutMetrics(aspect = 16 / 9) {
  const gutter =
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gutter")) || 32;
  const isMobile = window.innerWidth < 800;
  const headReserve = isMobile ? 68 : 52;
  const footReserve = isMobile ? 96 : 68;
  const stageGap = isMobile ? 12 : 14;
  const vPad = gutter * 0.75;
  const ratio = gsap.utils.clamp(0.45, 2.4, aspect || 16 / 9);

  const availW = window.innerWidth - gutter * 2;
  const availH = window.innerHeight - vPad * 2;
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
  const stageTop = (window.innerHeight - totalStageH) / 2;
  const stageLeft = (window.innerWidth - width) / 2;
  const mediaTop = stageTop + headReserve + stageGap;

  return {
    aspect: ratio,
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

export function openDetail(tileEl) {
  if (isOpen || !tileEl) return;

  const el = buildDetail();
  const sourceRect = getTileRect(tileEl);
  const img =
    tileEl.querySelector(".tile__media img.is-active") ||
    tileEl.querySelector(".tile__media img");
  const video = tileEl.querySelector(".tile__media video");
  const name =
    tileEl.dataset.name ??
    tileEl.querySelector(".tile__name")?.textContent ??
    "";
  const meta =
    tileEl.dataset.meta ??
    tileEl.querySelector(".tile__meta")?.textContent ??
    "";
  const videoSrc = tileEl.dataset.video;
  const igUrl = tileEl.dataset.instagramUrl;
  const externalUrl = igUrl || tileEl.dataset.url || "";
  const aspect = getTileAspect(tileEl);

  const stage = el.querySelector(".detail__stage");
  const media = el.querySelector(".detail__media");
  const poster = el.querySelector(".detail__poster");
  const player = el.querySelector(".detail__player");
  const head = el.querySelector(".detail__head");
  const foot = el.querySelector(".detail__foot");
  const titleEl = el.querySelector(".detail__title");
  const metaEl = el.querySelector(".detail__meta");
  const descEl = el.querySelector(".detail__desc");
  const linkEl = el.querySelector(".detail__link");
  const spacer = el.querySelector(".detail__media-spacer");
  const backdrop = el.querySelector(".detail__backdrop");
  const closeBtn = el.querySelector(".detail__close");

  poster.src = video?.poster || img?.src || "";
  poster.alt = img?.alt ?? "";
  player.innerHTML = "";

  /* Own file → own player. No file yet → the cover stays as the hero. */
  if (videoSrc) {
    createVideoPlayer(player, videoSrc, name || meta || "Recreo", poster);
  } else {
    destroyPlayer();
  }
  el.classList.toggle("detail--no-video", !videoSrc);

  titleEl.textContent = name || (igUrl && videoSrc ? "Reel" : "");
  metaEl.textContent = meta;
  if (tileEl.dataset.caption) {
    descEl.textContent = tileEl.dataset.caption;
  } else {
    descEl.textContent =
      "Proyecto del archivo Recreo. Dirección, producción y postproducción audiovisual.";
  }
  linkEl.hidden = !externalUrl;
  if (externalUrl) {
    linkEl.href = externalUrl;
    linkEl.textContent = igUrl ? "Ver en Instagram" : "Ver proyecto";
  } else {
    linkEl.removeAttribute("href");
    linkEl.textContent = "";
  }

  if (spacer) spacer.style.aspectRatio = `${aspect}`;

  const metrics = layoutMetrics(aspect);
  const dest = flyerDest(tileEl, sourceRect, aspect);
  lastFlyerDest = dest;
  const { stage: stageDest } = metrics;
  const reduced = isReduced();

  killActive();
  gsap.killTweensOf([
    el,
    stage,
    media,
    head,
    foot,
    titleEl,
    metaEl,
    descEl,
    linkEl,
    poster,
    backdrop,
    closeBtn,
    player,
  ]);

  const sourceBox = rectToBox(sourceRect);
  const useFlip = !tileTransition.isTransitionEnabled() && !reduced;
  let flipState = null;
  if (tileTransition.isTransitionEnabled()) {
    tileTransition.showTileAt(tileEl, sourceBox);
  } else if (useFlip) {
    // DOM Flip morph when WebGL flyer is off (still animates when motion allowed)
    gsap.set(media, {
      position: "fixed",
      top: sourceMediaTop(sourceBox, tileEl),
      left: getMediaRect(tileEl).left,
      width: getMediaRect(tileEl).width,
      height: getMediaRect(tileEl).height,
      autoAlpha: 1,
      zIndex: 92,
      force3D: true,
    });
    flipState = Flip.getState(media);
  }

  gsap.set(poster, { autoAlpha: 1 });
  gsap.set(player, { autoAlpha: 1 });
  gsap.set(el, { autoAlpha: 1, visibility: "visible" });
  gsap.set(stage, {
    position: "fixed",
    top: stageDest.top,
    left: stageDest.left,
    width: stageDest.width,
    zIndex: 91,
  });
  if (!flipState) {
    gsap.set(media, {
      position: "fixed",
      ...dest.mediaDest,
      autoAlpha: 0,
      zIndex: 92,
      force3D: true,
    });
  } else {
    gsap.set(media, { ...dest.mediaDest, autoAlpha: 1 });
  }

  const chromeBits = gsap.utils.toArray([titleEl, metaEl, descEl, linkEl, closeBtn]);
  gsap.set([head, foot], { autoAlpha: 1 });
  gsap.set(titleEl, { autoAlpha: 0, y: -18 });
  gsap.set(metaEl, { autoAlpha: 0, y: -10 });
  gsap.set(descEl, { autoAlpha: 0, y: 14 });
  gsap.set(linkEl, { autoAlpha: 0, y: 10 });
  gsap.set(backdrop, { autoAlpha: 0 });
  gsap.set(closeBtn, { autoAlpha: 0, scale: 0.88, rotation: 0 });

  hideSourceTile(tileEl);

  isOpen = true;
  isClosing = false;
  openTile = tileEl;
  el.classList.add("is-open");
  document.body.classList.add("detail-open");
  onOpenCb?.(tileEl);

  if (reduced) {
    gsap.set(backdrop, { autoAlpha: 1 });
    gsap.set(media, { ...dest.mediaDest, autoAlpha: 1 });
    gsap.set(chromeBits, { autoAlpha: 1, y: 0, scale: 1, rotation: 0 });
    tileTransition.hide();
    queuePlayerReveal(poster);
    return;
  }

  const landAt = DUR.open - DUR.landFade;

  activeTween = gsap.timeline({
    defaults: { ease: EASE.out },
    onComplete: () => {
      activeTween = null;
    },
  });

  activeTween.addLabel("open", 0);
  activeTween.to(backdrop, { autoAlpha: 1, duration: DUR.backdropOpen }, "open");

  const flyTween = tileTransition.flyTo(sourceBox, dest, {
    duration: DUR.open,
    ease: "out",
  });
  if (flyTween) activeTween.add(flyTween, "open");

  if (flipState) {
    activeTween.add(
      Flip.from(flipState, {
        duration: DUR.open,
        ease: EASE.out,
        absolute: true,
        scale: true,
      }),
      "open"
    );
  }

  activeTween
    .addLabel("chrome", 0.36)
    .add(() => tileTransition.hideTileInfo(), "chrome")
    .to(titleEl, { autoAlpha: 1, y: 0, duration: DUR.ui }, "chrome")
    .to(
      metaEl,
      { autoAlpha: 1, y: 0, duration: DUR.ui * 0.9 },
      `chrome+=${DUR.chromeStagger}`
    )
    .to(
      descEl,
      { autoAlpha: 1, y: 0, duration: DUR.ui },
      `chrome+=${DUR.chromeStagger * 2}`
    )
    .to(
      linkEl,
      { autoAlpha: 1, y: 0, duration: DUR.ui * 0.85 },
      `chrome+=${DUR.chromeStagger * 2.5}`
    )
    .to(
      closeBtn,
      { autoAlpha: 1, scale: 1, rotation: 0, duration: 0.55 },
      `chrome+=${DUR.chromeStagger * 3}`
    )
    .addLabel("land", landAt)
    .to(media, { autoAlpha: 1, duration: DUR.landFade, ease: EASE.soft }, "land")
    .add(tileTransition.fadeOut({ duration: DUR.landFade, ease: "in" }), "land")
    .add(() => queuePlayerReveal(poster), PLAYER_REVEAL_AT);
}

function sourceMediaTop(sourceBox, tileEl) {
  return getMediaRect(tileEl).top;
}

export function closeDetail() {
  if (!isOpen || isClosing || !openTile || !detailEl) return;

  const el = detailEl;
  const tile = openTile;
  const stage = el.querySelector(".detail__stage");
  const media = el.querySelector(".detail__media");
  const head = el.querySelector(".detail__head");
  const foot = el.querySelector(".detail__foot");
  const titleEl = el.querySelector(".detail__title");
  const metaEl = el.querySelector(".detail__meta");
  const descEl = el.querySelector(".detail__desc");
  const linkEl = el.querySelector(".detail__link");
  const poster = el.querySelector(".detail__poster");
  const player = el.querySelector(".detail__player");
  const backdrop = el.querySelector(".detail__backdrop");
  const closeBtn = el.querySelector(".detail__close");
  const reduced = isReduced();

  isClosing = true;
  killActive();
  gsap.killTweensOf([
    el,
    stage,
    media,
    head,
    foot,
    titleEl,
    metaEl,
    descEl,
    linkEl,
    poster,
    backdrop,
    closeBtn,
    player,
  ]);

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
    lastFlyerDest = null;
    activeTween = null;
    onCloseCb?.();
  };

  const runClose = (targetRect) => {
    if (reduced) {
      showSourceTile(tile);
      finishClose();
      return;
    }

    const aspect = getTileAspect(tile);
    const dest = lastFlyerDest ?? flyerDest(tile, targetRect, aspect);
    const destBox = {
      top: dest.top,
      left: dest.left,
      width: dest.width,
      height: dest.height,
    };
    const targetBox = rectToBox(targetRect);

    if (tileTransition.isTransitionEnabled()) {
      tileTransition.showTileAt(tile, destBox);
    }

    gsap.set(media, { autoAlpha: 0 });
    gsap.set(poster, { autoAlpha: 1 });

    activeTween = gsap.timeline({
      defaults: { ease: EASE.in },
      onComplete: finishClose,
    });

    activeTween
      .addLabel("dismiss", 0)
      .to(
        [titleEl, metaEl],
        {
          autoAlpha: 0,
          y: -12,
          duration: 0.34,
          stagger: 0.04,
          ease: EASE.in,
        },
        "dismiss"
      )
      .to(
        [descEl, linkEl],
        {
          autoAlpha: 0,
          y: 12,
          duration: 0.34,
          stagger: 0.04,
          ease: EASE.in,
        },
        "dismiss"
      )
      .to(closeBtn, { autoAlpha: 0, scale: 0.9, rotation: -8, duration: 0.28 }, "dismiss")
      .to(player, { autoAlpha: 0, duration: 0.28, ease: EASE.in }, "dismiss")
      .add(() => destroyPlayer(), 0.28)
      .to(
        backdrop,
        { autoAlpha: 0, duration: DUR.backdropClose, ease: EASE.out },
        0.12
      );

    const flyBack = tileTransition.flyTo(destBox, targetBox, {
      duration: DUR.close,
      ease: "out",
    });
    if (flyBack) activeTween.add(flyBack, 0.16);

    activeTween
      .add(() => showSourceTile(tile), `-=${DUR.landFade + 0.04}`)
      .add(
        tileTransition.fadeOut({ duration: DUR.landFade, ease: "in" }),
        `-=${DUR.landFade}`
      );
  };

  requestAnimationFrame(() => {
    if (!openTile) return;
    runClose(getTileRect(openTile));
  });
}

export function isDetailOpen() {
  return isOpen;
}
