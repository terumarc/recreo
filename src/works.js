import gsap from "gsap";
import { openDetail, isDetailOpen } from "./detail.js";
import { bindCursorTargets } from "./cursor.js";
import {
  getProjects,
  orientationFromAspect,
} from "./data/works-api.js";
import { COVER_PLACEHOLDER, guardBrokenCovers } from "./data/cover.js";
import { bindBrandFooter, unbindBrandFooter } from "./brand-footer.js";
import { initWorksLockup } from "./works-lockup.js";

/**
 * Works — one project per screen.
 * Same language as the home: corner chrome in bold display type and a centred
 * statement (OUR [ carousel of every work ] WORKS — see works-lockup.js); then
 * every project takes the whole view, with its title set on top
 * like the home motto. Scrolling brings the next one up from below as a card
 * that grows into place while the current one recedes. Clicking opens the
 * existing detail/player through the ghost tile.
 */

let worksEl = null;
let scrollEl = null;
let wallEl = null;
let stageEl = null;
let ghostTile = null;
let progressEl = null;
let scopeEl = null;
/** Intro carousel (OUR · WORKS) — see works-lockup.js */
let lockup = null;
let isOpen = false;
let openTween = null;
let activeFilter = "all";
let reducedMotion = false;
let stageRaf = 0;
let settleTimer = 0;
/** @type {{ el: HTMLElement, hit: HTMLElement, frame: HTMLElement, shade: HTMLElement, info: HTMLElement, backdrop: HTMLElement, project: object }[]} */
let slides = [];
/** @type {{ index: number, video: HTMLVideoElement } | null} */
let activePreview = null;

/* Entering card: starts this small and this rounded, grows to the full view. */
const ENTER_SCALE = 0.8;
const ENTER_RADIUS_PX = 28;
/* A cover fills the view only if cropping stays moderate; otherwise it is shown whole. */
const COVER_RATIO_MIN = 0.72;
const COVER_RATIO_MAX = 1.4;

const FILTERS = [
  { id: "all", label: "All", scope: "(all of it)" },
  { id: "film", label: "Film", scope: "(film)" },
  { id: "instagram", label: "Instagram", scope: "(instagram)" },
];

export function initWorks() {
  worksEl = document.querySelector("#works");
  if (!worksEl) return;
  guardBrokenCovers(worksEl);

  scrollEl = worksEl.querySelector("[data-works-scroll]");
  wallEl = worksEl.querySelector("[data-works-wall]");
  ghostTile = worksEl.querySelector("[data-works-ghost]");
  progressEl = worksEl.querySelector("[data-works-progress]");
  scopeEl = worksEl.querySelector("[data-works-scope]");

  reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  bindCursorTargets(worksEl);
  lockup = initWorksLockup(worksEl, {
    formatName: displayName,
    onOpen: (project, sourceEl) => openProject(project, -1, sourceEl),
  });
  buildFilters();
  renderWall(activeFilter);
  watchFooter();

  scrollEl?.addEventListener("scroll", requestStageUpdate, { passive: true });
  window.addEventListener("resize", () => {
    if (!isOpen) return;
    layoutSlides();
    updateStage();
  });

  worksEl.querySelectorAll("[data-works-close]").forEach((el) => {
    el.addEventListener("click", () => closeWorks());
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen && !isDetailOpen()) closeWorks();
  });

  /* After detail closes, keep ghost measurement tile invisible */
  const bodyMo = new MutationObserver(() => {
    if (document.body.classList.contains("detail-open")) {
      window.clearTimeout(settleTimer);
      stopPreview();
      lockup?.hold(true);
      return;
    }
    lockup?.hold(false);
    if (isOpen) requestStageUpdate();
    if (!ghostTile) return;
    gsap.set(ghostTile, {
      autoAlpha: 0,
      visibility: "hidden",
      clearProps: "top,left,width,height,zIndex",
    });
  });
  bodyMo.observe(document.body, {
    attributes: true,
    attributeFilter: ["class"],
  });
}

export function isWorksOpen() {
  return isOpen;
}

/* ---------- Filters: the active one wears the parentheses, like (Menu) ---------- */

function buildFilters() {
  const host = worksEl.querySelector("[data-works-filters]");
  if (!host) return;
  host.innerHTML = "";

  FILTERS.forEach((f) => {
    const active = f.id === activeFilter;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "works__filter";
    btn.dataset.filter = f.id;
    btn.dataset.cursor = f.label;
    btn.setAttribute("aria-pressed", active ? "true" : "false");
    btn.textContent = active ? `(${f.label})` : f.label;
    btn.addEventListener("click", () => setFilter(f.id));
    host.appendChild(btn);
  });

  bindCursorTargets(host);
}

