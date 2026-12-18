import { youtubeId } from "./data/youtube.js";

/**
 * A YouTube video that behaves like a <video> element — the YouTube twin of
 * vimeo-media.js, with the same surface, so the detail's own player (detail.js)
 * drives either one without knowing which it is.
 *
 * Underneath it is YouTube's embedded player, created and spoken to through
 * YouTube's own IFrame Player API (loaded from youtube.com the first time a
 * YouTube work is opened; nothing is loaded for visitors who never open one).
 *
 * With `nativeControls` YouTube draws its own bar (used on touch screens, where
 * a tap has to land inside the player for sound to be allowed).
 */

const API_SRC = "https://www.youtube.com/iframe_api";
/** Served from the cookie-less domain. */
const PLAYER_HOST = "https://www.youtube-nocookie.com";
/** The API does not announce time: it is asked this often while a film is up (ms). */
const POLL_MS = 250;
/** No player after this long → treated as "could not load" (ms). */
const READY_TIMEOUT_MS = 15000;
/** play() that has not started by then was refused by the browser (ms). */
const PLAY_TIMEOUT_MS = 2500;

/* YT.PlayerState */
const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;
const BUFFERING = 3;

let apiPromise = null;

/** Loads YouTube's IFrame API once; resolves with the global `YT`. */
function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previous === "function") previous();
      resolve(window.YT);
    };
    const script = document.createElement("script");
    script.src = API_SRC;
    script.async = true;
    script.onerror = () => {
      apiPromise = null; // a later film may try again
      reject(new Error("YouTube's player could not be loaded"));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

/**
 * @param {string} ref  the work's `youtube` field
 * @param {{ title?: string, nativeControls?: boolean }} [opts]
 */
export function createYouTubeMedia(ref, { title = "", nativeControls = false } = {}) {
  const videoId = youtubeId(ref);

  /* The API swaps a placeholder for its <iframe>; this box is what the page
     holds on to from the start */
  const el = document.createElement("div");
  const mount = document.createElement("div");
  el.appendChild(mount);

  const state = {
    ready: false,
    failed: false,
    destroyed: false,
    paused: true,
    muted: false,
    volume: 1,
    time: 0,
    duration: 0,
    buffered: 0,
  };
  /** @type {Map<string, Set<{ fn: Function, once: boolean }>>} */
  const listeners = new Map();
  let player = null;
  let pendingPlay = null;
  let pollTimer = 0;
  let readyTimer = 0;

  function emit(type) {
    const set = listeners.get(type);
    if (!set) return;
    for (const entry of [...set]) {
      if (entry.once) set.delete(entry);
      try {
        entry.fn({ type, target: media });
      } catch (err) {
        console.error(err);
      }
    }
  }

  /** Calls a player method if the player is there; `fallback` otherwise. */
  function call(method, args = [], fallback = undefined) {
    try {
      if (player && typeof player[method] === "function") return player[method](...args);
    } catch {
      /* the player is gone or not ready for this yet */
    }
    return fallback;
  }

  function settlePlay(ok, reason) {
    if (!pendingPlay) return;
    window.clearTimeout(pendingPlay.timer);
    if (ok) pendingPlay.resolve();
    else pendingPlay.reject(Object.assign(new Error(reason || "play refused"), { name: "NotAllowedError" }));
    pendingPlay = null;
  }

  function fail() {
    if (state.failed || state.destroyed) return;
    state.failed = true;
    window.clearTimeout(readyTimer);
    window.clearInterval(pollTimer);
    settlePlay(false, "the film could not be loaded");
    emit("error");
  }

  function poll() {
    if (state.destroyed || !state.ready) return;
    const duration = Number(call("getDuration", [], 0)) || 0;
    if (duration && Math.abs(duration - state.duration) > 0.01) {
      state.duration = duration;
      emit("durationchange");
    }
    const time = Number(call("getCurrentTime", [], 0)) || 0;
    if (Math.abs(time - state.time) > 0.01) {
      state.time = time;
      emit("timeupdate");
    }
    const buffered = Number(call("getVideoLoadedFraction", [], 0)) || 0;
    if (Math.abs(buffered - state.buffered) > 0.005) {
      state.buffered = buffered;
      emit("progress");
    }
    const muted = Boolean(call("isMuted", [], state.muted));
    const volume = (Number(call("getVolume", [], state.volume * 100)) || 0) / 100;
    if (muted !== state.muted || Math.abs(volume - state.volume) > 0.005) {
      state.muted = muted;
      state.volume = volume;
      emit("volumechange");
    }
  }

  function onStateChange(event) {
    if (state.destroyed) return;
    const code = event?.data;
    if (code === PLAYING) {
      /* the captions come with the first frames: switched off again here */
      hideCaptions();
      const wasPaused = state.paused;
      state.paused = false;
      settlePlay(true);
      if (wasPaused) emit("play");
      emit("playing");
    } else if (code === PAUSED) {
      if (!state.paused) {
        state.paused = true;
        emit("pause");
      }
    } else if (code === ENDED) {
      state.paused = true;
      poll();
      emit("pause");
      emit("ended");
    } else if (code === BUFFERING) {
      emit("waiting");
    }
  }

  function hideCaptions() {
    call("setOption", ["captions", "track", {}]);
    call("unloadModule", ["captions"]);
    call("unloadModule", ["cc"]);
  }

  function onReady() {
    if (state.ready || state.destroyed) return;
    state.ready = true;
    window.clearTimeout(readyTimer);
    const frame = call("getIframe");
    if (frame) {
      frame.title = title || "YouTube";
      frame.style.cssText = "display:block;width:100%;height:100%;border:0";
    }
    hideCaptions();
    pollTimer = window.setInterval(poll, POLL_MS);
    poll();
    emit("loadeddata");
    emit("canplay");
  }

  if (!videoId) {
    window.setTimeout(fail, 0);
  } else {
    readyTimer = window.setTimeout(fail, READY_TIMEOUT_MS);
    loadApi()
      .then((YT) => {
        if (state.destroyed) return;
        player = new YT.Player(mount, {
          videoId,
          host: PLAYER_HOST,
          width: "100%",
          height: "100%",
          playerVars: {
            controls: nativeControls ? 1 : 0,
            disablekb: nativeControls ? 0 : 1,
            fs: nativeControls ? 1 : 0,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            /* no subtitles, even when the uploader turned them on by default */
            cc_load_policy: 0,
            origin: window.location.origin,
          },
          events: {
            onReady,
            onStateChange,
            /* YouTube loads its captions module on its own (and again later):
               unloading it each time keeps subtitles off */
            onApiChange: hideCaptions,
            /* 2 bad id · 5 cannot play here · 100 removed/private · 101/150 embedding not allowed */
            onError: fail,
          },
        });
      })
      .catch(fail);
  }

  const media = {
    /** The element to put in the page. */
    el,
    isYouTube: true,

    get paused() {
      return state.paused;
    },
    get readyState() {
      return state.ready ? 2 : 0;
    },
    get duration() {
      return state.duration || NaN;
    },
    get currentTime() {
      return state.time;
    },
    set currentTime(seconds) {
      state.time = Math.max(0, Number(seconds) || 0);
      call("seekTo", [state.time, true]);
      emit("timeupdate");
    },
    get muted() {
      return state.muted;
    },
    set muted(value) {
      state.muted = Boolean(value);
      call(state.muted ? "mute" : "unMute");
      emit("volumechange");
    },
    get volume() {
      return state.volume;
    },
    set volume(value) {
      state.volume = Math.min(1, Math.max(0, Number(value) || 0));
      call("setVolume", [Math.round(state.volume * 100)]);
      emit("volumechange");
    },
    /** How much of the film has loaded, 0–1. */
    get bufferedRatio() {
      return state.buffered;
    },
    /** YouTube does not say the film's size: the frame's own shape is used. */
    get videoWidth() {
      return 0;
    },
    get videoHeight() {
      return 0;
    },

    play() {
      if (pendingPlay) return pendingPlay.promise;
      if (!state.paused) return Promise.resolve();
      let resolve;
      let reject;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      /* The API has no "refused": a play that has not started in time was */
      const timer = window.setTimeout(() => settlePlay(false, "play did not start"), PLAY_TIMEOUT_MS);
      pendingPlay = { promise, resolve, reject, timer };
      call("playVideo");
      return promise;
    },
    pause() {
      call("pauseVideo");
    },
    /** YouTube's API has no fullscreen call; the page's own is used instead. */
    requestFullscreen() {},

    addEventListener(type, fn, opts) {
      if (typeof fn !== "function") return;
      const once = Boolean(opts && typeof opts === "object" && opts.once);
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add({ fn, once });
    },
    removeEventListener(type, fn) {
      const set = listeners.get(type);
      if (!set) return;
      for (const entry of set) if (entry.fn === fn) set.delete(entry);
    },

    destroy() {
      if (state.destroyed) return;
      state.destroyed = true;
      window.clearInterval(pollTimer);
      window.clearTimeout(readyTimer);
      if (pendingPlay) {
        window.clearTimeout(pendingPlay.timer);
        pendingPlay = null;
      }
      listeners.clear();
      call("destroy");
      player = null;
      el.remove();
    },
  };

  return media;
}
