import "./lockup.css";
import { srcsetFor } from "./lib/responsive-image.js";
import "./works-lockup.css";
import gsap from "gsap";
import { bindCursorTargets } from "./cursor.js";
import { COVER_PLACEHOLDER } from "./data/cover.js";
import { previewOf } from "./data/preview.js";

/* ---------- Feel ---------- */

/** Drum radius, as a share of the view height. Smaller = tighter curve. */
const RADIUS_VH = 0.68;
/** Space between two cards along the drum, as a share of the view height. */
const GAP_VH = 0.05;
/** Cards further round the drum than this (radians) are not drawn. */
const VISIBLE_RAD = 1.25;
/** How far a neighbour dims as it turns away (0 = not at all). */
const DIM = 0.62;
/** Time constant (ms) of the glide towards the target position. */
const GLIDE_MS = 120;
/** After this long without input (ms) the wheel comes to rest on a card. */
const SETTLE_MS = 150;
/** A push shorter than this (px) from rest still moves on one card. */
const NUDGE_PX = 28;
/** Pointer travel (px) before a press counts as a drag rather than a click. */
const DRAG_START_PX = 6;
/** How much a flick carries on after release (ms of the release speed). */
const FLING_MS = 240;
/** Covers are loaded for the card in front and this many each way. */
const PRELOAD_NEIGHBOURS = 3;

const pad = (n) => String(n).padStart(2, "0");

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Works — OUR [ wheel ] WORKS.
 * Every work in the catalog sits on a vertical drum between the two words. The
 * drum turns with the mouse wheel / trackpad, by dragging, or with the arrow
 * keys, and always comes to rest on a card. The card in front plays its video
 * (muted) if it has one; clicking it opens the work through `onOpen`, clicking
 * another card brings that one to the front.
 *
 * The drum is virtual: cards are placed by their distance along it from the
 * current position, so it has no ends and any number of cards works.
 *
 * @param {HTMLElement} worksEl
 * @param {object} opts
 * @param {(project: object, sourceEl: HTMLElement) => void} opts.onOpen
 * @param {(name: string) => string} [opts.formatName]
 */
