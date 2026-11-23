import gsap from "gsap";
import { siteList } from "./site-texts-apply.js";
import { tick } from "./sound.js";

/** Picaresco / cheeky verbs — contrast with “but seriously”. */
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

/* ---- The motto as a split-flap board ----
   Every letter is a flap. The verb changes like a departures board: the
   letters that change run through a few others before they land. When the
   visitor drags or zooms the wall, the whole motto flaps away letter by
   letter; after a few seconds of stillness it flaps back.
   One font, one weight for every line, and nothing is masked, so no letter
   is ever cut. */

/** Seconds a verb stays before the next one */
const HOLD = 2.6;
/** Seconds of stillness before the motto comes back */
const IDLE = 2.8;
/** Seconds per flap (one character to the next) */
const FLIP = 0.075;
/** Delay between neighbouring letters (s) */
const STAGGER = 0.024;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const BLANK = " ";

/** Tracking of the motto, in em (matches editorial.css) */
const TRACK = -0.045;

export function initMotto() {
  const statement = document.querySelector(".corners__statement");
  const root = statement?.querySelector(".corners__motto");
  if (!root || root.dataset.flaps) return;
  root.dataset.flaps = "1";

  const fromPanel = siteList("home.motto.words");
  const words = (fromPanel.length ? fromPanel : DEFAULT_WORDS).map((w) => String(w).toUpperCase());
  const lineText = (sel, fallback) => (root.querySelector(sel)?.textContent?.trim() || fallback).toUpperCase();
  const beforeText = lineText('[data-text="home.motto.before"]', "We like to");
  const afterText = lineText('[data-text="home.motto.after"]', "but seriously");

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Advance widths of the bold caps, in em, from the font itself */
  const ctx = document.createElement("canvas").getContext("2d");
  const family = getComputedStyle(root).fontFamily;
  const widthCache = new Map();
  const advance = (ch) => {
    if (widthCache.has(ch)) return widthCache.get(ch);
    let w = 0.6;
    if (ctx) {
      ctx.font = `700 100px ${family}`;
      w = ctx.measureText(ch).width / 100;
    }
    w = Math.max(0, w + TRACK);
    /* Word spaces read wider on a board, where every letter has its own flap */
    if (ch === " ") w = Math.max(w, 0.26);
    widthCache.set(ch, w);
    return w;
  };

  /* ---- Build the board ---- */
  const sr = document.createElement("span");
  sr.className = "flapboard__sr";
  const say = (verb) => {
    sr.textContent = `${beforeText} ${verb} ${afterText}`.toLowerCase();
  };

  const makeRow = (className) => {
    const el = document.createElement("span");
    el.className = className;
    return { el, cells: [] };
  };

  const makeCell = (row, ch) => {
    const el = document.createElement("span");
    el.className = "flap";
    const glyph = document.createElement("span");
    glyph.className = "flap__ch";
    el.appendChild(glyph);
    const cell = { el, glyph, char: BLANK, tl: null };
    setChar(cell, ch);
    el.style.width = `${advance(ch)}em`;
    row.el.appendChild(el);
    row.cells.push(cell);
    return cell;
  };

  function setChar(cell, ch) {
    cell.char = ch;
    cell.glyph.textContent = ch === BLANK ? " " : ch;
  }

  const top = makeRow("flapline");
  const verbLine = document.createElement("span");
  verbLine.className = "flapline flapline--verb";
  const open = makeRow("flaprow");
  const verb = makeRow("flaprow");
  const close = makeRow("flaprow");
  verbLine.append(open.el, verb.el, close.el);
  const bottom = makeRow("flapline");

  [...beforeText].forEach((ch) => makeCell(top, ch));
  makeCell(open, "[");
  [...words[0]].forEach((ch) => makeCell(verb, ch));
  makeCell(close, "]");
  [...afterText].forEach((ch) => makeCell(bottom, ch));

  const board = document.createElement("span");
  board.className = "flapboard";
  board.setAttribute("aria-hidden", "true");
  board.append(top.el, verbLine, bottom.el);

  root.replaceChildren(sr, board);
  root.removeAttribute("aria-live");
  say(words[0]);

  /* ---- Flaps ---- */
  const randomChar = () => ALPHABET[(Math.random() * ALPHABET.length) | 0];

  /**
   * Flip one cell to `target`, running through `steps` random letters first.
   * keepWidth: the cell keeps its place (the motto leaving), else it eases to
   * the width of the letter it lands on. Returns the time it ends (s).
   */
  const flipCell = (cell, target, delay, steps, { keepWidth = false, onDone } = {}) => {
    cell.tl?.kill();
    const seq = [];
    for (let i = 0; i < steps; i++) seq.push(randomChar());
    seq.push(target);
    const tl = gsap.timeline({
      delay,
      onStart: () => cell.el.classList.add("is-flipping"),
      onComplete: () => {
        cell.el.classList.remove("is-flipping");
        gsap.set(cell.glyph, { clearProps: "scale" });
        cell.tl = null;
        onDone?.();
      },
    });
    if (!keepWidth) {
      tl.to(cell.el, { width: `${advance(target)}em`, duration: seq.length * FLIP, ease: "power2.inOut" }, 0);
    }
    seq.forEach((ch, k) => {
      const at = k * FLIP;
      tl.to(cell.glyph, { scaleY: 0, duration: FLIP / 2, ease: "power1.in" }, at)
        .call(() => {
          setChar(cell, ch);
          tick();
        }, null, at + FLIP / 2)
        .to(cell.glyph, { scaleY: 1, duration: FLIP / 2, ease: "power1.out" }, at + FLIP / 2);
    });
    cell.tl = tl;
    return delay + seq.length * FLIP;
  };

  /** Set a row to `text` (cells added or taken away as needed) */
  const flipRow = (row, text, start, { keepWidth = false, all = false } = {}) => {
    const chars = [...text];
    while (row.cells.length < chars.length) {
      const cell = makeCell(row, BLANK);
      cell.el.style.width = "0em";
    }
    let end = start;
    row.cells.slice().forEach((cell, i) => {
      const target = chars[i] ?? BLANK;
      const extra = i >= chars.length;
      if (!all && !extra && cell.char === target && !cell.tl) return;
      const steps = target === BLANK ? 1 + ((Math.random() * 2) | 0) : 2 + ((Math.random() * 3) | 0);
      const delay = start + i * STAGGER;
      end = Math.max(
        end,
        flipCell(cell, target, delay, steps, {
          keepWidth,
          onDone: extra && !keepWidth
            ? () => {
                gsap.to(cell.el, {
                  width: 0,
                  duration: 0.18,
                  ease: "power2.out",
                  onComplete: () => {
                    cell.el.remove();
                    row.cells = row.cells.filter((c) => c !== cell);
                  },
                });
              }
            : undefined,
        })
      );
    });
    return end;
  };

  /* ---- State ---- */
  let index = 0;
  let shown = true;
  let busyUntil = 0;
  let verbTimer = 0;
  let idleTimer = 0;

  const now = () => performance.now() / 1000;
  const announce = () =>
    window.dispatchEvent(new CustomEvent("recreo:motto", { detail: { shown } }));

  const nextVerb = () => {
    if (!shown || now() < busyUntil) return scheduleVerb();
    index = (index + 1) % words.length;
    const text = words[index];
    say(text);
    if (reduce) {
      verb.cells.forEach((c) => c.el.remove());
      verb.cells = [];
      [...text].forEach((ch) => makeCell(verb, ch));
    } else {
      busyUntil = now() + flipRow(verb, text, 0);
    }
    scheduleVerb();
  };

  function scheduleVerb() {
    window.clearTimeout(verbTimer);
    verbTimer = window.setTimeout(nextVerb, HOLD * 1000);
  }

  const rows = [top, open, verb, close, bottom];
  /* Offsets so the board reads left to right, top to bottom */
  const rowStart = (r) => ({ 0: 0, 1: 0.07, 2: 0.07 + STAGGER, 3: 0.07 + STAGGER * 14, 4: 0.14 })[r];

  const leave = () => {
    if (!shown) return;
    shown = false;
    statement.classList.add("is-away");
    announce();
    if (reduce) return;
    let end = 0;
    rows.forEach((row, r) => {
      end = Math.max(end, flipRow(row, BLANK.repeat(row.cells.length), rowStart(r) * 0.6, { keepWidth: true, all: true }));
    });
    busyUntil = now() + end;
  };

  const comeBack = () => {
    if (shown) return;
    shown = true;
    statement.classList.remove("is-away");
    announce();
    if (reduce) return;
    const texts = [beforeText, "[", words[index], "]", afterText];
    let end = 0;
    rows.forEach((row, r) => {
      end = Math.max(end, flipRow(row, texts[r], rowStart(r), { all: true }));
    });
    busyUntil = now() + end;
    scheduleVerb();
  };

  /* The wall tells us when it moves (patio.js) */
  const onWallActive = () => {
    leave();
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(comeBack, IDLE * 1000);
  };
  window.addEventListener("recreo:wall-active", onWallActive);

  /* Brought in on the board itself: the first letters flap into place */
  if (!reduce) {
    rows.forEach((row, r) => {
      const texts = [beforeText, "[", words[0], "]", afterText];
      row.cells.forEach((c) => setChar(c, BLANK));
      flipRow(row, texts[r], rowStart(r), { all: true });
    });
  }

  announce();
  scheduleVerb();

  return () => {
    window.clearTimeout(verbTimer);
    window.clearTimeout(idleTimer);
    window.removeEventListener("recreo:wall-active", onWallActive);
    rows.forEach((row) => row.cells.forEach((c) => c.tl?.kill()));
  };
}
