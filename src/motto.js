import gsap from "gsap";
import { siteList } from "./site-texts-apply.js";

/** Picaresco / cheeky verbs — contrast with “(but seriously)”. Title Case. */
const DEFAULT_WORDS = [
  "Play",
  "Misbehave",
  "Mess Around",
  "Fool Around",
  "Cause Trouble",
  "Break Rules",
  "Get Wild",
  "Goof Off",
  "Raise Hell",
  "Monkey Around",
  "Act Up",
  "Run Wild",
  "Make Mischief",
  "Go Too Far",
  "Cause A Scene",
  "Stir The Pot",
  "Go Rogue",
  "Cut Loose",
];

/* The verbs can be changed in the panel (/admin → Textos); read once the
   texts have arrived, i.e. when the motto starts. */
let WORDS = DEFAULT_WORDS;

const HOLD = 1.55;
const EXIT = 0.22;
const ADAPT = 0.34;
const ENTER = 0.26;
/* Extra pad for compound phrases */
const WIDTH_PAD = 14;

/**
 * Center statement — three stacked lines:
 *   We like to
 *   [WORD]
 *   (but seriously)
 *
 * Layout (adaptive width) stays in `.corners__motto`.
 * Painted verbs live in a body-level layer — solid white.
 */
export function initMotto() {
  const fromPanel = siteList("home.motto.words");
  WORDS = fromPanel.length ? fromPanel : DEFAULT_WORDS;
  const root = document.querySelector(".corners__motto");
  const slot = root?.querySelector(".corners__motto-slot");
  const clip = root?.querySelector(".corners__motto-clip");
  let layoutWord = root?.querySelector(".corners__motto-word");
  if (!root || !slot || !clip || !layoutWord) return;

  let sizer = slot.querySelector(".corners__motto-sizer");
  if (!sizer) {
    sizer = document.createElement("span");
    sizer.className = "corners__motto-sizer";
    sizer.setAttribute("aria-hidden", "true");
    slot.insertBefore(sizer, clip);
  }

  layoutWord.setAttribute("aria-hidden", "true");

  const layer = document.createElement("div");
  layer.className = "motto-verb-layer";
  layer.setAttribute("aria-hidden", "true");

  const stage = document.createElement("div");
  stage.className = "motto-verb-layer__stage";
  layer.appendChild(stage);
  document.body.appendChild(layer);

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wrapIndex = gsap.utils.wrap(0, WORDS.length);

  const measureWord = (text) => {
    const probe = document.createElement("span");
    probe.className = "corners__motto-word corners__motto-probe";
    probe.textContent = text;
    probe.setAttribute("aria-hidden", "true");
    root.appendChild(probe);
    const w = Math.ceil(probe.getBoundingClientRect().width) + WIDTH_PAD;
    probe.remove();
    return Math.max(w, 1);
  };

  const setSizer = (text) => {
    sizer.textContent = text;
    layoutWord.textContent = text;
  };

  const lockWidth = (w) => {
    gsap.set(slot, { width: w });
  };

  const makeWord = (text) => {
    const el = document.createElement("span");
    el.className = "motto-verb-layer__word";
    el.textContent = text;
    /* Center in stage so width adapt expands/shrinks from center */
    gsap.set(el, { left: "50%", xPercent: -50, y: 0 });
    return el;
  };

  let wordEl = makeWord(WORDS[0]);
  stage.appendChild(wordEl);

  const syncLayerBox = () => {
    const cs = getComputedStyle(root);
    layer.style.fontFamily = cs.fontFamily;
    layer.style.fontSize = cs.fontSize;
    layer.style.fontWeight = cs.fontWeight;
    layer.style.fontStyle = "normal";
    layer.style.letterSpacing = cs.letterSpacing;

    const r = slot.getBoundingClientRect();
    const fs = parseFloat(cs.fontSize) || 16;
    /* Large bleed so descenders / slide travelers never meet the edge */
    const bleed = Math.ceil(fs * 1.15);
    gsap.set(layer, {
      left: r.left - 8,
      top: r.top - bleed,
      width: Math.ceil(r.width) + 16,
      height: Math.ceil(r.height) + bleed * 2,
    });
    gsap.set(stage, {
      top: bleed,
      left: 8,
      width: Math.ceil(r.width),
      height: Math.ceil(r.height),
    });
  };

  const pruneExtras = (keep) => {
    stage.querySelectorAll(".motto-verb-layer__word").forEach((el) => {
      if (el !== keep) el.remove();
    });
  };

  const killTween = () => {
    if (tween) {
      tween.kill();
      tween = null;
    }
  };

  setSizer(WORDS[0]);
  let currentW = measureWord(WORDS[0]);
  lockWidth(currentW);
  syncLayerBox();
  gsap.set(wordEl, { y: 0, xPercent: -50, autoAlpha: 1 });

  let index = 0;
  let tween = null;
  let timer = null;
  let killed = false;
  let raf = 0;

  const scheduleSync = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!killed) syncLayerBox();
    });
  };

  window.addEventListener("resize", scheduleSync);

  const schedule = () => {
    if (killed) return;
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(swap, HOLD * 1000);
  };

  const applyWord = (i) => {
    killTween();
    wordEl.textContent = WORDS[i];
    setSizer(WORDS[i]);
    currentW = measureWord(WORDS[i]);
    lockWidth(currentW);
    syncLayerBox();
    gsap.set(wordEl, { y: 0, xPercent: -50, autoAlpha: 1, clearProps: "transform" });
    /* Re-apply center after clearProps */
    gsap.set(wordEl, { left: "50%", xPercent: -50, y: 0 });
    pruneExtras(wordEl);
    index = i;
  };

  const swap = () => {
    if (killed) return;
    const next = wrapIndex(index + 1);

    if (reduce) {
      applyWord(next);
      schedule();
      return;
    }

    killTween();
    pruneExtras(wordEl);

    const nextText = WORDS[next];
    const nextW = measureWord(nextText);
    const grow = nextW >= currentW;
    const roomW = Math.max(currentW, nextW);

    const outgoing = wordEl;
    const incoming = makeWord(nextText);
    stage.appendChild(incoming);

    setSizer(grow ? nextText : WORDS[index]);
    lockWidth(grow ? roomW : currentW);
    syncLayerBox();

    const travel = Math.max(slot.getBoundingClientRect().height * 1.15, 1);

    gsap.set(outgoing, { y: 0, xPercent: -50, autoAlpha: 1 });
    gsap.set(incoming, { y: travel, xPercent: -50, autoAlpha: 0 });

    tween = gsap
      .timeline({
        defaults: { overwrite: "auto" },
        onUpdate: scheduleSync,
        onComplete: () => {
          outgoing.remove();
          wordEl = incoming;
          index = next;
          currentW = nextW;
          setSizer(nextText);
          lockWidth(nextW);
          syncLayerBox();
          gsap.set(incoming, {
            y: 0,
            left: "50%",
            xPercent: -50,
            autoAlpha: 1,
          });
          tween = null;
          schedule();
        },
      })
      .to(
        slot,
        {
          width: roomW,
          duration: grow ? ADAPT * 0.55 : 0.001,
          ease: "expo.out",
          onUpdate: scheduleSync,
        },
        0
      )
      .to(
        outgoing,
        {
          y: -travel,
          xPercent: -50,
          autoAlpha: 0,
          duration: EXIT,
          ease: "expo.in",
        },
        0
      )
      .to(
        incoming,
        {
          y: 0,
          xPercent: -50,
          autoAlpha: 1,
          duration: ENTER,
          ease: "expo.out",
        },
        grow ? ADAPT * 0.42 : EXIT * 0.28
      )
      .to(
        slot,
        {
          width: nextW,
          duration: grow ? 0.001 : ADAPT * 0.7,
          ease: "power3.inOut",
          onUpdate: scheduleSync,
        },
        grow ? ">" : EXIT * 0.9
      );
  };

  gsap.fromTo(
    layer,
    { autoAlpha: 0 },
    {
      autoAlpha: 1,
      duration: 0.45,
      ease: "expo.out",
      onComplete: () => gsap.set(layer, { clearProps: "opacity" }),
    }
  );

  schedule();

  return () => {
    killed = true;
    if (timer) window.clearTimeout(timer);
    timer = null;
    killTween();
    if (raf) cancelAnimationFrame(raf);
    window.removeEventListener("resize", scheduleSync);
    layer.remove();
  };
}