export function initWorksLockup(worksEl, { onOpen, formatName = (n) => n } = {}) {
  const wheelEl = worksEl.querySelector("[data-works-wheel]");
  const drumEl = worksEl.querySelector("[data-works-drum]");
  if (!wheelEl || !drumEl) return null;

  const stageEl = wheelEl.closest(".works__intro") ?? wheelEl;
  const probeEl = wheelEl.querySelector("[data-works-probe]");
  const counterEl = worksEl.querySelector("[data-works-progress]");
  const captionEl = worksEl.querySelector("[data-works-caption]");
  const liveEl = worksEl.querySelector("[data-works-live]");

  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  /** @type {{ el: HTMLElement, hit: HTMLButtonElement, frame: HTMLElement, project: object, h: number, c: number }[]} */
  let cards = [];
  let length = 0; /* arc length of one full turn (px) */
  let radius = 1;
  let pos = 0; /* where the drum is (px along the arc) */
  let target = 0; /* where it is heading */
  let restK = 0; /* card it rests on — unwrapped: k = turns × n + index */
  let active = -1;
  let raf = 0;
  let lastT = 0;
  let settleTimer = 0;
  let open = false;
  let onHold = false;
  let dragging = false;
  /** @type {{ index: number, video: HTMLVideoElement } | null} */
  let playing = null;
  /** Entrance roll (see prepare) — any real input takes over from it. */
  let roll = null;

  const canRun = () => open && !onHold && cards.length > 0;
  const mod = (v, m) => ((v % m) + m) % m;

  /* ---------- Geometry ---------- */

  /** Position (px) at which card k is in front. */
  function centerOf(k) {
    const n = cards.length;
    const turn = Math.floor(k / n);
    return turn * length + cards[k - turn * n].c;
  }

  /** The card nearest to a position, unwrapped. */
  function nearestK(p) {
    const n = cards.length;
    const turn = Math.floor(p / length);
    let best = turn * n;
    let bestDist = Infinity;
    for (let t = turn - 1; t <= turn + 1; t += 1) {
      for (let i = 0; i < n; i += 1) {
        const dist = Math.abs(t * length + cards[i].c - p);
        if (dist < bestDist) {
          bestDist = dist;
          best = t * n + i;
        }
      }
    }
    return best;
  }

  /** Size every card and lay them end to end along the drum. */
  function layout() {
    const n = cards.length;
    if (!n) return;
    const viewH = wheelEl.clientHeight || window.innerHeight;
    const maxW = wheelEl.clientWidth;
    const maxH = probeEl?.offsetHeight || viewH * 0.56;
    if (!viewH || !maxW) return;

    radius = RADIUS_VH * viewH;
    const gap = GAP_VH * viewH;

    let cursor = 0;
    cards.forEach((card, i) => {
      const ar = card.project.aspect > 0 ? card.project.aspect : 16 / 9;
      const w = Math.min(maxW, maxH * ar);
      const h = w / ar;
      card.h = h;
      card.el.style.width = `${Math.round(w)}px`;
      card.el.style.height = `${Math.round(h)}px`;
      if (i > 0) cursor += cards[i - 1].h / 2 + gap + h / 2;
      card.c = cursor;
    });
    length = cursor + cards[n - 1].h / 2 + gap + cards[0].h / 2;

    /* Stay on the same card across a resize */
    pos = target = centerOf(restK);
    render();
  }

  /* ---------- Drawing ---------- */

  function render() {
    const n = cards.length;
    if (!n || !length) return;
    const half = length / 2;
    let front = 0;
    let frontDist = Infinity;

    for (let i = 0; i < n; i += 1) {
      const card = cards[i];
      /* Signed distance along the drum from the front, the short way round */
      const d = mod(card.c - pos + half, length) - half;
      const a = d / radius;
      const abs = Math.abs(a);
      if (abs < frontDist) {
        frontDist = abs;
        front = i;
      }
      const near = abs <= VISIBLE_RAD;
      card.el.classList.toggle("is-near", near);
      if (!near) continue;
      card.el.style.transform =
        `translate(-50%, -50%) translateZ(${-radius}px) ` +
        `rotateX(${(-a).toFixed(4)}rad) translateZ(${radius}px)`;
      card.el.style.opacity = (1 - DIM * Math.min(1, abs / 0.7)).toFixed(3);
    }

    if (front !== active) setActive(front);
  }

  function setActive(index) {
    const prev = active;
    active = index;
    cards.forEach((card, i) => {
      const on = i === index;
      card.el.classList.toggle("is-active", on);
      card.hit.tabIndex = on ? 0 : -1;
    });
    loadCovers(index);
    const project = cards[index]?.project;
    if (counterEl) {
      counterEl.textContent = `${pad(index + 1)} / ${pad(cards.length)}`;
    }
    if (captionEl && project) captionEl.innerHTML = captionHTML(project);
    if (playing && playing.index !== index) stopVideo();
    if (prev === -1) announce();
  }

  /** Screen readers hear the work once the wheel has come to rest. */
  function announce() {
    const project = cards[active]?.project;
    if (!liveEl || !project) return;
    liveEl.textContent = `${formatName(project.name) || "Trabajo"} — ${active + 1} de ${cards.length}`;
  }

  function captionHTML(project) {
    const name = formatName(project.name) || "A Recreo work";
    const meta = project.meta || "";
    return `${escapeHtml(name)} <span class="works__caption-meta">${escapeHtml(meta)}</span>`;
  }

  /* ---------- Motion ---------- */

  function tick(now) {
    raf = 0;
    const dt = Math.min(64, now - (lastT || now));
    lastT = now;

    if (!dragging) {
      const diff = target - pos;
      if (reducedMotion || Math.abs(diff) < 0.4) pos = target;
      else pos += diff * (1 - Math.exp(-dt / GLIDE_MS));
    }
    render();

    if (dragging || pos !== target) {
      raf = requestAnimationFrame(tick);
    } else {
      lastT = 0;
      onRest();
    }
  }

  function run() {
    if (!raf) raf = requestAnimationFrame(tick);
  }

  /** Input arrived while the wheel was still rolling in: carry on from where it is. */
  function takeOver() {
    if (!roll) return;
    roll.kill();
    roll = null;
  }

  /** The wheel has stopped on a card. */
  function onRest() {
    if (settleTimer) return; /* still being pushed — not at rest yet */
    announce();
    if (canRun()) playVideo(active);
  }

  /** Come to rest on a card: the nearest one, or the next one after a short push. */
  function settle() {
    window.clearTimeout(settleTimer);
    settleTimer = 0;
    if (!cards.length) return;
    let k = nearestK(target);
    const pushed = target - centerOf(restK);
    if (k === restK && Math.abs(pushed) > NUDGE_PX) k += Math.sign(pushed);
    restK = k;
    target = centerOf(k);
    run();
  }

  function settleSoon() {
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(settle, SETTLE_MS);
  }

  /** Turn to the next (+1) or previous (-1) card. */
  function step(dir) {
    if (!cards.length) return;
    takeOver();
    window.clearTimeout(settleTimer);
    settleTimer = 0;
    restK += dir;
    target = centerOf(restK);
    run();
  }

  /** Bring a given card to the front the short way round. */
  function goTo(index) {
    const n = cards.length;
    let delta = mod(index - mod(restK, n), n);
    if (delta > n / 2) delta -= n;
    if (delta) step(delta);
  }

  /* ---------- Input: wheel / trackpad ---------- */

  let lastStepAt = 0;

  worksEl.addEventListener(
    "wheel",
    (e) => {
      if (!canRun()) return;
      if (e.ctrlKey) return; /* pinch-zoom */
      e.preventDefault();
      const viewH = wheelEl.clientHeight || window.innerHeight;
      let delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 32;
      else if (e.deltaMode === 2) delta *= viewH;
      if (!delta) return;
      takeOver();

      if (reducedMotion) {
        /* No glide: one card per gesture */
        const now = performance.now();
        if (now - lastStepAt < 260) return;
        lastStepAt = now;
        step(Math.sign(delta));
        return;
      }

      target += Math.max(-viewH, Math.min(viewH, delta));
      settleSoon();
      run();
    },
    { passive: false }
  );

  /* ---------- Input: drag / swipe ---------- */

  let pressed = false;
  let startY = 0;
  let startTarget = 0;
  let lastY = 0;
  let lastMoveT = 0;
  let speed = 0; /* px per ms, smoothed */
  let pointerId = null;
  let swallowClick = false;

  const release = (commit) => {
    if (!pressed) return;
    pressed = false;
    const wasDragging = dragging;
    dragging = false;
    stageEl.classList.remove("is-dragging");
    if (pointerId !== null && stageEl.hasPointerCapture?.(pointerId)) {
      stageEl.releasePointerCapture(pointerId);
    }
    pointerId = null;
    if (!wasDragging) return;

    /* The click that follows a drag must not open or turn anything */
    swallowClick = true;
    window.setTimeout(() => {
      swallowClick = false;
    }, 0);

    if (commit && !reducedMotion) {
      const viewH = wheelEl.clientHeight || window.innerHeight;
      const stale = performance.now() - lastMoveT > 90;
      const fling = stale ? 0 : -speed * FLING_MS;
      target += Math.max(-viewH * 1.2, Math.min(viewH * 1.2, fling));
    }
    settle();
  };

  stageEl.addEventListener("pointerdown", (e) => {
    if (!canRun()) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pressed = true;
    dragging = false;
    startY = lastY = e.clientY;
    /* Grab the drum where it is, even mid-glide */
    startTarget = pos;
    lastMoveT = performance.now();
    speed = 0;
    pointerId = e.pointerId;
  });

  stageEl.addEventListener("pointermove", (e) => {
    if (!pressed) return;
    const dy = e.clientY - startY;
    if (!dragging) {
      if (Math.abs(dy) < DRAG_START_PX) return;
      dragging = true;
      takeOver();
      stageEl.setPointerCapture?.(pointerId);
      stageEl.classList.add("is-dragging");
      window.clearTimeout(settleTimer);
      settleTimer = 0;
      stopVideo();
    }
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveT);
    speed = speed * 0.7 + ((e.clientY - lastY) / dt) * 0.3;
    lastY = e.clientY;
    lastMoveT = now;
    /* The card under the finger follows it: 1 px of travel = 1 px of drum */
    pos = target = startTarget - dy;
    run();
  });

  stageEl.addEventListener("pointerup", () => release(true));
  stageEl.addEventListener("pointercancel", () => release(false));

  stageEl.addEventListener(
    "click",
    (e) => {
      if (!swallowClick) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true
  );

  /* ---------- Input: keyboard ---------- */

  window.addEventListener("keydown", (e) => {
    if (!canRun() || e.defaultPrevented) return;
    if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
    if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "PageDown") {
      e.preventDefault();
      step(1);
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      step(-1);
    }
  });

  /* ---------- Film: only the card in front plays ---------- */

  function stopVideo() {
    if (!playing) return;
    const { video } = playing;
    playing = null;
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
  }

  /** Phones and data-saving connections get the light clip instead of the whole film. */
  const preferLight =
    window.matchMedia("(max-width: 799px)").matches ||
    Boolean(navigator.connection?.saveData);

  function playVideo(index, { full = false } = {}) {
    const card = cards[index];
    if (!card?.project.video || reducedMotion) {
      stopVideo();
      return;
    }
    if (playing?.index === index) return;
    stopVideo();
    const film = card.project.video;
    const light = !full && preferLight ? previewOf(card.project) : "";

    const video = document.createElement("video");
    video.className = "works-card__video";
    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.setAttribute("aria-hidden", "true");
    video.preload = "auto";
    video.src = light || film;

    video.addEventListener(
      "playing",
      () => {
        if (playing?.video === video) video.classList.add("is-ready");
      },
      { once: true }
    );
    /* No light clip after all → the film itself; no film either → the cover stays */
    video.addEventListener(
      "error",
      () => {
        if (playing?.video !== video) return;
        stopVideo();
        if (light && light !== film) playVideo(index, { full: true });
      },
      { once: true }
    );

    card.frame.appendChild(video);
    playing = { index, video };
    video.play().catch(() => {});
  }

  /* ---------- Covers: loaded as they come round ---------- */

  function loadCovers(index) {
    const n = cards.length;
    const reach = Math.min(PRELOAD_NEIGHBOURS, Math.floor(n / 2));
    for (let d = -reach; d <= reach; d += 1) {
      const img = cards[mod(index + d, n)]?.el.querySelector("img[data-src]");
      if (!img) continue;
      const set = srcsetFor(img.dataset.src);
      if (set) {
        img.sizes = "(min-width: 800px) 40vw, 80vw";
        img.srcset = set;
      }
      img.src = img.dataset.src;
      delete img.dataset.src;
    }
  }

  /* ---------- Cards ---------- */

  function cardHTML(project) {
    const name = formatName(project.name) || "A Recreo work";
    return `
      <button type="button" class="works-card__hit" data-cursor="Watch" tabindex="-1" aria-label="Watch ${escapeHtml(name)}">
        <span class="works-card__frame">
          <span class="works-card__name" aria-hidden="true">${escapeHtml(name)}</span>
          <img
            class="works-card__img"
            src="${COVER_PLACEHOLDER}"
            data-src="${escapeHtml(project.img || COVER_PLACEHOLDER)}"
            alt="Still from ${escapeHtml(name)}"
            decoding="async"
            draggable="false"
          />
        </span>
      </button>
    `;
  }

  /** Replace the cards (first load, and every time the filter changes). */
  function setProjects(list) {
    stopVideo();
    window.clearTimeout(settleTimer);
    settleTimer = 0;
    const projects = Array.isArray(list) ? list : [];
    drumEl.innerHTML = "";

    cards = projects.map((project, index) => {
      const el = document.createElement("li");
      el.className = "works-card";
      el.innerHTML = cardHTML(project);
      const hit = el.querySelector(".works-card__hit");
      const frame = el.querySelector(".works-card__frame");
      hit.addEventListener("click", () => {
        if (!canRun()) return;
        if (index === active) onOpen?.(project, frame, index);
        else goTo(index);
      });
      drumEl.appendChild(el);
      return { el, hit, frame, project, h: 0, c: 0 };
    });

    bindCursorTargets(drumEl);
    wheelEl.hidden = cards.length === 0;
    if (!cards.length) {
      if (counterEl) counterEl.textContent = "00 / 00";
      if (captionEl) captionEl.textContent = "";
    }
    takeOver();
    restK = 0;
    pos = target = 0;
    active = -1;
    layout();
    if (canRun()) playVideo(active);
  }

  window.addEventListener("resize", () => {
    if (open) layout();
  });

  return {
    /** Elements the Works entrance animates. */
    words: [...worksEl.querySelectorAll(".works-lockup .lockup__word")],
    wheel: wheelEl,
    setProjects,
    /**
     * Works is opening: measure (sizes are only known once it is displayed) and
     * go back to the first card. Returns a tween that rolls the drum into
     * place, for the entrance timeline (null when there is nothing to roll).
     */
    prepare() {
      stopVideo();
      takeOver();
      window.clearTimeout(settleTimer);
      settleTimer = 0;
      restK = 0;
      layout();
      if (!cards.length || reducedMotion) return null;
      const viewH = wheelEl.clientHeight || window.innerHeight;
      const state = { p: target - viewH * 1.1 };
      pos = state.p;
      render();
      const tween = gsap.to(state, {
        p: target,
        duration: 1.6,
        ease: "expo.out",
        onUpdate: () => {
          if (roll !== tween) return;
          pos = state.p;
          render();
        },
        onComplete: () => {
          if (roll !== tween) return;
          roll = null;
          pos = target;
          render();
          announce();
          if (canRun()) playVideo(active);
        },
      });
      roll = tween;
      return tween;
    },
    /** Works is open: the wheel answers to input, the front card plays once at rest. */
    start() {
      open = true;
      onHold = false;
      if (roll) return;
      pos = target;
      render();
      playVideo(active);
    },
    /**
     * Bring a work to the front at once (no glide) and return its card's frame.
     * Used while a work's detail is open on top and Prev / Next moves on: the
     * wheel follows behind it, so the film flies back to the right card.
     */
    showProject(id) {
      const index = cards.findIndex((card) => String(card.project.id) === String(id));
      if (index < 0) return null;
      takeOver();
      window.clearTimeout(settleTimer);
      settleTimer = 0;
      const n = cards.length;
      let delta = mod(index - mod(restK, n), n);
      if (delta > n / 2) delta -= n;
      restK += delta;
      pos = target = centerOf(restK);
      render();
      return cards[index].frame;
    },
    /** The works on the wheel right now, in order. */
    get projects() {
      return cards.map((card) => card.project);
    },
    /** Works closed. */
    stop() {
      open = false;
      takeOver();
      window.clearTimeout(settleTimer);
      settleTimer = 0;
      release(false);
      stopVideo();
    },
    /** A work's detail/player is open on top (true) or was closed (false). */
    hold(value) {
      if (onHold === value) return;
      onHold = value;
      if (value) {
        release(false);
        stopVideo();
      } else if (canRun()) {
        playVideo(active);
      }
    },
  };
}
