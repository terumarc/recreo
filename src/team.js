import "./team.css";
import gsap from "gsap";
import { maskReveal } from "./mask-reveal.js";
import { bindCursorTargets } from "./cursor.js";
import { createLockupCarousel } from "./lockup.js";
import { goTo } from "./go.js";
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

/** Seconds each card stays up before the carousel moves on by itself. */
const AUTOPLAY_S = 4.5;

let teamEl = null;
let carouselEl = null;
let carousel = null;
let isOpen = false;
let openTween = null;
let closeTween = null;
/** "team" | "services" */
let tab = "team";
let scrollEl = null;
let scrollRaf = 0;

const pad = (n) => String(n).padStart(2, "0");

/**
 * Team — THE [ carousel ] TEAM.
 * Cards live in index.html (#team .lockup-card); add or remove <li>s there and
 * the count, counter and autoplay follow. The carousel itself is the shared
 * lockup component (lockup.js / lockup.css).
 *
 * Each card is a stamp that turns over on click (or Enter / Space) to show its
 * back: name, role, an optional line and a link to Contact. Dragging, the
 * arrow keys and Prev / Next change person.
 */
/* The stamps' photos are not part of the home: they load the first time
   Studio opens, or in a quiet moment once the home has settled, whichever
   comes first. The markup carries them as data-src / data-stamp-mask. */
let photosLoaded = false;
function loadTeamPhotos() {
  if (photosLoaded || !teamEl) return;
  photosLoaded = true;
  teamEl.querySelectorAll("img[data-src]").forEach((img) => {
    img.src = img.dataset.src;
    img.removeAttribute("data-src");
  });
  teamEl.querySelectorAll("[data-stamp-mask]").forEach((el) => {
    el.style.setProperty("--stamp-mask", `url("${el.dataset.stampMask.replace(/"/g, "%22")}")`);
    el.removeAttribute("data-stamp-mask");
  });
}

export function initTeam() {
  teamEl = document.querySelector("#team");
  if (!teamEl) return;

  const idle = window.requestIdleCallback ?? ((fn) => window.setTimeout(fn, 1));
  window.setTimeout(() => idle(loadTeamPhotos, { timeout: 3000 }), 6000);

  carouselEl = teamEl.querySelector("[data-team-carousel]");
  const counterEl = teamEl.querySelector("[data-team-counter]");
  if (!carouselEl) return;

  carousel = createLockupCarousel(carouselEl, {
    autoplaySeconds: AUTOPLAY_S,
    clickAdvances: false,
    onChange: (index) => {
      /* A new person always arrives face up (and the carousel moves again) */
      if (unflip() && isOpen) carousel?.start();
      if (!counterEl) return;
      const total = carouselEl.querySelectorAll("[data-lockup-slide]").length;
      counterEl.textContent = `${pad(index + 1)} / ${pad(total)}`;
    },
  });
  if (!carousel.slides.length) return;

  const countEl = teamEl.querySelector("[data-team-count]");
  if (countEl) countEl.textContent = String(carousel.slides.length);

  bindCursorTargets(teamEl);

  /* A click turns the stamp over (a drag never gets here: the carousel swallows its click) */
  carouselEl.addEventListener("click", (e) => {
    if (e.target instanceof Element && e.target.closest("[data-team-contact]")) {
      goTo("contact");
      return;
    }
    toggleFlip();
  });
  carouselEl.addEventListener("keydown", (e) => {
    if (e.target !== carouselEl) return;
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    toggleFlip();
  });

  const servicesCount = teamEl.querySelector("[data-services-count]");
  if (servicesCount) {
    servicesCount.textContent = String(teamEl.querySelectorAll(".asa-pillar").length);
  }

  /* Team · Services: two places on one page. The links scroll there; the
     scroll position says which one is current (and the address follows). */
  scrollEl = teamEl.querySelector("[data-studio-scroll]");
  teamEl.querySelectorAll("[data-studio-tab]").forEach((btn) => {
    btn.addEventListener("click", () => setStudioTab(btn.dataset.studioTab));
  });
  scrollEl?.addEventListener("scroll", onStudioScroll, { passive: true });

  /* Services: each paragraph and pillar rises into place as it scrolls in */
  const reveal = [...teamEl.querySelectorAll(".asa-text, .asa-pillar")];
  if (scrollEl && reveal.length && "IntersectionObserver" in window) {
    reveal.forEach((el) => el.setAttribute("data-reveal", ""));
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-in");
          maskReveal(entry.target);
          io.unobserve(entry.target);
        });
      },
      { root: scrollEl, rootMargin: "0px 0px -8% 0px" }
    );
    reveal.forEach((el) => io.observe(el));
  }

  teamEl.querySelectorAll("[data-team-close]").forEach((el) => {
    el.addEventListener("click", () => closeTeam());
  });
  teamEl.querySelector("[data-team-prev]")?.addEventListener("click", () => {
    carousel.step(-1);
  });
  teamEl.querySelector("[data-team-next]")?.addEventListener("click", () => {
    carousel.step(1);
  });

  window.addEventListener("keydown", (e) => {
    /* (Menu) takes its keys first when it is open */
    if (!isOpen || e.defaultPrevented) return;
    if (e.key === "Escape") closeTeam();
    else if (tab !== "team" || e.target?.closest?.("input, textarea")) return;
    else if (e.key === "ArrowRight") carousel.step(1);
    else if (e.key === "ArrowLeft") carousel.step(-1);
  });
}

