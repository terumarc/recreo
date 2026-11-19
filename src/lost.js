import "./lost.css";
import gsap from "gsap";
import { bindCursorTargets } from "./cursor.js";

/**
 * 404 — shown over the home when the address matches nothing (router.js).
 * "Close" or "Back to the playground" lets the home through and puts "/" in
 * the address bar.
 */
let lostEl = null;

export function showLost() {
  lostEl = document.querySelector("#lost");
  if (!lostEl) return;
  document.title = "Wrong turn — RECREO®";
  lostEl.hidden = false;
  lostEl.setAttribute("aria-hidden", "false");
  document.body.classList.add("lost-open");
  bindCursorTargets(lostEl);

  lostEl.querySelectorAll("[data-lost-home]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      hideLost();
    });
  });

  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    gsap.fromTo(
      lostEl.querySelectorAll(".lockup__word, .lost__slide, .lost__note, .lost__back"),
      { autoAlpha: 0, y: 18 },
      { autoAlpha: 1, y: 0, duration: 0.95, stagger: 0.08, ease: "expo.out", clearProps: "all" }
    );
  }
  lostEl.querySelector(".lost__back")?.focus({ preventScroll: true });
}

function hideLost() {
  if (!lostEl) return;
  window.history.replaceState({ screen: "home" }, "", "/");
  document.title = "RECREO® — Video you can feel";
  const done = () => {
    lostEl.hidden = true;
    lostEl.setAttribute("aria-hidden", "true");
    document.body.classList.remove("lost-open");
  };
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
  gsap.to(lostEl, { autoAlpha: 0, duration: 0.5, ease: "power2.out", onComplete: () => {
    done();
    gsap.set(lostEl, { clearProps: "opacity,visibility" });
  } });
}
