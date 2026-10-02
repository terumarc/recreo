import gsap from "gsap";
import { openDetail, isDetailOpen } from "./detail.js";
import { bindCursorTargets } from "./cursor.js";
import {
  getProjects,
  orientationFromAspect,
} from "./data/works-api.js";
import { COVER_PLACEHOLDER, guardBrokenCovers } from "./data/cover.js";
import { initWorksLockup } from "./works-lockup.js";

/**
 * Works — one screen: OUR [ wheel ] WORKS.
 * Same language as the home: corner chrome in bold display type (name and Close
 * on top, filters and counter at the bottom) around a vertical 3D wheel of
 * every work (works-lockup.js). Scrolling, dragging or the arrow keys turn it;
 * clicking the work in front opens the existing detail/player through the
 * ghost tile.
 */

let worksEl = null;
let scrollEl = null;
let ghostTile = null;
let scopeEl = null;
/** The wheel — see works-lockup.js */
let lockup = null;
let isOpen = false;
let openTween = null;
let filterTween = null;
let activeFilter = "all";
let reducedMotion = false;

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
  ghostTile = worksEl.querySelector("[data-works-ghost]");
  scopeEl = worksEl.querySelector("[data-works-scope]");

  reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  bindCursorTargets(worksEl);
  lockup = initWorksLockup(worksEl, {
    formatName: displayName,
    onOpen: (project, sourceEl) => openProject(project, sourceEl),
  });
  buildFilters();
  showProjects(activeFilter);

  worksEl.querySelectorAll("[data-works-close]").forEach((el) => {
    el.addEventListener("click", () => closeWorks());
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen && !isDetailOpen()) closeWorks();
  });

  /* The wheel rests while a work is open on top; afterwards the ghost
     measurement tile goes back to being invisible */
  const bodyMo = new MutationObserver(() => {
    if (document.body.classList.contains("detail-open")) {
      lockup?.hold(true);
      return;
    }
    lockup?.hold(false);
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

  const wheel = lockup?.wheel;
  filterTween?.kill();

  if (!wheel || reducedMotion) {
    showProjects(activeFilter);
    return;
  }

  /* The wheel dips out, comes back loaded with the new set */
  filterTween = gsap
    .timeline()
    .to(wheel, { autoAlpha: 0, scale: 0.94, duration: 0.24, ease: "power3.in" })
    .add(() => showProjects(activeFilter))
    .to(wheel, {
      autoAlpha: 1,
      scale: 1,
      duration: 0.6,
      ease: "expo.out",
      clearProps: "transform,opacity,visibility",
    });
}

/* ---------- The works on the wheel ---------- */

function showProjects(channel) {
  const projects = getProjects({ channel });
  lockup?.setProjects(projects);
  updateCount(projects.length);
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

function updateCount(n) {
  const countEl = worksEl.querySelector("[data-works-count]");
  if (countEl) countEl.textContent = String(n);
  const filter = FILTERS.find((f) => f.id === activeFilter);
  if (scopeEl && filter) scopeEl.textContent = filter.scope;
}

/* ---------- Opening a work: the detail grows out of its card ---------- */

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

/** @param {HTMLElement} [sourceEl] the card the detail grows from */
function openProject(project, sourceEl) {
  const rect = sourceEl?.getBoundingClientRect();
  const sourceRect = {
    top: rect?.top ?? 0,
    left: rect?.left ?? 0,
    width: rect?.width || window.innerWidth,
    height: rect?.height || 0,
  };
  if (!sourceRect.height) {
    sourceRect.height = sourceRect.width / (project.aspect || 16 / 9);
  }

  const tile = hydrateGhost(project, sourceRect);
  if (!tile) return;
  openDetail(tile);
}

/* ---------- Open / close ---------- */

export function openWorks() {
  if (!worksEl || isOpen) return;
  isOpen = true;

  worksEl.removeAttribute("hidden");
  worksEl.setAttribute("aria-hidden", "false");
  document.body.classList.add("works-open");

  const bar = worksEl.querySelector(".works__bar");
  const dock = worksEl.querySelector(".works__dock");
  const foot = worksEl.querySelectorAll(".works__note");
  const words = lockup?.words ?? [];
  const wheel = lockup?.wheel ?? [];

  openTween?.kill();
  filterTween?.kill();
  gsap.killTweensOf([worksEl, bar, dock, foot, words, wheel]);
  gsap.set(wheel, { clearProps: "transform,opacity,visibility" });
  gsap.set(worksEl, { autoAlpha: 1 });

  /* Sizes are only known once the overlay is displayed */
  const roll = lockup?.prepare();

  scrollEl?.focus({ preventScroll: true });
  window.dispatchEvent(new CustomEvent("recreo:works-open"));

  if (reducedMotion || !roll) {
    gsap.set([bar, dock, foot, words], { clearProps: "all" });
    lockup?.start();
    return;
  }

  /* Same entrance grammar as the home intro: chrome drops in, the statement
     rises, and the wheel rolls up into place between the two words. */
  gsap.set(bar, { autoAlpha: 0, y: -14 });
  gsap.set(dock, { autoAlpha: 0, y: 16 });
  gsap.set(foot, { autoAlpha: 0 });
  gsap.set(words, { autoAlpha: 0, y: 18 });
  gsap.set(wheel, { autoAlpha: 0 });

  openTween = gsap.timeline({ defaults: { ease: "expo.out" } });

  openTween
    .fromTo(worksEl, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4 }, 0)
    .to(bar, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, 0.08)
    .to(words, { autoAlpha: 1, y: 0, duration: 0.95, stagger: 0.09, clearProps: "all" }, 0.14)
    .to(wheel, { autoAlpha: 1, duration: 0.7, clearProps: "opacity,visibility" }, 0.16)
    .add(roll, 0.16)
    /* The wheel answers as soon as it is on screen — input takes over from the roll */
    .add(() => lockup?.start(), 0.3)
    .to(dock, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, 0.3)
    .to(foot, { autoAlpha: 1, duration: 0.6, clearProps: "opacity,visibility" }, 0.5);
}

export function closeWorks() {
  if (!worksEl || !isOpen) return;
  isOpen = false;

  openTween?.kill();
  filterTween?.kill();
  lockup?.stop();

  gsap.killTweensOf(worksEl);

  gsap
    .timeline({
      defaults: { ease: "power4.in" },
      onComplete: () => {
        worksEl.setAttribute("hidden", "");
        worksEl.setAttribute("aria-hidden", "true");
        document.body.classList.remove("works-open");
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
