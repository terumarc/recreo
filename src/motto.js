import gsap from "gsap";
import { siteList } from "./site-texts-apply.js";

/** Picaresco / cheeky verbs — contrast with “but seriously”. Title Case. */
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

/* One verb on screen, then a masked roll to the next, like a counter: the two
   verbs are locked one above the other with a strip of black between them and
   travel together, so the line never holds two words on top of each other.
   No fade, so nothing ever shows as a ghost. */
const HOLD = 1.9;
const ROLL = 0.9;
/* Black between the two verbs while they roll, as a share of the cap height */
const ROLL_GAP = 0.34;
/* Extra pad for compound phrases */
const WIDTH_PAD = 14;

/**
 * Center statement — three stacked lines:
 *   We like to
 *   [WORD]
 *   but seriously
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
      top: bleed + opticalNudge(r.top),
      left: 8,
      width: Math.ceil(r.width),
      height: Math.ceil(r.height),
    });

    /* While a roll runs, the verb's caps are the mask: the words roll through
       them and never past them. At rest there is no mask, so nothing is cut. */
    if (rolling) {
      const band = lineBand(fs);
      const below = Math.max(0, Math.ceil(r.height) - band.top - band.height);
      stage.style.clipPath = `inset(${band.top}px -100vw ${below}px -100vw)`;
    } else {
      stage.style.clipPath = "";
    }
  };

  /* The motto's lines sit tight (line-height 0.9), so the verb's own line box
     overlaps its neighbours. The mask is the ink of the caps instead: from the
     cap line to the baseline, with a hair of air. Font metrics from canvas. */
  let metricsCtx = null;
  const capInk = () => {
    const cs = getComputedStyle(wordEl);
    metricsCtx ||= document.createElement("canvas").getContext("2d");
    if (!metricsCtx) return null;
    metricsCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    /* Caps only: a Q's tail would push the mask down onto "but seriously" */
    const m = metricsCtx.measureText("HOX");
    if (!Number.isFinite(m.fontBoundingBoxAscent)) return null;
    const size = parseFloat(cs.fontSize) || 16;
    const lineH = parseFloat(cs.lineHeight) || size;
    const baseline = (lineH - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
    return { baseline, cap: m.actualBoundingBoxAscent, under: Math.max(0, m.actualBoundingBoxDescent) };
  };

  /* The verb is painted apart from the motto, so its line box alone does not
     centre it. Its caps go in the optical middle of the lines around it:
     halfway between the baseline of "we like to" and the cap line of "but
     seriously", at every size. */
  const lines = root.querySelectorAll(".corners__motto-line");
  const lineAbove = lines[0];
  const lineBelow = lines[lines.length - 1];

  /** Baseline and cap height of a one-line, one-font motto line, on the page */
  const textInk = (el) => {
    const cs = getComputedStyle(el);
    metricsCtx ||= document.createElement("canvas").getContext("2d");
    if (!metricsCtx) return null;
    metricsCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = metricsCtx.measureText("HOX");
    if (!Number.isFinite(m.fontBoundingBoxAscent)) return null;
    const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) || 16;
    const top = el.getBoundingClientRect().top;
    const base = top + (lineH - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
    return { base, cap: m.actualBoundingBoxAscent };
  };

  /** How far to move the stage (whose top sits at stageTop) to centre the caps */
  const opticalNudge = (stageTop) => {
    if (!lineAbove || !lineBelow || lineAbove === lineBelow) return 0;
    const above = textInk(lineAbove);
    const below = textInk(lineBelow);
    const ink = capInk();
    if (!above || !below || !ink) return 0;
    const capTop = stageTop + wordEl.offsetTop + ink.baseline - ink.cap;
    const now = capTop + ink.cap / 2;
    const want = (above.base + below.base - below.cap) / 2;
    return Math.round((want - now) * 2) / 2;
  };

  /** Where the verb's caps sit in the stage: the window the words roll through */
  const lineBand = (fs) => {
    const air = fs * 0.03;
    const top = wordEl.offsetTop;
    const ink = capInk();
    if (!ink) {
      const pad = parseFloat(getComputedStyle(wordEl).paddingBottom) || 0;
      const h = wordEl.offsetHeight - pad;
      return { top: Math.floor(top), height: Math.ceil(h), line: h };
    }
    const inkTop = top + ink.baseline - ink.cap - air;
    const height = ink.cap + ink.under + air * 2;
    return { top: Math.floor(inkTop), height: Math.ceil(height), line: height };
  };

  const pruneExtras = (keep) => {
    stage.querySelectorAll(".motto-verb-layer__word").forEach((el) => {
      if (el !== keep) el.remove();
    });
  };

  let rolling = false;
  const killTween = () => {
    if (tween) {
      tween.kill();
      tween = null;
    }
    rolling = false;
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

  /* The viewfinder's small motto (hud.js) follows the verb */
  const announce = (text) =>
    window.dispatchEvent(new CustomEvent("recreo:motto-word", { detail: { text } }));

  const applyWord = (i) => {
    killTween();
    wordEl.textContent = WORDS[i];
    announce(WORDS[i]);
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
    announce(nextText);

    const outgoing = wordEl;
    const incoming = makeWord(nextText);
    stage.appendChild(incoming);

    /* The slot (and the brackets around it) glides from one verb's width to
       the next's in step with the roll; the words are centred, so the layer
       just follows it */
    setSizer(nextText);
    rolling = true;
    syncLayerBox();

    const fs = parseFloat(getComputedStyle(root).fontSize) || 16;
    const band = lineBand(fs);
    const travel = band.line * (1 + ROLL_GAP);

    gsap.set(outgoing, { y: 0, xPercent: -50, autoAlpha: 1 });
    gsap.set(incoming, { y: travel, xPercent: -50, autoAlpha: 1 });

    tween = gsap
      .timeline({
        onComplete: () => {
          rolling = false;
          outgoing.remove();
          wordEl = incoming;
          index = next;
          currentW = nextW;
          setSizer(nextText);
          lockWidth(nextW);
          syncLayerBox();
          gsap.set(incoming, { y: 0, left: "50%", xPercent: -50, autoAlpha: 1 });
          tween = null;
          schedule();
        },
      })
      .to([outgoing, incoming], { y: `-=${travel}`, duration: ROLL, ease: "power4.inOut" }, 0)
      .fromTo(
        slot,
        { width: currentW },
        { width: nextW, duration: ROLL, ease: "power4.inOut", onUpdate: syncLayerBox },
        0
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
