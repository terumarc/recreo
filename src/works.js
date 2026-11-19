import gsap from "gsap";
import { openDetail, isDetailOpen } from "./detail.js";
import { bindCursorTargets } from "./cursor.js";
import {
  getProjects,
  orientationFromAspect,
} from "./data/works-api.js";
import { COVER_PLACEHOLDER, guardBrokenCovers } from "./data/cover.js";
import { initWorksLockup } from "./works-lockup.js";
import {
  HANDOVER_IN_AT,
  HANDOVER_OUT_S,
  handoverClear,
  handoverIn,
  homeLeave,
  curtainIn,
  curtainOut,
  holdLayer,
  homeReturn,
  releaseLayer,
} from "./screens.js";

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
let closeTween = null;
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
    /* (Menu) takes Escape first when it is open */
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (isOpen && !isDetailOpen()) closeWorks();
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

  /* Only channels that have works. With one channel left, "All" is that
     channel: no filters at all. */
  const shown = FILTERS.filter(
    (f) => f.id === "all" || getProjects({ channel: f.id }).length > 0
  );
  host.hidden = shown.length <= 2;
  if (host.hidden) return;

  shown.forEach((f) => {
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
  if (!project.video && project.vimeo) ghostTile.dataset.vimeo = project.vimeo;
  else delete ghostTile.dataset.vimeo;
  if (!project.video && project.youtube) ghostTile.dataset.youtube = project.youtube;
  else delete ghostTile.dataset.youtube;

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
  /* The stand-in tile flies with what the card is showing (see tile-transition3d.js) */
  tile.flyerSource = sourceEl ?? null;
  openDetail(tile, {
    /* Prev / Next in the detail walk the wheel's own list, and the wheel follows */
    list: lockup?.projects,
    onChange: (work) => followDetail(work.id),
  });
}

/**
 * The detail moved on to another work: turn the wheel to it behind the detail
 * and re-seat the stand-in tile on its card, so closing flies back there.
 */
function followDetail(id) {
  const frame = lockup?.showProject(id);
  const project = lockup?.projects.find((p) => String(p.id) === String(id));
  if (!frame || !project || !ghostTile) return;
  const rect = frame.getBoundingClientRect();
  hydrateGhost(project, {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  });
  ghostTile.flyerSource = frame;
}

/** Open a work's detail from the wheel by id (direct links, browser history). */
export function openWorkOnWheel(id) {
  if (!isOpen || isDetailOpen()) return false;
  const frame = lockup?.showProject(id);
  const project = lockup?.projects.find((p) => String(p.id) === String(id));
  if (!frame || !project) return false;
  openProject(project, frame);
  return true;
}

/* ---------- Open / close (the shared moves are in screens.js) ---------- */

/** What the transitions move: corner chrome, the two words, the wheel, the notes. */
function parts() {
  return {
    name: worksEl.querySelector(".works__name"),
    close: worksEl.querySelector(".works__close"),
    dock: worksEl.querySelector(".works__dock"),
    notes: [...worksEl.querySelectorAll(".works__note")],
    words: lockup?.words ?? [],
    wheel: lockup?.wheel ?? null,
  };
}

function resetParts() {
  const { name, close, dock, notes, words, wheel } = parts();
  const all = [name, close, dock, ...notes, ...words, wheel, scrollEl].filter(Boolean);
  gsap.killTweensOf([worksEl, ...all]);
  gsap.set(all, { clearProps: "transform,opacity,visibility" });
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.swap] another screen is handing over (no curtain: the black stays)
 */
export function openWorks({ swap = false } = {}) {
  if (!worksEl || isOpen) return;
  isOpen = true;

  holdLayer("works");
  handoverClear(worksEl);
  openTween?.kill();
  closeTween?.kill();
  filterTween?.kill();
  resetParts();

  worksEl.removeAttribute("hidden");
  worksEl.setAttribute("aria-hidden", "false");
  document.body.classList.add("works-open");
  gsap.set(worksEl, { autoAlpha: 1, clearProps: "clipPath" });

  /* Sizes are only known once the overlay is displayed */
  const roll = lockup?.prepare();

  scrollEl?.focus({ preventScroll: true });
  window.dispatchEvent(new CustomEvent("recreo:works-open"));

  if (reducedMotion || !roll) {
    handoverClear(worksEl);
    lockup?.start();
    return;
  }

  const { name, close, dock, notes, words, wheel } = parts();
  /* Handover: Close is already there (the other screen's, same place) */
  const top = swap ? [name] : [name, close];
  const at = swap ? HANDOVER_IN_AT : 0.3;

  gsap.set(top, { autoAlpha: 0, y: -14 });
  gsap.set(dock, { autoAlpha: 0, y: 16 });
  gsap.set(notes, { autoAlpha: 0 });
  gsap.set(words, { autoAlpha: 0, y: 18 });
  gsap.set(wheel, { autoAlpha: 0 });

  openTween = gsap.timeline({ defaults: { ease: "expo.out" } });

  if (swap) {
    openTween.add(handoverIn(worksEl), 0);
  } else {
    homeLeave();
    openTween.add(curtainIn(worksEl), 0);
  }

  /* Same grammar as the home intro: the statement rises, the wheel rolls up
     into place between the two words, the chrome drops in last. */
  openTween
    .to(words, { autoAlpha: 1, y: 0, duration: 0.95, stagger: 0.09, clearProps: "all" }, at)
    .to(wheel, { autoAlpha: 1, duration: 0.7, clearProps: "opacity,visibility" }, at)
    .add(roll, at)
    /* The wheel answers as soon as it is on screen — input takes over from the roll */
    .add(() => lockup?.start(), at + 0.15)
    .to(dock, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, at + 0.12)
    .to(top, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, at + 0.2)
    .to(notes, { autoAlpha: 1, duration: 0.6, clearProps: "opacity,visibility" }, at + 0.4);
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.swap] another screen takes over: only the content leaves, the black stays
 */
export function closeWorks({ swap = false } = {}) {
  if (!worksEl || !isOpen) return;
  isOpen = false;

  openTween?.kill();
  closeTween?.kill();
  filterTween?.kill();
  lockup?.stop();
  handoverClear(worksEl);

  const finish = () => {
    closeTween = null;
    worksEl.setAttribute("hidden", "");
    worksEl.setAttribute("aria-hidden", "true");
    document.body.classList.remove("works-open");
    resetParts();
    gsap.set(worksEl, { clearProps: "opacity,visibility,clipPath" });
    if (ghostTile) {
      gsap.set(ghostTile, {
        autoAlpha: 0,
        visibility: "hidden",
        clearProps: "top,left,width,height,zIndex",
      });
    }
    releaseLayer("works");
    window.dispatchEvent(new CustomEvent("recreo:works-close"));
  };

  const { name, close, dock, notes, words, wheel } = parts();
  gsap.killTweensOf([worksEl, name, close, dock, ...notes, ...words, wheel, scrollEl]);

  if (reducedMotion) {
    finish();
    return;
  }

  if (swap) {
    /* The statement leaves upwards; Close stays put for the next screen */
    closeTween = gsap
      .timeline({
        defaults: { duration: HANDOVER_OUT_S, ease: "power3.in" },
        onComplete: finish,
      })
      .to(name, { autoAlpha: 0, y: -14 }, 0)
      .to(dock, { autoAlpha: 0, y: 16 }, 0)
      .to(notes, { autoAlpha: 0 }, 0)
      .to(words, { autoAlpha: 0, y: -18, stagger: 0.03 }, 0)
      .to(wheel, { autoAlpha: 0, scale: 0.94 }, 0)
      /* Stay put (black) a moment longer: the next screen is already in front */
      .to({}, { duration: 0.15 });
    return;
  }

  /* Back home: chrome lets go, the curtain carries on upwards with the
     statement riding on it, and home settles back as it is uncovered. */
  document.body.classList.remove("works-open");
  closeTween = gsap
    .timeline({ onComplete: finish })
    .to([name, close, dock, ...notes], { autoAlpha: 0, duration: 0.22, ease: "power2.in" }, 0)
    .add(curtainOut(worksEl), 0)
    .to(scrollEl, { y: () => -0.12 * window.innerHeight, duration: 0.8, ease: "expo.inOut" }, 0);
  homeReturn();
}