/* ---------- Stamps that turn over ---------- */

function setFlipped(card, flipped) {
  card.classList.toggle("is-flipped", flipped);
  const back = card.querySelector(".stamp__face--back");
  back?.setAttribute("aria-hidden", flipped ? "false" : "true");
  card.querySelectorAll(".stamp__link").forEach((link) => {
    link.tabIndex = flipped ? 0 : -1;
  });
}

/** Turn every stamp face up. Returns whether any was turned over. */
function unflip() {
  const flipped = teamEl?.querySelectorAll(".lockup-card.is-flipped") ?? [];
  flipped.forEach((card) => setFlipped(card, false));
  return flipped.length > 0;
}

function toggleFlip() {
  const card = carousel?.slides[carousel.index];
  if (!card || !card.querySelector(".stamp")) return;
  const flipped = !card.classList.contains("is-flipped");
  setFlipped(card, flipped);
  /* A stamp being read stays put */
  if (flipped) carousel.stop();
  else if (isOpen) carousel.start();
}

export function isTeamOpen() {
  return isOpen;
}

/** Where Studio is: "team" (the faces) | "services" (what we do, underneath). */
export function studioTab() {
  return tab;
}

function servicesTop() {
  const services = teamEl?.querySelector("[data-studio-services]");
  return services ? services.offsetTop : 0;
}

/** Where a jump to Services lands: its title just clear of the corner chrome. */
function servicesLanding() {
  const services = teamEl?.querySelector("[data-studio-services]");
  const title = services?.querySelector(".asa-chapter");
  const bar = teamEl?.querySelector(".team__bar");
  if (!services || !title) return 0;
  const clearance = (bar ? bar.getBoundingClientRect().bottom : 96) + 40;
  return Math.max(0, services.offsetTop + title.offsetTop - clearance);
}

/** Mark the current place; tell the router (scrolling replaces the address, a click adds one). */
function markTab(want, { fromScroll = false } = {}) {
  const changed = want !== tab;
  tab = want;
  teamEl.dataset.tab = want;
  teamEl.querySelectorAll(".studio-tabs [data-studio-tab]").forEach((btn) => {
    if (btn.dataset.studioTab === want) btn.setAttribute("aria-current", "true");
    else btn.removeAttribute("aria-current");
  });
  /* The faces only move while they are on screen */
  if (changed && isOpen) {
    if (want === "services") {
      carousel?.stop();
      unflip();
    } else {
      carousel?.start();
    }
  }
  if (changed) {
    window.dispatchEvent(new CustomEvent("recreo:studio-tab", { detail: { fromScroll } }));
  }
}

