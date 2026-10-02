import gsap from "gsap";
import { WORDMARK_COLORS } from "./brand-colors.js";

/** Match favicon hold — ~1s per color */
const HOLD_S = 1;

/**
 * Top-left Recreo® wordmark — cycles red / blue / black / lime / white.
 * Hard cuts like favicon + loader.
 */
export function initBrandWordmark() {
  const el = document.querySelector(".corners__brand");
  if (!el) return () => {};

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  gsap.set(el, { color: WORDMARK_COLORS[0] });

  if (reduce) return () => {};

  const cycleDuration = WORDMARK_COLORS.length * HOLD_S;
  const tl = gsap.timeline({ repeat: -1 });

  for (let i = 0; i < WORDMARK_COLORS.length; i += 1) {
    tl.set(el, { color: WORDMARK_COLORS[i] }, i * HOLD_S);
  }
  tl.to({}, { duration: cycleDuration }, 0);

  const accentColor = () => {
    const raw = getComputedStyle(document.documentElement)
      .getPropertyValue("--accent")
      .trim();
    return raw || "#002fa7";
  };

  const colorAtTime = () => {
    const i = Math.floor(tl.time() / HOLD_S) % WORDMARK_COLORS.length;
    return WORDMARK_COLORS[i];
  };

  const pauseForInteraction = () => {
    tl.pause();
    gsap.to(el, {
      color: accentColor(),
      duration: 0.35,
      ease: "power2.out",
      overwrite: "auto",
    });
  };

  const resumeCycle = () => {
    gsap.killTweensOf(el, "color");
    gsap.set(el, { color: colorAtTime() });
    tl.resume();
  };

  el.addEventListener("pointerenter", pauseForInteraction);
  el.addEventListener("pointerleave", resumeCycle);
  el.addEventListener("focus", pauseForInteraction);
  el.addEventListener("blur", resumeCycle);

  return () => {
    tl.kill();
    el.removeEventListener("pointerenter", pauseForInteraction);
    el.removeEventListener("pointerleave", resumeCycle);
    el.removeEventListener("focus", pauseForInteraction);
    el.removeEventListener("blur", resumeCycle);
  };
}
