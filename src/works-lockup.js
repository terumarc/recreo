import { createLockupCarousel } from "./lockup.js";
import "./works-lockup.css";
import { bindCursorTargets } from "./cursor.js";
import { COVER_PLACEHOLDER } from "./data/cover.js";

/** Seconds each work stays up before the carousel moves on by itself. */
const AUTOPLAY_S = 5;
/** Covers are loaded for the active card and this many neighbours each side. */
const PRELOAD_NEIGHBOURS = 1;

const pad = (n) => String(n).padStart(2, "0");

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Works intro — OUR [ carousel ] WORKS.
 * One card per work in the catalog. A work with a video plays it (muted, looped)
 * while its card is up; one without shows its cover. Clicking a card opens the
 * work through `onOpen`. The carousel is the shared lockup component (lockup.js).
 *
 * @param {HTMLElement} worksEl
 * @param {object} opts
 * @param {(project: object, sourceEl: HTMLElement) => void} opts.onOpen
 * @param {(name: string) => string} [opts.formatName]
 */
export function initWorksLockup(worksEl, { onOpen, formatName = (n) => n } = {}) {
  const carouselEl = worksEl.querySelector("[data-works-carousel]");
  if (!carouselEl) return null;

  const trackEl = carouselEl.querySelector("[data-lockup-track]");
  const midEl = worksEl.querySelector("[data-works-lockup]");
  const counterEl = worksEl.querySelector("[data-works-counter]");
  const scrollEl = worksEl.querySelector("[data-works-scroll]");

  let projects = [];
  let cards = [];
  let open = false;
  let onHold = false;
  let inView = true;
  /** @type {{ index: number, video: HTMLVideoElement } | null} */
  let playing = null;

  const canRun = () => open && !onHold && inView;

  /* ---------- Film: only the card that is up plays ---------- */

  function stopVideo() {
    if (!playing) return;
    const { video } = playing;
    playing = null;
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
  }

  function playVideo(index) {
    const project = projects[index];
    const frame = cards[index]?.querySelector(".works-card__frame");
    if (!project?.video || !frame || carousel.reducedMotion) {
      stopVideo();
      return;
    }
    if (playing?.index === index) return;
    stopVideo();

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
    video.src = project.video;

    video.addEventListener(
      "playing",
      () => {
        if (playing?.video === video) video.classList.add("is-ready");
      },
      { once: true }
    );
    /* A missing file just leaves the cover showing */
    video.addEventListener(
      "error",
      () => {
        if (playing?.video === video) stopVideo();
      },
      { once: true }
    );

    frame.appendChild(video);
    playing = { index, video };
    video.play().catch(() => {});
  }

  /* ---------- Covers: loaded as they come near ---------- */

  function loadCovers(index) {
    const n = cards.length;
    for (let d = -PRELOAD_NEIGHBOURS; d <= PRELOAD_NEIGHBOURS; d += 1) {
      const img = cards[(((index + d) % n) + n) % n]?.querySelector("img[data-src]");
      if (!img) continue;
      img.src = img.dataset.src;
      delete img.dataset.src;
    }
  }

  const carousel = createLockupCarousel(carouselEl, {
    autoplaySeconds: AUTOPLAY_S,
    onChange: (index) => {
      if (!cards.length) return;
      loadCovers(index);
      if (counterEl) {
        counterEl.textContent = `(${pad(index + 1)} / ${pad(cards.length)})`;
      }
      if (canRun()) playVideo(index);
      else stopVideo();
    },
  });

  function sync() {
    if (canRun()) {
      carousel.start();
      playVideo(carousel.index);
    } else {
      carousel.stop();
      stopVideo();
    }
  }

  /* ---------- Cards ---------- */

  function cardHTML(project) {
    const name = formatName(project.name) || "Trabajo Recreo";
    const meta = project.meta ? `(${project.meta})` : "";
    return `
      <button type="button" class="works-card__hit" data-cursor="Ver" aria-label="Ver ${escapeHtml(name)}">
        <span class="works-card__frame">
          <img
            class="works-card__img"
            src="${COVER_PLACEHOLDER}"
            data-src="${escapeHtml(project.img || COVER_PLACEHOLDER)}"
            alt="Fotograma de ${escapeHtml(name)}"
            decoding="async"
            draggable="false"
          />
        </span>
      </button>
      <p class="works-card__caption">${escapeHtml(name)} <span class="works-card__meta">${escapeHtml(meta)}</span></p>
    `;
  }

  /** Replace the cards (first load, and every time the filter changes). */
  function setProjects(list) {
    stopVideo();
    projects = Array.isArray(list) ? list : [];
    trackEl.innerHTML = "";

    cards = projects.map((project, index) => {
      const li = document.createElement("li");
      li.className = "lockup-card works-card";
      li.dataset.lockupSlide = "";
      li.dataset.ar = String(project.aspect > 0 ? project.aspect : 16 / 9);
      li.innerHTML = cardHTML(project);
      li.querySelector(".works-card__hit").addEventListener("click", () => {
        onOpen?.(project, li.querySelector(".works-card__frame"), index);
      });
      trackEl.appendChild(li);
      return li;
    });

    bindCursorTargets(trackEl);
    carousel.refresh();
    if (midEl) midEl.hidden = cards.length === 0;
    sync();
  }

  /* ---------- Controls ---------- */

  worksEl.querySelector("[data-works-prev]")?.addEventListener("click", () => {
    carousel.step(-1);
  });
  worksEl.querySelector("[data-works-next]")?.addEventListener("click", () => {
    carousel.step(1);
  });

  window.addEventListener("keydown", (e) => {
    if (!canRun() || e.defaultPrevented) return;
    if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
    if (e.key === "ArrowRight") carousel.step(1);
    else if (e.key === "ArrowLeft") carousel.step(-1);
  });

  /* Scrolled down into the projects: the intro carousel rests */
  if (scrollEl && typeof IntersectionObserver !== "undefined") {
    new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        sync();
      },
      { root: scrollEl, threshold: 0.35 }
    ).observe(carouselEl);
  }

  return {
    /** Elements the Works entrance animates. */
    words: [...worksEl.querySelectorAll(".works-lockup .lockup__word")],
    mid: midEl,
    setProjects,
    /** Works is opening: back to the first card (it runs once start() is called). */
    prepare() {
      carousel.show(0, { immediate: true });
    },
    /** Works is open and settled: let the carousel run. */
    start() {
      open = true;
      onHold = false;
      sync();
    },
    /** Works closed. */
    stop() {
      open = false;
      sync();
    },
    /** A work's detail/player is open on top (true) or was closed (false). */
    hold(value) {
      if (onHold === value) return;
      onHold = value;
      sync();
    },
  };
}