function setFilter(id) {
  if (id === activeFilter) return;
  activeFilter = id;
  buildFilters();
  stopPreview();

  const rebuild = () => {
    renderWall(activeFilter);
    if (scrollEl) scrollEl.scrollTop = 0;
  };

  if (!slides.length || reducedMotion) {
    rebuild();
    return;
  }

  gsap.to(wallEl, {
    autoAlpha: 0,
    duration: 0.24,
    ease: "power3.in",
    onComplete: () => {
      rebuild();
      gsap.to(wallEl, { autoAlpha: 1, duration: 0.5, ease: "expo.out" });
    },
  });
}

/* ---------- The wall: a pinned stage, one project per screen ---------- */

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** "ALFIE'S MISSION" → "Alfie's Mission" — the home speaks in sentence case, not caps. */
function displayName(name) {
  const raw = String(name || "").trim();
  if (!raw || raw !== raw.toUpperCase()) return raw;
  return raw
    .split(/(\s+)/)
    .map((word) =>
      /\d/.test(word) || word.length < 2
        ? word
        : word.charAt(0) + word.slice(1).toLowerCase()
    )
    .join("");
}

function clamp01(n) {
  return Math.min(1, Math.max(0, n));
}

function viewHeight() {
  return scrollEl?.clientHeight || window.innerHeight;
}

function slideHTML(project) {
  const name = displayName(project.name);
  const alt = project.name ? `Fotograma de ${project.name}` : "Trabajo Recreo";
  const meta = project.meta ? `(${project.meta})` : "";

  return `
    <button type="button" class="works-slide__hit" data-cursor="Ver" aria-label="${escapeHtml(name || "Ver trabajo")}">
      <span class="works-slide__backdrop" aria-hidden="true"></span>
      <span class="works-slide__frame">
        <img
          class="works-slide__img"
          src="${escapeHtml(project.img || COVER_PLACEHOLDER)}"
          alt="${escapeHtml(alt)}"
          decoding="async"
          draggable="false"
        />
      </span>
      <span class="works-slide__shade" aria-hidden="true"></span>
      <span class="works-slide__info">
        <span class="works-slide__title">${escapeHtml(name)}</span>
        <span class="works-slide__meta">${escapeHtml(meta)}</span>
      </span>
    </button>
  `;
}

/**
 * Structure: a sticky full-view stage holds every slide stacked; below it, one
 * empty "stop" per project gives the scroller its length and its snap points.
 */
function renderWall(channel) {
  if (!wallEl) return;
  stopPreview();

  const projects = getProjects({ channel });
  lockup?.setProjects(projects);
  wallEl.innerHTML = "";

  stageEl = document.createElement("div");
  stageEl.className = "works__stage";

  const stops = document.createDocumentFragment();

  slides = projects.map((project, index) => {
    const el = document.createElement("article");
    el.className = "works-slide";
    el.dataset.id = String(project.id);
    el.dataset.channel = project.channel || "film";
    el.style.zIndex = String(index + 1);
    el.innerHTML = slideHTML(project);

    const hit = el.querySelector(".works-slide__hit");
    hit.addEventListener("click", () => openProject(project, index));
    /* Keyboard: tabbing to a project brings it into view. */
    hit.addEventListener("focus", () => {
      if (!isOpen || currentIndex() === index) return;
      scrollToSlide(index);
    });

    stageEl.appendChild(el);

    const stop = document.createElement("div");
    stop.className = "works__stop";
    stop.setAttribute("aria-hidden", "true");
    stops.appendChild(stop);

    return {
      el,
      hit,
      frame: el.querySelector(".works-slide__frame"),
      shade: el.querySelector(".works-slide__shade"),
      info: el.querySelector(".works-slide__info"),
      backdrop: el.querySelector(".works-slide__backdrop"),
      project,
    };
  });

  wallEl.appendChild(stageEl);
  wallEl.appendChild(stops);
  bindCursorTargets(wallEl);
  updateCount(projects.length);
  layoutSlides();
  updateStage();
}

function updateCount(n) {
  const countEl = worksEl.querySelector("[data-works-count]");
  if (countEl) countEl.textContent = String(n);
  const filter = FILTERS.find((f) => f.id === activeFilter);
  if (scopeEl && filter) scopeEl.textContent = filter.scope;
}

