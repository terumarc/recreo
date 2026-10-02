import "./team.css";
import gsap from "gsap";
import { bindCursorTargets } from "./cursor.js";
import { createLockupCarousel } from "./lockup.js";

/** Seconds each card stays up before the carousel moves on by itself. */
const AUTOPLAY_S = 4.5;

let teamEl = null;
let carouselEl = null;
let carousel = null;
let isOpen = false;
let openTween = null;

const pad = (n) => String(n).padStart(2, "0");

/**
 * Team — THE [ carousel ] TEAM.
 * Cards live in index.html (#team .lockup-card); add or remove <li>s there and
 * the count, counter and autoplay follow. The carousel itself is the shared
 * lockup component (lockup.js / lockup.css), also used by Works.
 */
export function initTeam() {
  teamEl = document.querySelector("#team");
  if (!teamEl) return;

  carouselEl = teamEl.querySelector("[data-team-carousel]");
  const counterEl = teamEl.querySelector("[data-team-counter]");
  if (!carouselEl) return;

  carousel = createLockupCarousel(carouselEl, {
    autoplaySeconds: AUTOPLAY_S,
    clickAdvances: true,
    onChange: (index) => {
      if (!counterEl) return;
      const total = carouselEl.querySelectorAll("[data-lockup-slide]").length;
      counterEl.textContent = `(${pad(index + 1)} / ${pad(total)})`;
    },
  });
  if (!carousel.slides.length) return;

  const countEl = teamEl.querySelector("[data-team-count]");
  if (countEl) countEl.textContent = String(carousel.slides.length);

  bindCursorTargets(teamEl);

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
    if (!isOpen) return;
    if (e.key === "Escape") closeTeam();
    else if (e.key === "ArrowRight") carousel.step(1);
    else if (e.key === "ArrowLeft") carousel.step(-1);
  });
}

export function isTeamOpen() {
  return isOpen;
}

export function openTeam() {
  if (!teamEl || !carousel || isOpen) return;
  isOpen = true;

  teamEl.removeAttribute("hidden");
  teamEl.setAttribute("aria-hidden", "false");
  document.body.classList.add("team-open");

  const bar = teamEl.querySelector(".team__bar");
  const dock = teamEl.querySelector(".team__dock");
  const words = teamEl.querySelectorAll(".lockup__word");

  carousel.show(0, { immediate: true });

  openTween?.kill();
  gsap.killTweensOf([teamEl, bar, dock, words, carouselEl]);
  gsap.set(teamEl, { autoAlpha: 1 });

  const onDone = () => {
    carouselEl.focus({ preventScroll: true });
    carousel.start();
  };

  if (carousel.reducedMotion) {
    gsap.set([bar, dock, words, carouselEl], { clearProps: "all" });
    onDone();
    window.dispatchEvent(new CustomEvent("recreo:team-open"));
    return;
  }

  /* Same entrance grammar as Works: chrome drops in, statement rises, card is set down. */
  gsap.set(bar, { autoAlpha: 0, y: -14 });
  gsap.set(dock, { autoAlpha: 0, y: 16 });
  gsap.set(words, { autoAlpha: 0, y: 18 });
  gsap.set(carouselEl, { autoAlpha: 0, scale: 0.92, rotation: -6 });

  openTween = gsap.timeline({
    defaults: { ease: "expo.out" },
    onComplete: onDone,
  });

  openTween
    .fromTo(teamEl, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4 }, 0)
    .to(bar, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, 0.08)
    .to(words, { autoAlpha: 1, y: 0, duration: 0.95, stagger: 0.09, clearProps: "all" }, 0.14)
    .to(
      carouselEl,
      { autoAlpha: 1, scale: 1, rotation: 0, duration: 1, clearProps: "transform,opacity,visibility" },
      0.22
    )
    .to(dock, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, 0.3);

  window.dispatchEvent(new CustomEvent("recreo:team-open"));
}

export function closeTeam() {
  if (!teamEl || !isOpen) return;
  isOpen = false;

  openTween?.kill();
  carousel?.stop();
  gsap.killTweensOf(teamEl);

  gsap
    .timeline({
      defaults: { ease: "power4.in" },
      onComplete: () => {
        teamEl.setAttribute("hidden", "");
        teamEl.setAttribute("aria-hidden", "true");
        document.body.classList.remove("team-open");
        window.dispatchEvent(new CustomEvent("recreo:team-close"));
      },
    })
    .to(teamEl, { autoAlpha: 0, duration: 0.32 }, 0);
}
