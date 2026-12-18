import gsap from "gsap";
import { responsivePicture, sizedSrc } from "./lib/responsive-image.js";
import { bindCursorTargets } from "./cursor.js";
import * as tileTransition from "./tile-transition3d.js";
import { getCatalog } from "./data/works-api.js";
import { createVimeoMedia } from "./vimeo-media.js";
import { createYouTubeMedia } from "./youtube-media.js";
import { vimeoRef } from "./data/vimeo.js";
import { youtubeId } from "./data/youtube.js";
import { normalizePieces } from "./data/pieces.js";
import { layoutBento } from "./detail-bento.js";
import "./detail-case.css";
import { maskReveal } from "./mask-reveal.js";
import { isSoundOn, setSound } from "./sound.js";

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
/* The sound choice is the site's one (sound.js): Sound On on the home opens
   the films with sound, and turning it on or off on a film carries over. */

/* The work on show, and the ones Prev / Next walk through */
/** @type {ReturnType<typeof workFromProject> | null} */
let currentWork = null;
let navList = [];
/** Set by an opener that keeps its own source in step (the Works wheel). */
let changeCb = null;
let switchTween = null;
let stillsToken = 0;

/* Every player in the open detail (the main film and any further videos of
   the work). One plays at a time, and that one has the keyboard. */
const players = new Set();
let activePlayer = null;
/** Watch the work's further pieces: build a video when it is near, show a piece as it arrives. */
let nearObserver = null;
let seenObserver = null;
/* The further pieces as the mosaic lays them out, and what keeps it in step */
/** @type {{ el: HTMLElement, aspect: number, video: boolean }[]} */
let bentoItems = [];
let bentoFrame = 0;
let bentoWatch = null;
/** Width (px) the title and text of a work always have, however narrow its film. */
const TEXT_MIN_W = 520;
/** From this width up the further pieces form a mosaic; under it they stack. */
const BENTO_MIN_W = 800;