/** Size each cover: fill the view when the crop is moderate, otherwise show it whole. */
function layoutSlides() {
  if (!wallEl) return;
  const vw = scrollEl?.clientWidth || window.innerWidth;
  const vh = viewHeight();
  if (!vw || !vh) return;
  worksEl.style.setProperty("--works-vh", `${vh}px`);
  const viewAspect = vw / vh;

  for (const s of slides) {
    const aspect = s.project.aspect > 0 ? s.project.aspect : 16 / 9;
    const ratio = aspect / viewAspect;
    const cover = ratio >= COVER_RATIO_MIN && ratio <= COVER_RATIO_MAX;
    s.el.classList.toggle("works-slide--cover", cover);
    s.el.classList.toggle("works-slide--contain", !cover);

    let w = vw;
    let h = vh;
    if (!cover) {
      if (aspect > viewAspect) h = vw / aspect;
      else w = vh * aspect;
    }
    s.frame.style.width = `${Math.round(w)}px`;
    s.frame.style.height = `${Math.round(h)}px`;
  }
}

/** Scroll position in "projects": 0 = first project in place, 1 = second… (negative = still on the intro). */
function stageOffset() {
  if (!scrollEl || !wallEl) return 0;
  return (scrollEl.scrollTop - wallEl.offsetTop) / viewHeight();
}

function currentIndex() {
  if (!slides.length) return -1;
  return Math.min(slides.length - 1, Math.max(0, Math.round(stageOffset())));
}

function scrollToSlide(index) {
  if (!scrollEl || !wallEl) return;
  scrollEl.scrollTo({
    top: wallEl.offsetTop + index * viewHeight(),
    behavior: reducedMotion ? "auto" : "smooth",
  });
}

function requestStageUpdate() {
  if (stageRaf) return;
  stageRaf = requestAnimationFrame(() => {
    stageRaf = 0;
    updateStage();
  });
}

/**
 * Scroll-driven choreography.
 *  - the next project rides up from below as a smaller, rounded card and grows to full view
 *  - its title fades up once the card is nearly in place
 *  - the project being covered darkens and eases back
 */
function updateStage() {
  if (!scrollEl || !wallEl) return;
  const offset = stageOffset();
  const n = slides.length;

  slides.forEach((s, i) => {
    const near = Math.abs(i - offset) <= 2;
    s.el.classList.toggle("is-near", near);
    if (!near) return;

    /* Lazy: only nearby contained covers carry their blurred backdrop. */
    if (!s.backdrop.dataset.set && s.el.classList.contains("works-slide--contain")) {
      s.backdrop.dataset.set = "1";
      s.backdrop.style.backgroundImage = `url("${String(s.project.img || "").replaceAll('"', "%22")}")`;
    }

    /* d > 0: still below the view · d ≤ 0: in place (and being covered as it goes negative) */
    let d = i - Math.max(offset, 0);
    let enter = clamp01(1 - d);
    if (i === 0 && offset < 0) {
      /* The first project arrives with the stage itself, right after the intro. */
      d = 0;
      enter = clamp01(1 + offset);
    }
    const covered = clamp01(-d);

    if (reducedMotion) {
      s.el.style.transform = d >= 0.5 ? "translate3d(0, 100%, 0)" : "none";
      s.hit.style.transform = "none";
      s.hit.style.borderRadius = "0";
      s.shade.style.setProperty("--shade", "0.28");
      s.info.style.opacity = "1";
      s.info.style.transform = "none";
      return;
    }

    const eased = 1 - Math.pow(1 - enter, 2);
    const scale = (ENTER_SCALE + (1 - ENTER_SCALE) * eased) * (1 - 0.06 * covered);
    const reveal = clamp01((enter - 0.55) / 0.45);

    s.el.style.transform = `translate3d(0, ${(Math.max(d, 0) * 100).toFixed(3)}%, 0)`;
    s.hit.style.transform = `scale(${scale.toFixed(4)})`;
    s.hit.style.borderRadius = `${((1 - eased) * ENTER_RADIUS_PX).toFixed(1)}px`;
    s.shade.style.setProperty("--shade", (0.28 + 0.5 * covered).toFixed(3));
    s.info.style.opacity = (reveal * (1 - covered)).toFixed(3);
    s.info.style.transform = `translate3d(0, ${((1 - reveal) * 2.5 - covered * 3).toFixed(2)}rem, 0)`;
  });

  if (progressEl) {
    const pad = (v) => String(v).padStart(2, "0");
    progressEl.textContent =
      n && offset > -0.5 ? `(${pad(currentIndex() + 1)} / ${pad(n)})` : "(Scroll)";
  }

  /* Once the scroll settles on a project, its film plays (muted) in place. */
  window.clearTimeout(settleTimer);
  if (activePreview && activePreview.index !== currentIndex()) stopPreview();
  settleTimer = window.setTimeout(() => {
    if (!isOpen || isDetailOpen()) return;
    const off = stageOffset();
    const idx = currentIndex();
    if (idx < 0 || Math.abs(off - idx) > 0.06) return;
    startPreview(idx);
  }, 320);
}

