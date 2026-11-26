import { vimeoEmbedUrl } from "./data/vimeo.js";

/**
 * A Vimeo video that behaves like a <video> element — just enough of one for
 * the detail's own player (detail.js) to drive it: play / pause, mute, seek,
 * and the events the controls listen to. Underneath it is Vimeo's embedded
 * player in an <iframe>, spoken to with the same messages Vimeo's own
 * player.js library sends (window.postMessage), so no extra dependency.
 *
 *   const media = createVimeoMedia("1158363335", { title: "Alfie's Mission" });
 *   frame.appendChild(media.el);
 *   media.addEventListener("loadeddata", () => media.play().catch(() => {}));
 *
 * With `nativeControls` Vimeo draws its own bar (used on touch screens, where a
 * tap has to land inside the player for sound to be allowed).
 */

const ORIGIN = "https://player.vimeo.com";
/** Player events the adapter listens to. */
const EVENTS = [
  "play",
  "playing",
  "pause",
  "ended",
  "timeupdate",
  "progress",
  "bufferstart",
  "bufferend",
  "volumechange",
  "durationchange",
  "error",
];
/** No answer from the player after this long → treated as "could not load" (ms). */
const READY_TIMEOUT_MS = 15000;
const PING_EVERY_MS = 400;

/**
 * @param {string} ref  the work's `vimeo` field
 * With `ambient` it starts by itself, muted, and loops (the film that opens a work).
 *
 * @param {{ title?: string, nativeControls?: boolean, ambient?: boolean }} [opts]
 */
