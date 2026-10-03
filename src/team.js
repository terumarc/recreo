import "./team.css";
import gsap from "gsap";
import { bindCursorTargets } from "./cursor.js";
import { createLockupCarousel } from "./lockup.js";
import { openContact } from "./contact.js";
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
export function initTeam() {
  teamEl = document.querySelector("#team");
  if (!teamEl) return;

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
      counterEl.textContent = `(${pad(index + 1)} / ${pad(total)})`;
    },
  });
  if (!carousel.slides.length) return;

  const countEl = teamEl.querySelector("[data-team-count]");
  if (countEl) countEl.textContent = String(carousel.slides.length);

  bindCursorTargets(teamEl);

  /* A click turns the stamp over (a drag never gets here: the carousel swallows its click) */
  carouselEl.addEventListener("click", (e) => {
    if (e.target instanceof Element && e.target.closest("[data-team-contact]")) {
      closeTeam();
      openContact();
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

/* ---------- Open / close (the shared moves are in screens.js) ---------- */

/** What the transitions move: corner chrome, the two words, the card. */
function parts() {
  return {
    name: teamEl.querySelector(".team__name"),
    close: teamEl.querySelector(".team__close"),
    dock: teamEl.querySelector(".team__dock"),
    stage: teamEl.querySelector(".team__stage"),
    words: [...teamEl.querySelectorAll(".lockup__word")],
  };
}

function resetParts() {
  const { name, close, dock, stage, words } = parts();
  const all = [name, close, dock, stage, ...words, carouselEl].filter(Boolean);
  gsap.killTweensOf([teamEl, ...all]);
  gsap.set(all, { clearProps: "transform,opacity,visibility" });
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.swap] another screen is handing over (no curtain: the black stays)
 */
export function openTeam({ swap = false } = {}) {
  if (!teamEl || !carousel || isOpen) return;
  isOpen = true;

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
  window.dispatchEvent(new CustomEvent("recreo:team-open"));

  const onDone = () => {
    carouselEl.focus({ preventScroll: true });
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
    teamEl.setAttribute("hidden", "");
    teamEl.setAttribute("aria-hidden", "true");
    document.body.classList.remove("team-open");
    resetParts();
    gsap.set(teamEl, { clearProps: "opacity,visibility,clipPath" });
    releaseLayer("team");
    window.dispatchEvent(new CustomEvent("recreo:team-close"));
  };

  const { name, close, dock, stage, words } = parts();
  gsap.killTweensOf([teamEl, name, close, dock, stage, ...words, carouselEl]);

  if (carousel?.reducedMotion) {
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
    .to([name, close, dock], { autoAlpha: 0, duration: 0.22, ease: "power2.in" }, 0)
    .add(curtainOut(teamEl), 0)
    .to(stage, { y: () => -0.12 * window.innerHeight, duration: 0.8, ease: "expo.inOut" }, 0);
  homeReturn();
}