/* ---------- Preview: the settled project's film plays inside its cover (muted, one at a time) ---------- */

function startPreview(index) {
  const s = slides[index];
  if (!s || !s.project.video || reducedMotion) return;
  if (activePreview?.index === index) return;
  stopPreview();

  const video = document.createElement("video");
  video.className = "works-slide__video";
  video.muted = true;
  video.defaultMuted = true;
  video.loop = true;
  video.playsInline = true;
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  video.setAttribute("aria-hidden", "true");
  video.preload = "auto";
  video.src = s.project.video;

  video.addEventListener(
    "playing",
    () => {
      if (activePreview?.video === video) video.classList.add("is-ready");
    },
    { once: true }
  );
  video.addEventListener("error", () => stopPreview(index), { once: true });

  s.frame.appendChild(video);
  activePreview = { index, video };
  video.play().catch(() => {});
}

function stopPreview(index) {
  if (!activePreview) return;
  if (index != null && activePreview.index !== index) return;
  const { video } = activePreview;
  activePreview = null;
  video.pause();
  video.removeAttribute("src");
  video.load();
  video.remove();
}

/** The bottom dock (filters + progress) steps aside once the footer scrolls in. */
function watchFooter() {
  const footer = worksEl.querySelector(".brand-footer");
  if (!footer || !scrollEl || typeof IntersectionObserver === "undefined") return;
  new IntersectionObserver(
    ([entry]) => {
      worksEl.classList.toggle("works--at-footer", entry.isIntersecting);
    },
    { root: scrollEl, rootMargin: "0px 0px -12% 0px" }
  ).observe(footer);
}

function hydrateGhost(project, sourceRect) {
  if (!ghostTile) return ghostTile;

  ghostTile.dataset.name = project.name || "";
  ghostTile.dataset.meta = project.meta || "";
  ghostTile.dataset.aspect = String(project.aspect);
  ghostTile.dataset.orientation = orientationFromAspect(project.aspect);

  ghostTile.dataset.workId = String(project.id ?? "");
  if (project.caption) ghostTile.dataset.caption = project.caption;
  else delete ghostTile.dataset.caption;
  if (project.video) ghostTile.dataset.video = project.video;
  else delete ghostTile.dataset.video;

  if (project.source === "instagram") {
    ghostTile.dataset.source = "instagram";
    ghostTile.dataset.instagramUrl = project.url || "";
    delete ghostTile.dataset.url;
  } else {
    delete ghostTile.dataset.source;
    delete ghostTile.dataset.instagramUrl;
    if (project.url) ghostTile.dataset.url = project.url;
    else delete ghostTile.dataset.url;
  }

  const media = ghostTile.querySelector(".tile__media");
  const img = ghostTile.querySelector(".tile__media img");
  if (media) media.style.aspectRatio = `${project.aspect}`;
  if (img) {
    delete img.dataset.fallback;
    img.src = project.img || COVER_PLACEHOLDER;
    img.alt = project.name
      ? `Fotograma del proyecto ${project.name}`
      : "Trabajo Recreo Studios";
    img.classList.add("is-active");
  }

  const top = sourceRect?.top ?? window.innerHeight * 0.28;
  const left = sourceRect?.left ?? window.innerWidth * 0.5 - 160;
  const width = sourceRect?.width ?? Math.min(320, window.innerWidth * 0.4);
  const height = width / (project.aspect || 16 / 9);

  gsap.set(ghostTile, {
    position: "fixed",
    top,
    left,
    width,
    height,
    autoAlpha: 1,
    visibility: "visible",
    zIndex: 130,
    pointerEvents: "none",
  });

  return ghostTile;
}