export function createVimeoMedia(ref, { title = "", nativeControls = false, ambient = false } = {}) {
  const iframe = document.createElement("iframe");
  iframe.src = vimeoEmbedUrl(ref, { controls: nativeControls, ambient });
  iframe.title = title || "Vimeo";
  iframe.allow = "autoplay; fullscreen; picture-in-picture; encrypted-media";
  iframe.setAttribute("allowfullscreen", "");
  iframe.setAttribute("frameborder", "0");
  iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");

  const state = {
    ready: false,
    failed: false,
    destroyed: false,
    paused: true,
    muted: ambient,
    volume: 1,
    time: 0,
    duration: 0,
    buffered: 0,
    width: 0,
    height: 0,
  };
  /** @type {Map<string, Set<{ fn: Function, once: boolean }>>} */
  const listeners = new Map();
  /** A play() waiting for the player to say it started (or refused). */
  let pendingPlay = null;
  let pingTimer = 0;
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

  function post(method, value) {
    if (state.destroyed) return;
    const message = value === undefined ? { method } : { method, value };
    try {
      iframe.contentWindow?.postMessage(message, ORIGIN);
    } catch {
      /* the frame is not there (yet, or any more) */
    }
  }

  function setDuration(seconds) {
    const next = Number(seconds) || 0;
    if (!next || Math.abs(next - state.duration) < 0.01) return;
    state.duration = next;
    emit("durationchange");
  }

  function onReady() {
    if (state.ready || state.destroyed) return;
    state.ready = true;
    window.clearInterval(pingTimer);
    window.clearTimeout(readyTimer);
    for (const name of EVENTS) post("addEventListener", name);
    post("getDuration");
    post("getVolume");
    post("getMuted");
    post("getVideoWidth");
    post("getVideoHeight");
    emit("loadeddata");
    emit("canplay");
  }

  function fail() {
    if (state.failed || state.destroyed) return;
    state.failed = true;
    window.clearInterval(pingTimer);
    window.clearTimeout(readyTimer);
    emit("error");
  }

  function onPlayerEvent(name, data = {}) {
    switch (name) {
      case "play":
        state.paused = false;
        pendingPlay?.resolve();
        pendingPlay = null;
        emit("play");
        break;
      case "playing":
        state.paused = false;
        emit("playing");
        break;
      case "pause":
        state.paused = true;
        emit("pause");
        break;
      case "ended":
        state.paused = true;
        emit("ended");
        break;
      case "timeupdate":
        state.time = Number(data.seconds) || 0;
        setDuration(data.duration);
        emit("timeupdate");
        break;
      case "progress":
        state.buffered = Number(data.percent) || 0;
        emit("progress");
        break;
      case "bufferstart":
        emit("waiting");
        break;
      case "bufferend":
        emit("canplay");
        break;
      case "durationchange":
        setDuration(data.duration);
        break;
      case "volumechange":
        if (typeof data.volume === "number") state.volume = data.volume;
        if (typeof data.muted === "boolean") state.muted = data.muted;
        emit("volumechange");
        break;
      case "error":
        /* A call the player refused. play() refused = the browser wants the
           visitor to press play; anything about the video itself = it cannot
           be shown here. Other refusals (an option this video lacks) are noise. */
        if (data.method === "play") {
          pendingPlay?.reject(Object.assign(new Error(data.message || "play refused"), { name: data.name }));
          pendingPlay = null;
        } else if (!data.method || data.method === "ready" || data.method === "loadVideo") {
          fail();
        }
        break;
      default:
    }
  }

  function onMessage(event) {
    if (event.source !== iframe.contentWindow || event.origin !== ORIGIN) return;
    let data = event.data;
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
      } catch {
        return;
      }
    }
    if (!data || typeof data !== "object") return;

    if (data.event === "ready" || data.method === "ping") {
      onReady();
      return;
    }
    if (data.event) {
      onPlayerEvent(data.event, data.data || {});
      return;
    }
    /* Answers to the getters asked on ready */
    if (data.method === "getVideoWidth" || data.method === "getVideoHeight") {
      const size = Number(data.value) || 0;
      if (data.method === "getVideoWidth") state.width = size;
      else state.height = size;
      if (state.width && state.height) emit("resize");
    } else if (data.method === "getDuration") setDuration(data.value);
    else if (data.method === "getVolume" && typeof data.value === "number") {
      state.volume = data.value;
      emit("volumechange");
    } else if (data.method === "getMuted" && typeof data.value === "boolean") {
      state.muted = data.value;
      emit("volumechange");
    }
  }

  window.addEventListener("message", onMessage);
  /* The player announces itself once loaded; the ping covers a player that was
     ready before anyone was listening */
  iframe.addEventListener("load", () => post("ping"));
  pingTimer = window.setInterval(() => post("ping"), PING_EVERY_MS);
  readyTimer = window.setTimeout(fail, READY_TIMEOUT_MS);

  const media = {
    /** The element to put in the page. */
    el: iframe,
    isVimeo: true,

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
      post("setCurrentTime", state.time);
    },
    get muted() {
      return state.muted;
    },
    set muted(value) {
      state.muted = Boolean(value);
      post("setMuted", state.muted);
      emit("volumechange");
    },
    get volume() {
      return state.volume;
    },
    set volume(value) {
      state.volume = Math.min(1, Math.max(0, Number(value) || 0));
      post("setVolume", state.volume);
      emit("volumechange");
    },
    /** The film's own size in pixels (0 until Vimeo has said). */
    get videoWidth() {
      return state.width;
    },
    get videoHeight() {
      return state.height;
    },
    /** How much of the film has loaded, 0–1. */
    get bufferedRatio() {
      return state.buffered;
    },

    play() {
      if (pendingPlay) return pendingPlay.promise;
      let resolve;
      let reject;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      pendingPlay = { promise, resolve, reject };
      post("play", {});
      return promise;
    },
    pause() {
      post("pause", {});
    },
    /** Vimeo's own fullscreen (for browsers where the page cannot fullscreen an element). */
    requestFullscreen() {
      post("requestFullscreen", {});
    },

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
      post("pause", {});
      state.destroyed = true;
      window.clearInterval(pingTimer);
      window.clearTimeout(readyTimer);
      window.removeEventListener("message", onMessage);
      listeners.clear();
      pendingPlay = null;
      iframe.remove();
    },
  };

  return media;
}