/** Frames taken from the film for the strip under it. */
const STILL_COUNT = 4;
/** The film opens full screen (see cinemaMetrics) */
const CINEMA = true;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const EASE = {
  out: "expo.out",
  in: "expo.in",
  inOut: "expo.inOut",
  soft: "expo.out",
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

let liveFallback = 0;

function revealPlayer(posterEl) {
  const mediaEl =
    detailEl?.querySelector(".detail__media .detail__player-iframe") ||
    detailEl?.querySelector(".detail__media .detail__player-video");
  if (!mediaEl || !iframeReady) return;
  gsap.killTweensOf([mediaEl, posterEl]);
  /* The tile's film flew in still playing: it hands over to the player here */
  if (tileTransition.isLive()) {
    window.clearTimeout(liveFallback);
    tileTransition.fadeOut({ duration: motionDur(DUR.playerReveal) });
  }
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
 * The opening film fills the screen, cropped, when its shape is close to the
 * screen's (a 16:9 film on a laptop, an upright reel on a phone). Further
 * apart (a 16:9 film on an upright phone, a scope film) cropping would cut
 * the picture itself: it is shown whole instead.
 */
const COVER_MAX_CROP = 1.3;
function shouldCover(film, shape) {
  return Math.max(film / shape, shape / film) <= COVER_MAX_CROP;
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
 *
 * `extra` is for a work's further videos, further down its page: such a player
 * waits for the visitor to press play, and lives until the work is left.
 * `onAspect` is told the film's real shape once it is known.
 *
 * `ambient` is the film that opens a work: it plays by itself, muted and on a
 * loop, with no player bar. What is left of the chrome is a SOUND ON / OFF
 * toggle, the clock and a hairline of progress; a click on the picture pauses.
 * Where the shapes are close it fills the screen, cropped (`aspectHint` until
 * the film says its own size). `native` hands a streamed film back to its
 * service's own bar (a phone that refused our sound button, see trySound).
 */
function createVideoPlayer(
  container,
  source,
  title,
  posterEl,
  { extra = false, onAspect, ambient = false, native = false, aspectHint = 16 / 9, startAt = 0 } = {}
) {
  if (!extra) {
    destroyPlayer();
    iframeReady = false;
    playerRevealQueued = false;
  }
  container.innerHTML = "";

  const src = source.src || "";
  const isCoarse = window.matchMedia("(pointer: coarse)").matches;
  const streamed = Boolean(source.vimeo || source.youtube);
  const nativeControls = streamed && (ambient ? native : isCoarse);
  const streamOpts = { title: title || "Recreo", nativeControls, ambient };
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
  frame.classList.toggle("detail__player-frame--ambient", ambient);
  frame.setAttribute("role", "region");
  frame.setAttribute("aria-label", `Player: ${title || "Recreo"}`);
  frame.tabIndex = 0;

  /* `video` is what the controls below talk to: the <video> itself, or the
     Vimeo stand-in with the same play / pause / time / events. `mediaEl` is
     what goes in the page. */
  const video = vimeoMedia ?? document.createElement("video");
  const mediaEl = vimeoMedia ? vimeoMedia.el : video;
  mediaEl.className = "detail__player-video detail__player-iframe";
  if (!vimeoMedia) {
    const posterSrc = posterEl?.src || source.poster || "";
    video.playsInline = true;
    /* A further video only fetches enough to show itself until it is played */
    video.preload = extra ? "metadata" : "auto";
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    if (posterSrc) video.poster = posterSrc;
    if (ambient) {
      /* Browsers only start a film by itself when it is silent */
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
    }
    /* Without a cover, "#t" makes phones draw the first frame instead of black */
    video.src = extra && !posterSrc && !src.includes("#") ? `${src}#t=0.01` : src;
  }

  const scrim = document.createElement("div");
  scrim.className = "detail__player-scrim";
  scrim.setAttribute("aria-hidden", "true");

  const status = document.createElement("div");
  status.className = "detail__player-status";
  status.innerHTML = `
    <div class="detail__player-loading" aria-live="polite" aria-busy="true">
      <span class="detail__player-loading-bar" aria-hidden="true"></span>
      <span class="detail__player-loading-label">Loading</span>
    </div>
    <div class="detail__player-error" hidden>
      <p class="detail__player-error-title">No se pudo cargar</p>
      <button type="button" class="detail__player-retry" data-cursor="Retry">Reintentar</button>
    </div>`;

  const chrome = document.createElement("div");
  chrome.className = "detail__player-chrome";
  chrome.innerHTML = `
    <button type="button" class="detail__hit" aria-label="Play or pause" tabindex="-1"></button>
    <button type="button" class="detail__ctrl detail__ctrl--center" aria-label="Play" data-cursor="Play">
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
          <input type="range" class="detail__progress-input" min="0" max="1" step="0.001" value="0" aria-label="Video progress" />
        </div>
        <div class="detail__player-controls">
          <button type="button" class="detail__ctrl detail__ctrl--play" aria-label="Play" data-cursor="Play">
            <svg class="detail__ctrl-icon detail__ctrl-icon--play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>
            <svg class="detail__ctrl-icon detail__ctrl-icon--pause" viewBox="0 0 24 24" aria-hidden="true" hidden><rect x="6.5" y="5" width="3" height="14" fill="currentColor"/><rect x="14.5" y="5" width="3" height="14" fill="currentColor"/></svg>
          </button>
          <span class="detail__time">
            <span class="detail__time-current">0:00</span><span class="detail__time-sep">—</span><span class="detail__time-duration">0:00</span>
          </span>
          <div class="detail__player-actions">
            <button type="button" class="detail__ctrl detail__ctrl--mute" aria-label="Mute" data-cursor="Mute">
              <svg class="detail__ctrl-icon detail__ctrl-icon--vol" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h3.6L12 19.2V4.8L7.6 9H4zm9.2 3c0-1.5-.8-2.8-2-3.5v7c1.2-.7 2-2 2-3.5z" fill="currentColor"/><path d="M13.2 4.5v1.6c2.7.9 4.6 3.4 4.6 6.4s-1.9 5.5-4.6 6.4v1.6c3.6-1 6.2-4.3 6.2-8s-2.6-7-6.2-8z" fill="currentColor"/></svg>
              <svg class="detail__ctrl-icon detail__ctrl-icon--muted" viewBox="0 0 24 24" aria-hidden="true" hidden><path d="M3.4 3.4l17.2 17.2-.9.9-2.9-2.9L12 19.2v-4.6L8.2 11H4V9h3.6L12 4.8v3.4L2.5 2.5z" fill="currentColor"/><path d="M15.4 9.1l1.2-1.2c1.3 1.1 2.2 2.8 2.2 4.6 0 .7-.1 1.3-.3 1.9l-1.3-1.3c.1-.2.2-.4.2-.6 0-1.5-.8-2.8-2-3.4z" fill="currentColor"/></svg>
            </button>
            <button type="button" class="detail__ctrl detail__ctrl--fs" aria-label="Fullscreen" data-cursor="Full">
              <svg class="detail__ctrl-icon detail__ctrl-icon--fs" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5v1.6H5.6V9H4zm10 0V5.6H18.4V4H14v5h0zm0 6h0v5h4.4v-1.6H15.6V15H14zM4 15h1.6v3.4H9V20H4v-5z" fill="currentColor"/></svg>
              <svg class="detail__ctrl-icon detail__ctrl-icon--fs-exit" viewBox="0 0 24 24" aria-hidden="true" hidden><path d="M8.5 4v4.5H4V7h3V4h1.5zM16 4h1.5v3H21v1.5h-4.5V4zM4 16.5H8.5V21H7v-3H4v-1.5zM16.5 16.5H21V18h-3v3h-1.5v-4.5z" fill="currentColor"/></svg>
            </button>
          </div>
        </div>
      </div>
    </div>
    <div class="detail__ambient">
      <button type="button" class="detail__sound" aria-pressed="false">
        <span class="detail__sound-label">Sound</span> <span class="detail__sound-state">Off</span>
      </button>
      <span class="detail__ambient-time" aria-hidden="true"><span class="detail__ambient-current">0:00</span> / <span class="detail__ambient-duration">0:00</span></span>
    </div>
    <div class="detail__hairline" aria-hidden="true"><div class="detail__hairline-fill"></div></div>`;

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
  const soundBtn = chrome.querySelector(".detail__sound");
  const soundState = chrome.querySelector(".detail__sound-state");
  const ambientCurrent = chrome.querySelector(".detail__ambient-current");
  const ambientDuration = chrome.querySelector(".detail__ambient-duration");
  const hairlineFill = chrome.querySelector(".detail__hairline-fill");
  if (ambient) {
    hitBtn.dataset.cursor = "Pause";
    bindCursorTargets(frame);
  }

  let scrubbing = false;
  let idleTimer = null;
  let destroyed = false;

  /* This player among the detail's players */
  const self = { extra, pause: () => video.pause(), destroy: () => {} };
  players.add(self);
  if (!extra) activePlayer = self;

  const duration = () => (Number.isFinite(video.duration) ? video.duration : 0);

  const setProgressRatio = (ratio) => {
    const clamped = gsap.utils.clamp(0, 1, ratio || 0);
    progressFill.style.transform = `scaleX(${clamped})`;
    hairlineFill.style.transform = `scaleX(${clamped})`;
    progressInput.value = String(clamped);
  };

  const setPlaying = (playing) => {
    const label = playing ? "Pause" : "Play";
    playBtn.setAttribute("aria-label", label);
    centerPlayBtn.setAttribute("aria-label", label);
    hitBtn.setAttribute("aria-label", label);
    setHidden(iconPlay, playing);
    setHidden(iconPause, !playing);
    chrome.classList.toggle("is-playing", playing);
    centerPlayBtn.dataset.cursor = playing ? "Pause" : "Play";
    /* The opening film: the whole picture is the pause button */
    if (ambient) hitBtn.dataset.cursor = playing ? "Pause" : "Play";
  };

  const setMuted = (muted) => {
    muteBtn.setAttribute("aria-label", muted ? "Unmute" : "Mute");
    muteBtn.dataset.cursor = muted ? "Unmute" : "Mute";
    setHidden(iconVol, muted);
    setHidden(iconMuted, !muted);
    soundBtn.setAttribute("aria-pressed", String(!muted));
    soundBtn.setAttribute("aria-label", muted ? "Turn sound on" : "Turn sound off");
    soundBtn.classList.toggle("is-on", !muted);
    soundState.textContent = muted ? "Off" : "On";
  };

  const setFullscreenUi = (active) => {
    fsBtn.setAttribute("aria-label", active ? "Exit fullscreen" : "Fullscreen");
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
    else {
      /* The visitor's own pause is not the browser refusing the sound */
      dropSoundGuard();
      video.pause();
    }
  };

  /* Sound on a film that started muted. Some browsers (phones above all) stop
     a film that gains sound without a tap of its own: then it goes back to
     silent and keeps playing. `fromTap` = the visitor asked just now; a phone
     that still refuses gets the streaming service's own bar, where a tap
     inside the player is what it wants. */
  let soundGuard = null;
  function dropSoundGuard() {
    if (!soundGuard) return;
    window.clearTimeout(soundGuard.timer);
    video.removeEventListener("pause", soundGuard.onPause);
    soundGuard = null;
  }
  const trySound = (fromTap) => {
    if (destroyed) return;
    video.muted = false;
    if (video.volume === 0) video.volume = 1;
    if (video.paused) video.play().catch(() => {});
    dropSoundGuard();
    const onPause = () => {
      window.clearTimeout(soundGuard?.timer);
      soundGuard = null;
      if (destroyed) return;
      video.muted = true;
      video.play().catch(() => {});
      if (fromTap && vimeoMedia && isCoarse && !nativeControls) {
        const at = video.currentTime || 0;
        createVideoPlayer(container, source, title, posterEl, {
          ambient: true,
          native: true,
          aspectHint,
          onAspect,
          startAt: at,
        });
        queuePlayerReveal(posterEl);
      }
    };
    soundGuard = {
      onPause,
      timer: window.setTimeout(() => {
        video.removeEventListener("pause", onPause);
        soundGuard = null;
      }, 900),
    };
    video.addEventListener("pause", onPause, { once: true });
  };

  const toggleMute = () => {
    if (!ambient) {
      video.muted = !video.muted;
      if (!video.muted && video.volume === 0) video.volume = 1;
      return;
    }
    const wanted = video.muted;
    setSound(wanted);
    if (wanted) trySound(true);
    else video.muted = true;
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
  soundBtn.addEventListener("click", (e) => {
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
    if (!isOpen || destroyed || activePlayer !== self) return;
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
    if (extra) {
      self.destroy();
      createVideoPlayer(container, source, title, posterEl, { extra, onAspect });
      return;
    }
    const wasQueued = playerRevealQueued;
    createVideoPlayer(container, source, title, posterEl, { ambient, native, aspectHint, onAspect });
    if (wasQueued) queuePlayerReveal(posterEl);
  });

  video.addEventListener("play", () => {
    /* One film at a time: starting this one stops the others */
    activePlayer = self;
    for (const other of players) if (other !== self) other.pause();
    setPlaying(true);
    setLoading(false);
    chrome.classList.remove("is-held");
    showChrome();
  });
  video.addEventListener("pause", () => {
    setPlaying(false);
    chrome.classList.add("is-held");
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
    ambientDuration.textContent = formatTime(duration());
  });
  video.addEventListener("timeupdate", () => {
    const total = duration();
    if (scrubbing || !total) return;
    setProgressRatio(video.currentTime / total);
    timeCurrent.textContent = formatTime(video.currentTime);
    ambientCurrent.textContent = formatTime(video.currentTime);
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
    /* (A stream without a loop of its own goes round here) */
    if (ambient && !destroyed) {
      video.currentTime = 0;
      video.play().catch(() => {});
      return;
    }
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
    const film = vw && vh ? vw / vh : ambient ? aspectHint : 0;
    if (film && box.width && box.height) {
      const shape = box.width / box.height;
      const cover = ambient && shouldCover(film, shape);
      frame.classList.toggle("is-cover", cover);
      if (ambient && detailEl && box.width >= window.innerWidth * 0.9) {
        detailEl.classList.toggle("detail--cover", cover);
      }
      if (cover) {
        /* Fills the screen; what does not fit is cropped evenly */
        if (vimeoMedia) {
          const w = Math.max(box.width, box.height * film);
          const h = Math.max(box.height, box.width / film);
          Object.assign(mediaEl.style, {
            width: `${w.toFixed(1)}px`,
            height: `${h.toFixed(1)}px`,
            left: `${((box.width - w) / 2).toFixed(1)}px`,
            top: `${((box.height - h) / 2).toFixed(1)}px`,
          });
        }
      } else {
        if (vimeoMedia) mediaEl.style.width = mediaEl.style.height = mediaEl.style.left = mediaEl.style.top = "";
        if (film < shape) insetX = (box.width - box.height * film) / 2;
        else insetY = (box.height - box.width / film) / 2;
      }
    }
    /* Under a pixel is rounding, not a bar */
    frame.style.setProperty("--picture-inset-x", `${insetX < 1 ? 0 : insetX.toFixed(1)}px`);
    frame.style.setProperty("--picture-inset-y", `${insetY < 1 ? 0 : insetY.toFixed(1)}px`);
    /* The opening film's bars, for the texts placed around the picture */
    if (ambient && detailEl && box.width >= window.innerWidth * 0.9) {
      detailEl.style.setProperty("--film-inset-y", `${insetY < 1 ? 0 : insetY.toFixed(1)}px`);
    }
  };
  const reportAspect = () => {
    if (!destroyed && video.videoWidth && video.videoHeight) {
      onAspect?.(video.videoWidth / video.videoHeight);
    }
  };
  video.addEventListener("loadedmetadata", reportAspect);
  video.addEventListener("resize", reportAspect);
  video.addEventListener("loadedmetadata", fitChromeToPicture);
  video.addEventListener("resize", fitChromeToPicture);
  const frameResize =
    typeof ResizeObserver === "function" ? new ResizeObserver(fitChromeToPicture) : null;
  frameResize?.observe(frame);

  gsap.set(mediaEl, { opacity: 0 });
  setProgressRatio(0);
  setMuted(ambient);
  fitChromeToPicture();

  /* Scrolled out of view while playing: it stops (nothing plays unseen) */
  const scrollRoot = container.closest(".detail__scroll");
  /* (The opening film picks up again when it is back in view, if it stopped for that) */
  let pausedUnseen = false;
  const viewWatch =
    scrollRoot && typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          ([entry]) => {
            if (destroyed || document.fullscreenElement) return;
            if (entry.isIntersecting) {
              if (ambient && pausedUnseen && video.paused) video.play().catch(() => {});
              pausedUnseen = false;
              return;
            }
            if (!video.paused) {
              pausedUnseen = true;
              video.pause();
            }
          },
          { root: scrollRoot }
        )
      : null;
  viewWatch?.observe(frame);

  const onReady = () => {
    if (destroyed) return;
    timeDuration.textContent = formatTime(duration());
    setLoading(false);
    setError(false);
    if (extra) {
      /* Shown as soon as it can be; it plays when the visitor says so */
      gsap.to(mediaEl, { opacity: 1, duration: motionDur(0.4), ease: EASE.out });
      chrome.classList.add("is-visible");
      reportAspect();
      return;
    }
    iframeReady = true;
    if (playerRevealQueued) revealPlayer(posterEl);
    if (startAt > 0) video.currentTime = startAt;
    if (ambient) video.muted = true;
    video
      .play()
      .then(() => {
        /* Sound was turned on in an earlier work: try it here too */
        if (ambient && isSoundOn() && !nativeControls) trySound(false);
      })
      .catch(() => {
        /* Not allowed to start by itself (a phone in low-power mode, say):
           the play mark shows and the visitor starts it */
        chrome.classList.add("is-held");
      });
    showChrome();
  };

  /* A further video file is ready once its size and length are known */
  const readyOnMeta = extra && !vimeoMedia;
  if (video.readyState >= (readyOnMeta ? 1 : 2)) onReady();
  else video.addEventListener(readyOnMeta ? "loadedmetadata" : "loadeddata", onReady, { once: true });
  video.addEventListener("error", () => {
    if (!destroyed) setError(true);
  });

  self.destroy = () => {
    if (destroyed) return;
    destroyed = true;
    players.delete(self);
    if (activePlayer === self) activePlayer = null;
    clearTimeout(idleTimer);
    dropSoundGuard();
    frameResize?.disconnect();
    viewWatch?.disconnect();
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
    if (!extra) {
      iframeReady = false;
      playerRevealQueued = false;
    }
  };
  if (!extra) playerCleanup = self.destroy;
  return self;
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
    services: p.services || "",
    video: p.video || "",
    /* Streamed from Vimeo when the work has no file of its own */
    youtube: p.video ? "" : youtubeId(p.youtube),
    vimeo: p.video || youtubeId(p.youtube) ? "" : vimeoRef(p.vimeo),
    poster: p.img || (Array.isArray(p.images) ? p.images[0] : "") || "",
    alt: p.name ? `Still from ${p.name}` : "",
    igUrl: isReel ? p.url || "" : "",
    url: isReel ? "" : p.url || "",
    aspect: clampAspect(p.aspect),
    /* More videos and photos of the work, shown under the main film */
    pieces: normalizePieces(p.pieces),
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
        services: "",
        video: tileEl.dataset.video ?? "",
        youtube: tileEl.dataset.video ? "" : youtubeId(tileEl.dataset.youtube),
        vimeo:
          tileEl.dataset.video || tileEl.dataset.youtube ? "" : vimeoRef(tileEl.dataset.vimeo),
        poster: "",
        alt: "",
        igUrl: tileEl.dataset.instagramUrl ?? "",
        url: tileEl.dataset.url ?? "",
        aspect: 16 / 9,
        pieces: [],
      };

  /* What the tile is showing wins for cover and proportion: the flight lands on it */
  const img =
    tileEl.querySelector(".tile__media img.is-active") ||
    tileEl.querySelector(".tile__media img");
  /* (Home tiles ask Vimeo for small covers; the detail fills the screen) */
  if (img?.src) work.poster = img.src.replace(/(vimeocdn\.com\/.*)-d_640(?=\?|$)/i, "$1-d_1280");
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

/** Client, year, services and credits ("Role: Name" per line) as label / value pairs. */
function factsHTML(work) {
  const pairs = [];
  if (work.client) pairs.push(["Client", work.client]);
  if (work.year) pairs.push(["Year", work.year]);
  const services = String(work.services || "")
    .split(/\r?\n|·/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (services.length) pairs.push(["Services", services.join(" · ")]);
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
        `<div class="case__fact">${label ? `<dt>${escapeHtml(label)}</dt>` : ""}<dd>${escapeHtml(value)}</dd></div>`
    )
    .join("");
}

/* ---- The caption over the opening film ----
   Three short texts, each behind a bracketed label on the foot row of the
   film: [About] (what the work is), [Services] (what Recreo did) and
   [Credits] (client, year and the team). One is open at a time; About opens
   first. The open text stands over its own label and comes in line by line
   from under a mask; the one it replaces drops out the same way. */
const CAPTION_LINES = 5;
const CAPTION_ROWS = 9;
/** Did the caption over the film have to leave words out? */
let captionClipped = false;

/** Only the texts the work has, in reading order. */
function captionPanels(work) {
  const panels = [];
  const about = String(work.caption || "").replace(/\s+/g, " ").trim();
  if (about) panels.push({ key: "about", label: "About", text: about });

  const services = String(work.services || "")
    .split(/\r?\n|·/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (services.length) panels.push({ key: "services", label: "Services", rows: services.map((v) => ["", v]) });

  const credits = [];
  if (work.client) credits.push(["Client", work.client]);
  if (work.year) credits.push(["Year", String(work.year)]);
  String(work.credits || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const cut = line.indexOf(":");
      if (cut > 0) credits.push([line.slice(0, cut).trim(), line.slice(cut + 1).trim()]);
      else credits.push(["", line]);
    });
  /* All of them: a long list is set in columns (see captionHTML) */
  if (credits.length) panels.push({ key: "credits", label: "Credits", rows: credits });
  return panels;
}

function captionHTML(panels) {
  if (!panels.length) return "";
  const body = panels
    .map((panel) => {
      const inner = panel.text
        ? `<p class="cap__text" data-text="${escapeHtml(panel.text)}">${escapeHtml(panel.text)}</p>`
        : `<dl class="cap__rows">${panel.rows
            .map(
              ([label, value], i) =>
                `<div class="cap__line"><div class="cap__in" style="--d:${(i * 0.045).toFixed(3)}s">${
                  label ? `<dt>${escapeHtml(label)}</dt>` : ""
                }<dd>${escapeHtml(value)}</dd></div></div>`
            )
            .join("")}</dl>`;
      /* More lines than one column holds: the list runs on in columns */
      const cols = panel.rows && panel.rows.length > CAPTION_ROWS ? " cap__panel--cols" : "";
      return `<div class="cap__panel${cols}" data-cap="${panel.key}" id="cap-${panel.key}" role="tabpanel" aria-labelledby="cap-tab-${panel.key}">${inner}</div>`;
    })
    .join("");
  const tabs = panels
    .map(
      (panel) =>
        `<button class="cap__tab" type="button" role="tab" data-cap-tab="${panel.key}" id="cap-tab-${panel.key}" aria-controls="cap-${panel.key}" aria-selected="false" tabindex="-1">${panel.label}</button>`
    )
    .join("");
  return `${body}<div class="cap__tabs" role="tablist" aria-label="About the work">${tabs}</div>`;
}

/**
 * Break a caption into its rendered lines, each in a mask of its own, so it
 * can come in line by line. Kept to CAPTION_LINES lines: past that, the last
 * one ends in an ellipsis (the whole text is in the page under the film).
 */
function splitCaptionLines(textEl) {
  const text = textEl.dataset.text || "";
  if (!textEl.offsetWidth) return false;
  const words = text.split(" ");
  textEl.innerHTML = words.map((w) => `<span class="cap__w">${escapeHtml(w)}</span>`).join(" ");
  const lines = [];
  let top = null;
  textEl.querySelectorAll(".cap__w").forEach((span, i) => {
    if (top === null || Math.abs(span.offsetTop - top) > 2) {
      top = span.offsetTop;
      lines.push([]);
    }
    lines[lines.length - 1].push(words[i]);
  });
  const max = CAPTION_LINES;
  const kept = lines.slice(0, max);
  captionClipped = lines.length > max;
  if (captionClipped) {
    const last = kept[kept.length - 1];
    if (last.length > 1) last.pop();
    last[last.length - 1] = `${last[last.length - 1].replace(/[.,;:]+$/, "")}…`;
  }
  textEl.innerHTML = kept
    .map(
      (line, i) =>
        `<span class="cap__line"><span class="cap__in" style="--d:${(i * 0.045).toFixed(3)}s">${escapeHtml(
          line.join(" ")
        )}</span></span>`
    )
    .join("");
  return true;
}

function layoutCaption(infoEl) {
  infoEl?.querySelectorAll(".cap__text").forEach(splitCaptionLines);
}

/** Open one of the caption's texts (and close the one that was open). */
function openCaptionPanel(infoEl, key, { first = false } = {}) {
  if (!infoEl) return;
  const was = infoEl.querySelector(".cap__panel.is-open");
  if (was?.dataset.cap === key) return;
  infoEl.querySelectorAll(".cap__panel").forEach((panel) => {
    const on = panel.dataset.cap === key;
    /* Coming in after another went out: a beat later, so they never cross */
    panel.style.setProperty("--base", on ? (first ? "0.1s" : was ? "0.18s" : "0s") : "0s");
    panel.classList.toggle("is-open", on);
    panel.setAttribute("aria-hidden", on ? "false" : "true");
  });
  infoEl.querySelectorAll(".cap__tab").forEach((tab) => {
    const on = tab.dataset.capTab === key;
    tab.setAttribute("aria-selected", on ? "true" : "false");
    tab.tabIndex = on ? 0 : -1;
  });
}

let captionObserver = null;
let captionWidth = 0;
let captionWait = 0;

function fillCaption(infoEl, work) {
  captionClipped = false;
  cancelAnimationFrame(captionWait);
  const panels = CINEMA ? captionPanels(work) : [];
  infoEl.innerHTML = captionHTML(panels);
  infoEl.hidden = !panels.length;
  captionWidth = 0;
  if (!panels.length) return;
  bindCursorTargets(infoEl);

  /* Lines are measured again whenever the caption changes width (a resized
     window, a phone turned round) */
  if (!captionObserver && "ResizeObserver" in window) {
    captionObserver = new ResizeObserver(() => {
      const width = Math.round(infoEl.offsetWidth);
      if (!captionWidth || !width || Math.abs(width - captionWidth) < 2) return;
      captionWidth = width;
      layoutCaption(infoEl);
    });
    captionObserver.observe(infoEl);
  }

  /* The film is still flying in from its tile: the texts wait until the
     picture has landed and holds its width, then are cut into lines and the
     first one comes in */
  let last = -1;
  let still = 0;
  let frames = 0;
  const settle = () => {
    const width = Math.round(infoEl.offsetWidth);
    still = width > 0 && width === last ? still + 1 : 0;
    last = width;
    frames += 1;
    if (still < 6 && frames < 150) {
      captionWait = requestAnimationFrame(settle);
      return;
    }
    captionWidth = width;
    layoutCaption(infoEl);
    openCaptionPanel(infoEl, panels[0].key, { first: true });
  };
  captionWait = requestAnimationFrame(settle);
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
    stillsEl: el.querySelector(".detail__stills"),
    linkEl: el.querySelector(".detail__link"),
    spacer: el.querySelector(".detail__media-spacer"),
    backdrop: el.querySelector(".detail__backdrop"),
    closeBtn: el.querySelector(".detail__close"),
    navEl: el.querySelector(".detail__nav"),
    countEl: el.querySelector(".detail__count"),
    infoEl: el.querySelector(".detail__info"),
    scrollEl: el.querySelector(".detail__scroll"),
    moreEl: el.querySelector(".detail__more"),
    cueEl: el.querySelector(".detail__cue"),
  };
}

/** Everything that fades as one when the detail opens, closes or changes work. */
function chromeOf(p) {
  return {
    above: [p.titleEl, p.metaEl],
    below: [p.stillsEl, p.linkEl, p.infoEl].filter(Boolean),
  };
}

function navIndex(work = currentWork) {
  return work ? navList.findIndex((w) => w.id === work.id) : -1;
}

/** Fill the detail with a work: texts, cover, player, frames strip, counter. */
function renderWork(work) {
  const p = parts();
  currentWork = work;

  p.poster.src = sizedSrc(work.poster || "", 1920);
  p.poster.alt = work.alt || "";
  p.player.innerHTML = "";

  /* Own file → the site's player on it. A YouTube or Vimeo film → the same
     player on their stream. None → the cover stays as the hero. */
  const playerTitle = work.name || work.meta || "Recreo";
  /* The opening film plays by itself, silent, with the texts over it */
  const opening = { ambient: CINEMA, aspectHint: work.aspect };
  if (work.video) {
    createVideoPlayer(p.player, { src: work.video }, playerTitle, p.poster, opening);
  } else if (work.youtube) {
    createVideoPlayer(p.player, { youtube: work.youtube }, playerTitle, p.poster, opening);
  } else if (work.vimeo) {
    createVideoPlayer(p.player, { vimeo: work.vimeo }, playerTitle, p.poster, opening);
  } else {
    destroyPlayer();
  }
  p.el.classList.toggle("detail--no-video", !work.video && !work.vimeo && !work.youtube);

  p.titleEl.textContent = work.name || (work.igUrl && work.video ? "Reel" : "");
  p.metaEl.textContent = [work.meta, work.year].filter(Boolean).join(" — ");
  /* The caption over the film: About, Services, Credits (see captionPanels) */
  fillCaption(p.infoEl, work);
  /* Shape known from the catalogue: cropped or whole, before the film says */
  p.el.classList.toggle(
    "detail--cover",
    CINEMA && shouldCover(work.aspect, window.innerWidth / window.innerHeight)
  );

  const external = work.igUrl || work.url;
  p.linkEl.hidden = !external;
  if (external) {
    p.linkEl.href = external;
    p.linkEl.textContent = work.igUrl ? "Watch on Instagram" : "See project";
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
    p.countEl.textContent = `${pad(index + 1)} / ${pad(navList.length)}`;
  }

  if (p.spacer) p.spacer.style.aspectRatio = `${work.aspect}`;

  renderMore(work);
}

/* ---------- More of the work: further videos and photos, down the page ---------- */

function destroyExtraPlayers() {
  for (const player of [...players]) if (player.extra) player.destroy();
}

function clearMore() {
  nearObserver?.disconnect();
  seenObserver?.disconnect();
  bentoWatch?.disconnect();
  nearObserver = null;
  seenObserver = null;
  bentoWatch = null;
  window.cancelAnimationFrame(bentoFrame);
  bentoFrame = 0;
  bentoItems = [];
  destroyExtraPlayers();
  const { moreEl, scrollEl, cueEl, el } = parts();
  if (moreEl) {
    moreEl.innerHTML = "";
    moreEl.hidden = true;
  }
  if (cueEl) cueEl.hidden = true;
  el?.classList.remove("detail--more", "detail--down");
  reel = null;
  recede(0);
  if (scrollEl) scrollEl.scrollTop = 0;
}

/**
 * Lay the further pieces out. Wide screens: a mosaic (detail-bento.js) — rows
 * that fill the width, nothing cropped. Narrow ones: one under another.
 */
function layoutPieces() {
  bentoFrame = 0;
  const { moreEl } = parts();
  const piecesEl = moreEl?.querySelector(".detail__pieces");
  if (!piecesEl || !bentoItems.length) return;

  const mosaic = window.innerWidth >= BENTO_MIN_W;
  piecesEl.classList.toggle("detail__pieces--bento", mosaic);
  if (!mosaic) {
    piecesEl.style.height = "";
    for (const { el } of bentoItems) {
      el.style.left = el.style.top = el.style.width = el.style.height = "";
    }
    return;
  }

  const width = piecesEl.clientWidth;
  const gap = gsap.utils.clamp(8, 14, width * 0.011);
  const { boxes, height } = layoutBento(bentoItems, width, {
    gap,
    maxRowHeight: window.innerHeight * 0.8,
  });
  piecesEl.style.height = `${height.toFixed(1)}px`;
  boxes.forEach((box, i) => {
    const { style } = bentoItems[i].el;
    style.left = `${box.left.toFixed(1)}px`;
    style.top = `${box.top.toFixed(1)}px`;
    style.width = `${box.width.toFixed(1)}px`;
    style.height = `${box.height.toFixed(1)}px`;
  });
}

/** A piece's shape became known, or the width changed: lay out again, once per frame. */
function queueLayoutPieces() {
  if (!bentoFrame) bentoFrame = window.requestAnimationFrame(layoutPieces);
}

/**
 * The work's further pieces under the main film, in their order. Videos get
 * the site's player (built when the visitor gets near, played when they say
 * so). Photos, GIFs and videos share one mosaic on wide screens.
 */
/* ---------- First screen and the strip of frames ---------- */

/** The strip of the work's photos and films, while one is shown */
let reel = null;

/** Scrolling away from the film: it recedes a little, like a screen you step back from. */
function recede(scrollTop) {
  const media = detailEl?.querySelector(".detail__media");
  if (!media || !CINEMA) return;
  if (isReduced() || !(scrollTop > 0)) {
    media.style.scale = "";
    media.style.borderRadius = "";
    media.style.removeProperty("--recede");
    return;
  }
  const p = gsap.utils.clamp(0, 1, scrollTop / window.innerHeight);
  media.style.scale = String(1 - 0.06 * p);
  media.style.borderRadius = `${(10 * p).toFixed(1)}px`;
  media.style.setProperty("--recede", p.toFixed(3));
}

/**
 * Measure the strip. Wide screens with motion: the section is as tall as the
 * strip is wide, so scrolling down through it walks the frames sideways while
 * it stays pinned. Otherwise the strip scrolls sideways on its own.
 */
function layoutReel() {
  if (!reel?.section?.isConnected) return;
  const col = reel.section.parentElement?.clientWidth;
  if (col) reel.section.style.setProperty("--reel-col", `${col}px`);
  const swipe = window.innerWidth < BENTO_MIN_W || isReduced();
  reel.swipe = swipe;
  reel.section.classList.toggle("case__reel--swipe", swipe);
  if (swipe) {
    reel.section.style.height = "";
    reel.track.style.transform = "";
    reel.travel = 0;
  } else {
    const overflow = Math.max(0, reel.track.scrollWidth - window.innerWidth);
    reel.travel = overflow;
    reel.section.style.height = `${Math.round(window.innerHeight + overflow)}px`;
  }
  updateReel();
}

function updateReel() {
  if (!reel?.section?.isConnected) return;
  const { section, track, frames } = reel;
  if (!reel.swipe) {
    const box = section.getBoundingClientRect();
    const span = section.offsetHeight - window.innerHeight;
    const p = span > 0 ? gsap.utils.clamp(0, 1, -box.top / span) : 0;
    track.style.transform = `translate3d(${(-p * reel.travel).toFixed(1)}px, 0, 0)`;
  }
  /* The frame nearest the middle of the view is the one counted */
  const mid = window.innerWidth / 2;
  let best = 0;
  let bestDist = Infinity;
  frames.forEach((frame, i) => {
    const r = frame.getBoundingClientRect();
    const d = Math.abs(r.left + r.width / 2 - mid);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  if (best !== reel.shown) {
    reel.shown = best;
    frames.forEach((frame, i) => frame.classList.toggle("is-current", i === best));
    if (reel.count) {
      const pad = (n) => String(n).padStart(2, "0");
      reel.count.textContent = `${pad(best + 1)} / ${pad(reel.total)}`;
    }
  }
}

window.addEventListener("resize", () => {
  if (!isOpen || !currentWork) return;
  /* The film keeps to the window: a window resized (or a browser bar that
     comes and goes) after the work opened used to push the texts at its foot
     out of view */
  if (CINEMA && !isClosing && !activeTween?.isActive?.() && detailEl) {
    const metrics = layoutFor(currentWork);
    gsap.set(parts().media, { ...metrics.media });
    return;
  }
  layoutReel();
});

/** The explanation, split into paragraphs at blank lines. */
function paragraphsHTML(text) {
  return String(text || "")
    .split(/\r?\n\s*\r?\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\r?\n/g, "<br>")}</p>`)
    .join("");
}

/** Does the work have a page under its film (explanation, credits, photos)? */
function hasStory(work) {
  return Boolean(
    work &&
      (work.caption || work.client || work.year || work.services || work.credits || work.pieces?.length)
  );
}

/**
 * Where each picture of the lookbook sits (data-slot, placed by CSS on a
 * 12-column grid). Read in order, two at a time, by shape:
 *   the first landscape      → "bleed": the whole width of the window
 *   upright + upright        → "pair-a" / "pair-b": side by side, the second
 *                              narrower and set lower (every other pair
 *                              mirrored: "pair-c" / "pair-d")
 *   upright + landscape      → "pu-l" / "pw-r": small upright left, the
 *                              landscape right, on the upright's foot
 *   landscape + upright      → "pw-l" / "pu-r": the same, mirrored
 *   landscape + landscape    → "wide-l", then the next row starts again
 *   an upright left over     → "solo"
 */
function layoutPlates() {
  const items = bentoItems.filter((item) => item.el.classList.contains("case__plate"));
  const upright = (item) => item.aspect < 1.05;
  let bled = false;
  let wide = 0;
  let pairs = 0;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const next = items[i + 1];
    const set = (el, slot) => (el.dataset.slot = slot);
    if (!upright(item) && !bled) {
      set(item.el, "bleed");
      bled = true;
    } else if (next && upright(item) && upright(next)) {
      /* Every other pair is mirrored: the small one first, set lower */
      const flip = pairs++ % 2 === 1;
      set(item.el, flip ? "pair-c" : "pair-a");
      set(next.el, flip ? "pair-d" : "pair-b");
      i += 1;
    } else if (next && upright(item)) {
      set(item.el, "pu-l");
      set(next.el, "pw-r");
      i += 1;
    } else if (next && upright(next)) {
      set(item.el, "pw-l");
      set(next.el, "pu-r");
      i += 1;
    } else if (!upright(item)) {
      set(item.el, wide++ % 2 ? "wide-r" : "wide-l");
    } else {
      set(item.el, "solo");
    }
  }
}

/**
 * The work's page, under its film — what makes it a portfolio entry:
 *   (Proyecto)  the explanation, and client / year / credits beside it
 *   (Photos)    its photos and further videos, in a mosaic
 *   (Next)      the next work, as a way on
 * Only what the work has is shown; the way on is there whenever there is
 * another work.
 */
function renderMore(work) {
  clearMore();
  const pieces = work.pieces || [];
  const story = hasStory(work);
  const index = navIndex(work);
  const nextWork = index >= 0 && navList.length > 1 ? navList[(index + 1) % navList.length] : null;
  if (!story && !nextWork) return;

  const { moreEl, scrollEl, cueEl, el } = parts();
  const title = work.name || work.meta || "Recreo";
  const pad = (n) => String(n).padStart(2, "0");
  moreEl.hidden = false;
  el.classList.add("detail--more");

  /* The cue only promises what is really there: the project itself */
  cueEl.hidden = !story;
  cueEl.classList.remove("is-away");
  cueEl.querySelector(".detail__cue-count").textContent = "";
  cueEl.setAttribute("aria-label", "See the project");

  /* (Proyecto) — the caption is already over the film, so here the credits;
     the whole text too when the film's caption had to cut it short */
  const text = CINEMA && !captionClipped ? "" : paragraphsHTML(work.caption);
  const facts = factsHTML(work);
  if (text || facts) {
    const about = document.createElement("section");
    about.className = "case__about case__reveal";
    about.innerHTML = `
      <p class="case__label">Project</p>
      ${text ? `<div class="case__text">${text}</div>` : ""}
      ${facts ? `<dl class="case__facts">${facts}</dl>` : ""}`;
    about.classList.toggle("case__about--facts-only", !text);
    moreEl.appendChild(about);
  }

  /* (Photos) — or (Gallery) when there are films among them — laid out like
     the pages of a lookbook: the first landscape across the whole width, then
     pairs of upright pictures set off against each other, single ones pushed
     to one side, each with its number (see layoutPlates). */
  let piecesEl = null;
  if (pieces.length) {
    const section = document.createElement("section");
    section.className = "case__spread";
    const allPhotos = pieces.every((piece) => piece.image);
    section.setAttribute("aria-label", allPhotos ? "Project photos" : "Project gallery");
    section.innerHTML = `
      <header class="case__spread-head case__reveal">
        <p class="case__label">${allPhotos ? "Photos" : "Gallery"}</p>
        <p class="case__count">${pad(pieces.length)}</p>
      </header>
      <div class="case__plates"></div>`;
    piecesEl = section.querySelector(".case__plates");
    moreEl.appendChild(section);
  }

  /* (Next project) */
  if (nextWork) {
    const next = document.createElement("button");
    next.type = "button";
    next.className = "case__next case__reveal";
    next.dataset.detailNext = "";
    next.dataset.cursor = "Next";
    next.setAttribute("aria-label", `Next project: ${nextWork.name || nextWork.meta}`);
    next.innerHTML = `
      <span class="case__next-body">
        <span class="case__next-name" data-text="${escapeHtml(nextWork.name || "Reel")}">${escapeHtml(nextWork.name || "Reel")}</span>
        ${nextWork.poster ? `<span class="case__next-cover"><img src="${escapeHtml(sizedSrc(nextWork.poster, 640))}" alt="" loading="lazy" decoding="async" /></span>` : ""}
      </span>
      <span class="case__next-foot">
        <span class="case__label">Next project${nextWork.meta ? ` · ${escapeHtml(nextWork.meta)}` : ""}</span>
        <span class="case__count">${pad(((index + 1) % navList.length) + 1)} / ${pad(navList.length)}</span>
      </span>`;
    moreEl.appendChild(next);
  }

  const canWatch = typeof IntersectionObserver === "function";
  if (canWatch) {
    /* Near the view: time to build its player */
    nearObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          nearObserver?.unobserve(entry.target);
          entry.target.mountPlayer?.();
        }
      },
      { root: scrollEl, rootMargin: "60% 60% 60% 60%" }
    );
    /* In the view: it comes in */
    seenObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          seenObserver?.unobserve(entry.target);
          entry.target.classList.add("is-in");
          if (entry.target.classList.contains("case__reveal")) maskReveal(entry.target);
        }
      },
      { root: scrollEl, rootMargin: "0px 0px -6% 0px" }
    );
  }

  /* Texts and headings come in as they reach the view, like the pieces */
  for (const block of moreEl.querySelectorAll(".case__reveal")) {
    if (canWatch) seenObserver.observe(block);
    else block.classList.add("is-in");
  }

  pieces.forEach((piece, index) => {
    const fig = document.createElement("figure");
    fig.className = "detail__piece case__plate";
    /* Until a piece says otherwise: a photo is 3:2, a film 16:9 */
    const item = { el: fig, aspect: piece.image ? 1.5 : 16 / 9, video: !piece.image };
    bentoItems.push(item);
    const setShape = (ratio) => {
      if (!(ratio > 0)) return;
      item.aspect = clampAspect(ratio);
      fig.style.setProperty("--piece-ar", String(item.aspect));
      layoutPlates();
    };
    fig.style.setProperty("--piece-ar", String(item.aspect));
    if (piece.aspect) setShape(piece.aspect);

    if (piece.image) {
      fig.classList.add("detail__piece--photo");
      const img = document.createElement("img");
      img.className = "detail__piece-img";
      img.alt = piece.caption || `${title} — imagen ${index + 1}`;
      img.decoding = "async";
      img.loading = "lazy";
      img.addEventListener("load", () => setShape(img.naturalWidth / img.naturalHeight), {
        once: true,
      });
      /* Plates run two to a row on a desk, one on a phone */
      fig.appendChild(responsivePicture(img, piece.image, "(min-width: 800px) 50vw, 100vw"));
    } else {
      fig.classList.add("detail__piece--video");
      const film = document.createElement("div");
      film.className = "detail__piece-film";
      const holder = document.createElement("div");
      holder.className = "detail__player";
      film.appendChild(holder);
      fig.appendChild(film);
      const source = piece.video
        ? { src: piece.video, poster: piece.poster || "" }
        : piece.youtube
          ? { youtube: piece.youtube }
          : { vimeo: piece.vimeo };
      fig.mountPlayer = () => {
        fig.mountPlayer = null;
        createVideoPlayer(holder, source, piece.caption || title, null, {
          extra: true,
          /* A stored shape stands; otherwise the film says what it is */
          onAspect: piece.aspect ? undefined : setShape,
        });
      };
    }
    piecesEl.appendChild(fig);

    /* Its number, and its own line when it has one */
    const cap = document.createElement("figcaption");
    cap.className = "case__plate-caption";
    cap.innerHTML = `<span class="case__plate-num">${pad(index + 1)}</span>${
      piece.caption ? `<span class="case__plate-text">${escapeHtml(piece.caption)}</span>` : ""
    }`;
    fig.appendChild(cap);

    if (canWatch) {
      if (fig.mountPlayer) nearObserver.observe(fig);
      seenObserver.observe(fig);
    } else {
      fig.mountPlayer?.();
      fig.classList.add("is-in");
    }
  });
  layoutPlates();

  bindCursorTargets(moreEl);

  /* (The sideways strip this replaced is kept for a layout that asks for it) */
  if (!piecesEl || !piecesEl.classList.contains("case__reel-track")) return;
  reel = {
    section: piecesEl.closest(".case__reel"),
    track: piecesEl,
    frames: [...piecesEl.children],
    count: piecesEl.closest(".case__reel").querySelector(".case__reel-count"),
    total: pieces.length,
    travel: 0,
    swipe: false,
    shown: -1,
  };
  piecesEl.addEventListener("scroll", updateReel, { passive: true });
  if (typeof ResizeObserver === "function") {
    bentoWatch = new ResizeObserver(() => layoutReel());
    bentoWatch.observe(piecesEl);
  }
  layoutReel();
}

/**
 * Place the stage for a work. The foot is measured once it is filled, so a
 * work with frames or credits gets the room it needs and the film gives a
 * little; a work with nothing under it keeps the film as large as before.
 */
/**
 * The film's first screen: the film takes the whole view, edge to edge on
 * black, framed whole (never cropped); the title sits small in its corner.
 * The project (text, photos, next work) starts one screen down.
 */
function cinemaMetrics(aspect) {
  /* --gutter is a clamp(), which parseFloat cannot read: the same sum here
     (clamp(1.25rem, 4vw, 4rem)), so the title lines up with Prev and the credits */
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const gutter = gsap.utils.clamp(1.25 * rem, 4 * rem, window.innerWidth * 0.04);
  const isMobile = window.innerWidth < 800;
  const edge = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-edge")) * 16 || 20;
  const closeRoom = isMobile ? 64 : 96;
  return {
    aspect: gsap.utils.clamp(0.45, 2.4, aspect || 16 / 9),
    cinema: true,
    headReserve: 0,
    footReserve: 0,
    stageGap: 0,
    /* The project under the film spans the site grid, gutter to gutter */
    moreWidth: window.innerWidth - gutter * 2,
    stage: { top: edge, left: gutter, width: Math.max(160, window.innerWidth - gutter - closeRoom - gutter) },
    media: {
      top: 0,
      left: 0,
      width: window.innerWidth,
      height: window.innerHeight,
      borderRadius: "0px",
    },
  };
}

function layoutFor(work) {
  const { stage, head, foot } = parts();
  if (CINEMA) {
    const m = cinemaMetrics(work.aspect);
    head.style.minHeight = "0px";
    gsap.set(stage, {
      position: "absolute",
      top: m.stage.top,
      left: m.stage.left,
      width: m.stage.width,
      gap: "0px",
      zIndex: 93,
    });
    detailEl?.classList.remove("detail--tall");
    const { moreEl } = parts();
    if (moreEl) {
      moreEl.style.marginTop = `${Math.round(window.innerHeight)}px`;
      moreEl.style.width = `${Math.round(m.moreWidth)}px`;
      layoutReel();
    }
    return m;
  }
  const { spacer } = parts();
  const place = (m) => {
    /* The stage's own flow must match the numbers the media box is placed with */
    head.style.minHeight = `${m.headReserve}px`;
    if (spacer) {
      /* The film's height exactly (the stage may be wider than the film) */
      spacer.style.aspectRatio = "auto";
      spacer.style.height = `${m.media.height}px`;
    }
    gsap.set(stage, {
      position: "absolute",
      top: m.stage.top,
      left: m.stage.left,
      width: m.stage.width,
      gap: `${m.stageGap}px`,
      zIndex: 91,
    });
  };

  /* What the title block really needs, without the room reserved for it */
  const headNeeds = () => {
    head.style.minHeight = "0px";
    return Math.ceil(head.offsetHeight);
  };

  /* Title and text are measured, never assumed: a long title on a narrow
     (upright) film wraps, a description takes lines. The film gives up the
     room they need — which can narrow the stage and wrap them further, so it
     is done until it settles. Reserves only grow, so it always does. */
  let metrics = layoutMetrics(work.aspect);
  place(metrics);
  for (let pass = 0; pass < 5; pass += 1) {
    const headNeed = Math.max(headNeeds(), metrics.headReserve);
    head.style.minHeight = `${metrics.headReserve}px`;
    const footNeed = Math.max(Math.ceil(foot.offsetHeight), metrics.footReserve);
    if (headNeed <= metrics.headReserve + 1 && footNeed <= metrics.footReserve + 1) break;
    const next = layoutMetrics(work.aspect, footNeed, headNeed);
    if (next.headReserve === metrics.headReserve && next.footReserve === metrics.footReserve) break;
    metrics = next;
    place(metrics);
  }

  /* Still more text than the view holds (a long list of credits): the page
     scrolls down to it rather than cutting it off */
  const el = detailEl;
  const bottom = metrics.stage.top + stage.offsetHeight;
  el?.classList.toggle("detail--tall", bottom > window.innerHeight - 6);

  /* The work's further pieces start under the stage, a breath below it */
  const { moreEl } = parts();
  if (moreEl) {
    const under = metrics.stage.top + stage.offsetHeight;
    const breath = gsap.utils.clamp(36, 90, window.innerHeight * 0.08);
    /* The film has the first screen to itself; the project starts below it */
    moreEl.style.marginTop = `${Math.round(Math.max(under + breath, window.innerHeight))}px`;
    /* Its edges line up with the film's when the film is about as wide */
    moreEl.style.width = `${Math.round(Math.max(metrics.media.width, metrics.moreWidth))}px`;
    layoutPieces();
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
      btn.setAttribute("aria-label", `Jump to ${formatTime(t)}`);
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
  const video = detailEl?.querySelector(".detail__media .detail__player-video");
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
  const more = [p.moreEl, p.cueEl];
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
    .to(p.media, { autoAlpha: 0, x: -shift, duration: 0.24, ease: "expo.in" }, 0)
    .to(more, { autoAlpha: 0, duration: 0.2, ease: EASE.in }, 0)
    .add(() => {
      swap();
      gsap.set(p.media, { x: shift });
    })
    .to(p.media, { autoAlpha: 1, x: 0, duration: 0.55, ease: EASE.out, clearProps: "x" })
    .to(above, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.05, ease: EASE.out }, "<0.06")
    .to(below, { autoAlpha: 1, y: 0, duration: 0.5, stagger: 0.05, ease: EASE.out }, "<0.06")
    .to(more, { autoAlpha: 1, duration: 0.5, ease: EASE.out }, "<")
    .add(() => queuePlayerReveal(p.poster), "<0.2");
}

function buildDetail() {
  if (detailEl?.querySelector(".detail__stage")) return detailEl;
  if (detailEl) {
    detailEl.remove();
    detailEl = null;
  }

  detailEl = document.createElement("div");
  detailEl.className = CINEMA ? "detail detail--cinema" : "detail";
  detailEl.innerHTML = `
    <div class="detail__backdrop" data-detail-close></div>
    <div class="detail__scroll">
    <div class="detail__stage">
      <header class="detail__head">
        <h2 class="detail__title"></h2>
        <p class="detail__meta"></p>
      </header>
      <div class="detail__media-spacer" aria-hidden="true"></div>
      <footer class="detail__foot">
        <div class="detail__side">
          <div class="detail__stills" role="group" aria-label="Video stills" hidden></div>
          <a class="detail__link" target="_blank" rel="noopener" hidden></a>
        </div>
      </footer>
    </div>
    <div class="detail__media">
      <img class="detail__poster" alt="" />
      <div class="detail__player"></div>
      <div class="detail__info" hidden></div>
    </div>
    <section class="detail__more" aria-label="The project" hidden></section>
    </div>
    <button class="detail__cue" type="button" data-cursor="Scroll" data-detail-more hidden>
      <span class="detail__cue-label">Project</span>
      <span class="detail__cue-count"></span>
      <span class="detail__cue-arrow" aria-hidden="true">↓</span>
    </button>
    <nav class="detail__nav" aria-label="Other works" hidden>
      <button class="detail__step detail__step--prev" type="button" aria-label="Previous work" data-cursor="Prev" data-detail-prev>Prev</button>
      <p class="detail__count" aria-live="polite"></p>
      <button class="detail__step detail__step--next" type="button" aria-label="Next work" data-cursor="Next" data-detail-next>Next</button>
    </nav>
    <button class="detail__close" type="button" aria-label="Close" data-cursor="Close" data-detail-close>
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
    const capTab = e.target.closest("[data-cap-tab]");
    if (capTab) {
      openCaptionPanel(capTab.closest(".detail__info"), capTab.dataset.capTab);
      return;
    }
    if (e.target.closest("[data-detail-prev]")) step(-1);
    else if (e.target.closest("[data-detail-next]")) step(1);
    else if (e.target.closest("[data-detail-more]")) scrollToMore();
    else if (e.target.closest("[data-detail-close]")) closeDetail();
    /* The page scrolls over the backdrop: a click on its empty parts is a click outside */
    else if (e.target.matches(".detail__scroll")) closeDetail();
  });

  /* The caption's labels work as tabs: arrows move between them */
  detailEl.addEventListener("keydown", (e) => {
    const tab = e.target instanceof Element ? e.target.closest("[data-cap-tab]") : null;
    if (!tab || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    e.stopPropagation();
    const tabs = [...tab.parentElement.querySelectorAll("[data-cap-tab]")];
    const next = tabs[(tabs.indexOf(tab) + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    openCaptionPanel(tab.closest(".detail__info"), next.dataset.capTab);
    next.focus();
  });

  /* Once the visitor is on their way down, the "more" cue has done its job */
  const scrollEl = detailEl.querySelector(".detail__scroll");
  scrollEl.addEventListener(
    "scroll",
    () => {
      recede(scrollEl.scrollTop);
      updateReel();
      const away = scrollEl.scrollTop > 24;
      detailEl?.querySelector(".detail__cue")?.classList.toggle("is-away", away);
      /* Down in the project, the way on is its own "Next": Prev / Next step aside */
      const moreTop = detailEl?.querySelector(".detail__more:not([hidden])")?.getBoundingClientRect().top;
      detailEl?.classList.toggle("detail--down", moreTop != null && moreTop < window.innerHeight * 0.55);
    },
    { passive: true }
  );
  /* Phones: a sideways swipe walks to the previous / next work, like the arrow keys */
  let swipe = null;
  detailEl.addEventListener(
    "touchstart",
    (e) => {
      if (!isOpen || e.touches.length !== 1) return (swipe = null);
      if (e.target.closest("input, button, a, .detail__stills")) return (swipe = null);
      const t = e.touches[0];
      swipe = { x: t.clientX, y: t.clientY, at: performance.now() };
    },
    { passive: true }
  );
  detailEl.addEventListener(
    "touchend",
    (e) => {
      if (!swipe || !isOpen || document.fullscreenElement) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - swipe.x;
      const dy = t.clientY - swipe.y;
      const quick = performance.now() - swipe.at < 700;
      swipe = null;
      if (quick && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) step(dx < 0 ? 1 : -1);
    },
    { passive: true }
  );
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
    /* A work with more pieces is a page: up / down move through it */
    if (hasStory(currentWork)) {
      const view = window.innerHeight;
      const by =
        e.key === "ArrowDown" ? view * 0.3
        : e.key === "ArrowUp" ? -view * 0.3
        : e.key === "PageDown" ? view * 0.85
        : e.key === "PageUp" ? -view * 0.85
        : 0;
      if (by) {
        e.preventDefault();
        scrollEl.scrollBy({ top: by, behavior: isReduced() ? "auto" : "smooth" });
      }
      return;
    }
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

/** Down to the work's further pieces, the first one settling near the top. */
function scrollToMore() {
  const { scrollEl, moreEl } = parts();
  if (!scrollEl || !moreEl || moreEl.hidden) return;
  const top = moreEl.offsetTop - window.innerHeight * 0.1;
  scrollEl.scrollTo({ top: Math.max(0, top), behavior: isReduced() ? "auto" : "smooth" });
}

/**
 * @param {number} [aspect]
 * @param {number} [footNeed] height the foot's content needs (px), when measured
 * @param {number} [headNeed] height the title block needs (px), when measured
 */
function layoutMetrics(aspect = 16 / 9, footNeed = 0, headNeed = 0) {
  const gutter =
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gutter")) || 32;
  const isMobile = window.innerWidth < 800;
  const headBase = isMobile ? 68 : 52;
  /* Room the title block may take from the film, at most */
  const headReserve = Math.min(
    Math.max(headBase, headNeed),
    Math.max(headBase, window.innerHeight * 0.3)
  );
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
  const mediaLeft = (window.innerWidth - width) / 2;
  const mediaTop = stageTop + headReserve + stageGap;

  /* Title and text need room of their own: an upright film is narrow, and
     text held to its width wraps into a tall column (which then takes the
     film's height). So the stage is never narrower than a readable measure.
     Wide screens: it starts at the film's left edge and runs on to its right,
     short of the Next label. Small ones: it takes the width a film may have,
     the film centred in it. */
  let stageWidth = width;
  let stageLeft = mediaLeft;
  if (isMobile) {
    stageWidth = Math.max(width, maxMediaW);
    stageLeft = (window.innerWidth - stageWidth) / 2;
  } else {
    const nextClear = Math.max(104, window.innerWidth * 0.085);
    const reach = window.innerWidth - gutter - nextClear - mediaLeft;
    stageWidth = Math.max(width, Math.min(TEXT_MIN_W, reach));
  }

  return {
    aspect: ratio,
    headReserve,
    footReserve,
    stageGap,
    /* The work's further pieces take the full width a film may have */
    moreWidth: maxMediaW,
    stage: { top: stageTop, left: stageLeft, width: stageWidth },
    media: {
      top: mediaTop,
      left: mediaLeft,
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
  const more = [p.moreEl, p.cueEl];
  const reduced = isReduced();

  killActive();
  switchTween?.kill();
  switchTween = null;
  gsap.killTweensOf([el, stage, media, head, foot, poster, backdrop, closeBtn, player, navEl, ...above, ...below, ...more]);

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
    position: "absolute",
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
  gsap.set(more, { autoAlpha: 0 });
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
    gsap.set([...above, ...below, closeBtn, navEl, ...more], { autoAlpha: 1, y: 0, scale: 1, rotation: 0 });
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

  /* The cell grows until it fills the screen, holds there a breath, then
     settles into the stage as the page arrives round it */
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const ar = landBox.width / Math.max(1, landBox.height);
  const fullW = Math.max(vw, vh * ar);
  const fullH = fullW / ar;
  const fullBox = { left: (vw - fullW) / 2, top: (vh - fullH) / 2, width: fullW, height: fullH };
  const radius = parseFloat(mediaDest.borderRadius) || 0;
  const GROW = 0.72;
  const HOLD_FULL = 0.18;
  const SETTLE = 0.7;
  /* Over the film the stage is the whole screen: the tile flies there in one
     unbroken move (no stop at full size, then a second short trip) */
  const oneFlight = CINEMA;
  const FLIGHT = DUR.open;
  const landAt = flying ? (oneFlight ? FLIGHT : GROW + HOLD_FULL + SETTLE) : DUR.open;

  if (flying && oneFlight) {
    activeTween.add(
      tileTransition.fly({
        from: sourceQuad,
        to: tileTransition.rectQuad(landBox),
        detailRadius: radius,
        duration: FLIGHT,
        ease: tileTransition.EASE_LIFT,
      }),
      "open"
    );
  } else if (flying) {
    activeTween.add(
      tileTransition.fly({
        from: sourceQuad,
        to: tileTransition.rectQuad(fullBox),
        detailRadius: 0,
        duration: GROW,
        ease: tileTransition.EASE_LIFT,
      }),
      "open"
    );
    activeTween.add(
      () =>
        activeTween.add(
          tileTransition.fly({
            from: tileTransition.rectQuad(fullBox),
            to: tileTransition.rectQuad(landBox),
            detailRadius: radius,
            duration: SETTLE,
            ease: tileTransition.EASE_LIFT,
          }),
          GROW + HOLD_FULL
        ),
      GROW + HOLD_FULL
    );
  }

  const chromeAt = flying ? (oneFlight ? FLIGHT * 0.6 : GROW + HOLD_FULL + 0.15) : 0.4;
  activeTween
    .addLabel("chrome", chromeAt)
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
    .to(more, { autoAlpha: 1, duration: 0.6 }, `chrome+=${DUR.chromeStagger * 5}`)
    /* Landed: the real media box is already underneath. A painted flyer lets
       go now; a film that is still playing stays on top until the detail's
       player takes over (revealPlayer), so the picture never stops. */
    .addLabel("land", landAt)
    .set(media, { autoAlpha: 1 }, "land")
    .add(() => {
      if (tileTransition.isLive()) {
        liveFallback = window.setTimeout(() => tileTransition.fadeOut({ duration: DUR.landFade }), 6000);
      } else {
        tileTransition.fadeOut({ duration: DUR.landFade });
      }
    }, "land")
    .add(() => queuePlayerReveal(poster), landAt + 0.04);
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
  const more = [p.moreEl, p.cueEl];
  const reduced = isReduced();

  isClosing = true;
  stillsToken += 1;
  killActive();
  gsap.killTweensOf([el, stage, media, head, foot, poster, backdrop, closeBtn, player, navEl, ...above, ...below, ...more]);
  window.dispatchEvent(new CustomEvent("recreo:detail-close"));

  const finishClose = () => {
    /* The paused film's player goes a moment after the grid is back, so its
       teardown does not land on the frame the tile reappears */
    const cleanup = playerCleanup;
    playerCleanup = null;
    window.setTimeout(() => cleanup?.(), 160);
    clearMore();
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

    /* Scrolled down the work's page until the film is out of view: there is
       nothing to fly back from, so the page fades and the grid is there. */
    if (media.getBoundingClientRect().bottom < 80) {
      for (const one of [...players]) one.pause();
      showSourceTile(tile);
      activeTween = gsap.to(el, {
        autoAlpha: 0,
        duration: 0.45,
        ease: EASE.soft,
        onComplete: finishClose,
      });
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
      .to(more, { autoAlpha: 0, duration: 0.2 }, "dismiss")
      .to(closeBtn, { autoAlpha: 0, scale: 0.9, rotation: -8, duration: 0.26 }, "dismiss")
      .to(player, { autoAlpha: 0, duration: 0.2, ease: EASE.in }, "dismiss")
      /* The film only stops here; tearing its player down mid-flight cost a
         frame or two, so that waits for the landing (finishClose) */
      .add(() => {
        for (const one of [...players]) one.pause?.();
      }, 0.2)
      .to(
        backdrop,
        { autoAlpha: 0, duration: DUR.backdropClose, ease: EASE.inOut },
        0.1
      );

    /* The tile as the grid draws it, measured once: the grid holds still
       under an open work, and measuring it every frame forced a layout of
       the whole 3D wall on each one */
    const tileQuad = flying ? tileTransition.measureTile(tile) : null;
    const flyBack = flying
      ? tileTransition.fly({
          from: tileTransition.rectQuad(mediaBox),
          to: tileQuad || (() => tileTransition.measureTile(tile)),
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