/** @param {HTMLElement} [sourceEl] element the detail grows from (defaults to the project's slide) */
function openProject(project, index, sourceEl) {
  const s = slides[index];
  const rect = (sourceEl || s?.frame || s?.hit)?.getBoundingClientRect();
  const sourceRect = {
    top: rect?.top ?? 0,
    left: rect?.left ?? 0,
    width: rect?.width || window.innerWidth,
    height: rect?.height || 0,
  };
  if (!sourceRect.height) {
    sourceRect.height = sourceRect.width / (project.aspect || 16 / 9);
  }

  window.clearTimeout(settleTimer);
  stopPreview();
  const tile = hydrateGhost(project, sourceRect);
  if (!tile) return;
  openDetail(tile);
}

export function openWorks() {
  if (!worksEl || isOpen) return;
  isOpen = true;

  worksEl.removeAttribute("hidden");
  worksEl.setAttribute("aria-hidden", "false");
  document.body.classList.add("works-open");

  if (scrollEl) scrollEl.scrollTop = 0;
  /* Sizes are only known once the overlay is displayed. */
  layoutSlides();
  updateStage();
  lockup?.prepare();

  const bar = worksEl.querySelector(".works__bar");
  const dock = worksEl.querySelector(".works__dock");
  const lines = lockup?.words ?? [];
  const card = lockup?.mid ?? [];
  const hint = worksEl.querySelector(".works__hint");

  openTween?.kill();
  gsap.killTweensOf([worksEl, bar, dock, lines, card, hint, wallEl]);
  gsap.set(worksEl, { autoAlpha: 1 });

  const onDone = () => {
    scrollEl?.focus({ preventScroll: true });
    bindBrandFooter(scrollEl);
    lockup?.start();
  };

  if (reducedMotion) {
    gsap.set([lines, hint, wallEl], { autoAlpha: 1, y: 0 });
    gsap.set([bar, dock, card], { clearProps: "all" });
    onDone();
    window.dispatchEvent(new CustomEvent("recreo:works-open"));
    return;
  }

  /* Same entrance grammar as the home intro: chrome drops in, statement rises, card is set down. */
  gsap.set(bar, { autoAlpha: 0, y: -14 });
  gsap.set(dock, { autoAlpha: 0, y: 16 });
  gsap.set(lines, { autoAlpha: 0, y: 18 });
  gsap.set(card, { autoAlpha: 0, scale: 0.92, rotation: -6 });
  gsap.set(hint, { autoAlpha: 0 });
  gsap.set(wallEl, { autoAlpha: 0, y: 36 });

  openTween = gsap.timeline({
    defaults: { ease: "expo.out" },
    onComplete: onDone,
  });

  openTween
    .fromTo(worksEl, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4 }, 0)
    /* clearProps: the dock's own CSS (it hides at the footer) must win again afterwards */
    .to(bar, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, 0.08)
    .to(lines, { autoAlpha: 1, y: 0, duration: 0.95, stagger: 0.09, clearProps: "all" }, 0.14)
    .to(
      card,
      { autoAlpha: 1, scale: 1, rotation: 0, duration: 1, clearProps: "transform,opacity,visibility" },
      0.22
    )
    .to(dock, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, 0.3)
    .to(hint, { autoAlpha: 1, duration: 0.6 }, 0.42)
    .to(wallEl, { autoAlpha: 1, y: 0, duration: 0.9, clearProps: "transform" }, 0.34)
    .add(() => updateStage(), 0.36);

  window.dispatchEvent(new CustomEvent("recreo:works-open"));
}

export function closeWorks() {
  if (!worksEl || !isOpen) return;
  isOpen = false;

  openTween?.kill();
  window.clearTimeout(settleTimer);
  stopPreview();
  lockup?.stop();
  unbindBrandFooter(scrollEl);

  gsap.killTweensOf(worksEl);

  gsap
    .timeline({
      defaults: { ease: "power4.in" },
      onComplete: () => {
        worksEl.setAttribute("hidden", "");
        worksEl.setAttribute("aria-hidden", "true");
        document.body.classList.remove("works-open");
        if (scrollEl) scrollEl.scrollTop = 0;
        if (ghostTile) {
          gsap.set(ghostTile, {
            autoAlpha: 0,
            visibility: "hidden",
            clearProps: "top,left,width,height,zIndex",
          });
        }
        window.dispatchEvent(new CustomEvent("recreo:works-close"));
      },
    })
    .to(worksEl, { autoAlpha: 0, duration: 0.32 }, 0);
}