function onStudioScroll() {
  if (scrollRaf) return;
  scrollRaf = window.requestAnimationFrame(() => {
    scrollRaf = 0;
    if (!scrollEl || !isOpen) return;
    const y = scrollEl.scrollTop;
    teamEl.classList.toggle("is-scrolled", y > 24);
    /* Services is current once its title is past the top third */
    markTab(y >= servicesTop() - window.innerHeight * 0.34 ? "services" : "team", { fromScroll: true });
  });
}

/**
 * Go to one of Studio's two places. Team is the first screen; Services is
 * underneath, on the same page.
 * @param {"team" | "services"} next
 * @param {{ immediate?: boolean }} [opts]
 */
export function setStudioTab(next, { immediate = false } = {}) {
  if (!teamEl) return;
  const want = next === "services" ? "services" : "team";
  const top = want === "services" ? servicesLanding() : 0;
  const smooth = isOpen && !immediate && !carousel?.reducedMotion;
  if (scrollEl) {
    gsap.killTweensOf(scrollEl);
    if (smooth) {
      gsap.to(scrollEl, { scrollTop: top, duration: 1.1, ease: "expo.inOut" });
    } else {
      scrollEl.scrollTop = top;
    }
  }
  teamEl.classList.toggle("is-scrolled", top > 24);
  markTab(want);
}

/* ---------- Open / close (the shared moves are in screens.js) ---------- */

/** What the transitions move: corner chrome, the two words, the card. */
function parts() {
  return {
    name: teamEl.querySelector(".team__head"),
    close: teamEl.querySelector(".team__close"),
    dock: teamEl.querySelector(".team__dock"),
    /* The whole scroll rides the curtain out */
    stage: [...teamEl.querySelectorAll("[data-studio-scroll]")],
    words: [...teamEl.querySelectorAll(".lockup__word")],
  };
}

function resetParts() {
  const { name, close, dock, stage, words } = parts();
  const all = [name, close, dock, ...stage, ...words, carouselEl].filter(Boolean);
  gsap.killTweensOf([teamEl, ...all]);
  gsap.set(all, { clearProps: "transform,opacity,visibility" });
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.swap] another screen is handing over (no curtain: the black stays)
 * @param {"team" | "services"} [opts.tab] which Studio tab to open on
 */
