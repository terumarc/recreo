import "./screens.css";
import gsap from "gsap";

/**
 * Screens — the transitions Works and Team share.
 *
 *  home → screen    the black comes up from the bottom edge like a curtain
 *                   (curtainIn) and the screen's content arrives on it
 *  screen → home    the curtain carries on upwards and off (curtainOut); the
 *                   home chrome settles back as it is uncovered (homeReturn)
 *  screen → screen  no curtain: the black stays, one statement leaves and the
 *                   next takes its place (handoverIn on the incoming screen;
 *                   the outgoing one plays its own short exit)
 *
 * (Menu) stays above every screen (holdLayer / releaseLayer).
 */

const LAYER_CLASS = "screen-open";

/** One curtain for every screen, so they all move alike. */
export const CURTAIN = { duration: 0.8, ease: "expo.inOut" };

/** How long a statement takes to leave when another screen takes over (s). */
export const HANDOVER_OUT_S = 0.24;
/** When the incoming statement starts, measured from the click (s). */
export const HANDOVER_IN_AT = 0.27;

const held = new Set();
let homeTween = null;

/**
 * Home chrome, in the order the leaving curtain uncovers it (bottom → top).
 * Offsets are the ones the site intro uses (main.js), so home always arrives
 * the same way.
 */
const HOME_PARTS = [
  { sel: ".corners__services", from: { y: 16 }, at: 0.3 },
  { sel: ".corners__mark", from: { y: 14, scale: 0.92 }, at: 0.32 },
  { sel: ".corners__tagline", from: { y: 16 }, at: 0.36 },
  { sel: ".corners__statement", from: { y: 18, scale: 0.96 }, at: 0.44 },
  { sel: ".motto-verb-layer", from: {}, at: 0.5 },
  { sel: ".corners__brand, .contact", from: { y: -14 }, at: 0.6 },
];

/* Only what was tweened is cleared: the motto layer's own transforms are not ours */
function clearHome() {
  HOME_PARTS.forEach(({ sel, from }) => {
    const els = document.querySelectorAll(sel);
    if (!els.length) return;
    const moved = Object.keys(from).length > 0;
    gsap.set(els, {
      clearProps: moved ? "transform,opacity,visibility" : "opacity,visibility",
    });
  });
}

/** A screen is up (or still leaving): keep (Menu) above it. */
export function holdLayer(name) {
  cancelHomeReturn();
  held.add(name);
  document.body.classList.add(LAYER_CLASS);
}

/** That screen is gone. */
export function releaseLayer(name) {
  held.delete(name);
  if (!held.size) document.body.classList.remove(LAYER_CLASS);
}

/** A screen is opening while home was still settling back: stop that. */
export function cancelHomeReturn() {
  if (!homeTween) return;
  homeTween.kill();
  homeTween = null;
  clearHome();
}

/**
 * A screen is coming up from home: the home chrome lets go at once, before the
 * curtain reaches it (the screen's *-open class then keeps it hidden).
 */
export function homeLeave() {
  const els = HOME_PARTS.flatMap(({ sel }) => [...document.querySelectorAll(sel)]);
  gsap.fromTo(
    els,
    { autoAlpha: 1 },
    {
      autoAlpha: 0,
      duration: 0.24,
      ease: "power2.out",
      overwrite: "auto",
      clearProps: "opacity,visibility",
    }
  );
}

/**
 * Handover, incoming side: stand in front of the outgoing screen, see-through
 * until its statement has left, then take the ground. Returns the timeline to
 * add to the screen's entrance.
 */
export function handoverIn(el) {
  el.classList.add("is-front", "is-over");
  return gsap
    .timeline()
    .add(() => el.classList.remove("is-over"), HANDOVER_OUT_S + 0.04)
    .add(() => el.classList.remove("is-front"), HANDOVER_OUT_S + 0.4);
}

/** Handover is off (the screen opens from home, or is closing). */
export function handoverClear(el) {
  el.classList.remove("is-front", "is-over");
}

/**
 * Home chrome settles back as the curtain leaves. Call it right after removing
 * the screen's *-open class from <body> (that class is what hides the chrome).
 */
export function homeReturn() {
  cancelHomeReturn();
  const tl = gsap.timeline({
    onComplete: () => {
      /* Leftover opacity on the motto would isolate its blend group */
      clearHome();
      homeTween = null;
    },
  });
  HOME_PARTS.forEach(({ sel, from, at }) => {
    const els = document.querySelectorAll(sel);
    if (!els.length) return;
    const to = { autoAlpha: 1, duration: 0.85, ease: "expo.out" };
    if ("y" in from) to.y = 0;
    if ("scale" in from) to.scale = 1;
    tl.fromTo(els, { autoAlpha: 0, ...from }, to, at);
  });
  homeTween = tl;
  return tl;
}

/** The screen comes up over home from the bottom edge. */
export function curtainIn(el) {
  return gsap.fromTo(
    el,
    { clipPath: "inset(100% 0% 0% 0%)" },
    { clipPath: "inset(0% 0% 0% 0%)", ...CURTAIN, clearProps: "clipPath" }
  );
}

/** The screen carries on upwards and off, uncovering home from the bottom. */
export function curtainOut(el) {
  return gsap.fromTo(
    el,
    { clipPath: "inset(0% 0% 0% 0%)" },
    { clipPath: "inset(0% 0% 100% 0%)", ...CURTAIN }
  );
}