export function openTeam({ swap = false, tab: wantTab = "team" } = {}) {
  if (!teamEl || !carousel || isOpen) return;
  isOpen = true;
  loadTeamPhotos();

  holdLayer("team");
  handoverClear(teamEl);
  openTween?.kill();
  closeTween?.kill();
  resetParts();

  teamEl.removeAttribute("hidden");
  teamEl.setAttribute("aria-hidden", "false");
  document.body.classList.add("team-open");
  gsap.set(teamEl, { autoAlpha: 1, clearProps: "clipPath" });

  carousel.show(0, { immediate: true });
  /* Laid out now, so the scroll can land on Services straight away */
  setStudioTab(wantTab, { immediate: true });
  window.dispatchEvent(new CustomEvent("recreo:team-open"));

  const onDone = () => {
    if (tab === "services") {
      scrollEl?.focus({ preventScroll: true, focusVisible: false });
      return;
    }
    /* Focus moves in for the keyboard, without drawing its frame for a click */
    carouselEl.focus({ preventScroll: true, focusVisible: false });
    carousel.start();
  };

  if (carousel.reducedMotion) {
    handoverClear(teamEl);
    onDone();
    return;
  }

  const { name, close, dock, words } = parts();
  /* Handover: Close is already there (the other screen's, same place) */
  const top = swap ? [name] : [name, close];
  const at = swap ? HANDOVER_IN_AT : 0.3;

  gsap.set(top, { autoAlpha: 0, y: -14 });
  gsap.set(dock, { autoAlpha: 0, y: 16 });
  gsap.set(words, { autoAlpha: 0, y: 18 });
  gsap.set(carouselEl, { autoAlpha: 0, scale: 0.92, rotation: -6 });

  openTween = gsap.timeline({
    defaults: { ease: "expo.out" },
    onComplete: onDone,
  });

  if (swap) {
    openTween.add(handoverIn(teamEl), 0);
  } else {
    homeLeave();
    openTween.add(curtainIn(teamEl), 0);
  }

  /* Same entrance grammar as Works: the statement rises, the card is set down,
     the chrome drops in last. */
  openTween
    .to(words, { autoAlpha: 1, y: 0, duration: 0.95, stagger: 0.09, clearProps: "all" }, at)
    .to(
      carouselEl,
      { autoAlpha: 1, scale: 1, rotation: 0, duration: 1, clearProps: "transform,opacity,visibility" },
      at + 0.08
    )
    .to(dock, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, at + 0.12)
    .to(top, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, at + 0.2);

  if (tab === "services") {
    const rows = teamEl.querySelectorAll(
      ".asa-chapter, .studio-services__cta"
    );
    openTween.fromTo(
      rows,
      { autoAlpha: 0, y: 28 },
      { autoAlpha: 1, y: 0, duration: 0.95, stagger: 0.06, clearProps: "all" },
      at
    );
  }
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.swap] another screen takes over: only the content leaves, the black stays
 */
export function closeTeam({ swap = false } = {}) {
  if (!teamEl || !isOpen) return;
  isOpen = false;

  openTween?.kill();
  closeTween?.kill();
  carousel?.stop();
  handoverClear(teamEl);

  const finish = () => {
    closeTween = null;
    unflip();
    teamEl.classList.remove("is-scrolled");
    teamEl.setAttribute("hidden", "");
    teamEl.setAttribute("aria-hidden", "true");
    document.body.classList.remove("team-open");
    resetParts();
    gsap.set(teamEl, { clearProps: "opacity,visibility,clipPath" });
    releaseLayer("team");
    window.dispatchEvent(new CustomEvent("recreo:team-close"));
  };

  const { name, close, dock, stage, words } = parts();
  gsap.killTweensOf([teamEl, name, close, dock, ...stage, ...words, carouselEl]);

  if (carousel?.reducedMotion) {
    finish();
    return;
  }

  if (swap) {
    /* The statement leaves upwards; Close stays put for the next screen */
    closeTween = gsap
      .timeline({
        defaults: { duration: HANDOVER_OUT_S, ease: "expo.in" },
        onComplete: finish,
      })
      .to(name, { autoAlpha: 0, y: -14 }, 0)
      .to(dock, { autoAlpha: 0, y: 16 }, 0)
      .to(words, { autoAlpha: 0, y: -18, stagger: 0.03 }, 0)
      .to(carouselEl, { autoAlpha: 0, scale: 0.92, rotation: 5 }, 0)
      /* Stay put (black) a moment longer: the next screen is already in front */
      .to({}, { duration: 0.15 });
    return;
  }

  /* Back home: chrome lets go, the curtain carries on upwards with the
     statement riding on it, and home settles back as it is uncovered. */
  document.body.classList.remove("team-open");
  closeTween = gsap
    .timeline({ onComplete: finish })
    .to([name, close, dock], { autoAlpha: 0, duration: 0.22, ease: "expo.in" }, 0)
    .add(curtainOut(teamEl), 0)
    .to(stage, { y: () => -0.12 * window.innerHeight, duration: 0.8, ease: "expo.inOut" }, 0);
  homeReturn();
}
