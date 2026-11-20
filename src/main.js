import "./style.css";
import "./editorial.css";
import "./loader.css";
import gsap from "gsap";
import { initCursor } from "./cursor.js";
import { buildPatio, initPatio } from "./patio.js";
import { initNav } from "./nav.js";
import { initContact } from "./contact.js";
import { initWorks } from "./works.js";
import { initTeam } from "./team.js";
import { initMotto } from "./motto.js";
import { initFavicon } from "./favicon.js";
import { WORDMARK_COLORS } from "./brand-colors.js";
import { hydrateWorksFromApi } from "./data/works-api.js";
import { hydrateSiteTexts } from "./site-texts-apply.js";
import { initRouter, startRouter } from "./router.js";

/**
 * The loader: RE [ mark ] CREO, the site's lockup grammar without the card.
 * The mark paints alone (inline CSS in index.html); the two words unfold out
 * of it while it runs through the brand colours; then the mark becomes a
 * window onto the site and grows until it is the whole view.
 * On a repeat visit in the same browser session: no words, one quick pass of
 * colour, the same opening.
 */
const LOADER_SEEN_KEY = "recreo:loader-seen";

function loaderSeenBefore() {
  try {
    const seen = window.sessionStorage.getItem(LOADER_SEEN_KEY);
    window.sessionStorage.setItem(LOADER_SEEN_KEY, "1");
    return Boolean(seen);
  } catch {
    return false;
  }
}

const LOADER_REPEAT = loaderSeenBefore();
/* Act one: lead-in, the words unfolding, a beat to read RECREO */
const LOADER_LEAD_S = 0.15;
const LOADER_UNFOLD_S = LOADER_REPEAT ? 0 : 0.85;
const LOADER_HOLD_S = LOADER_REPEAT ? 0.35 : 0.5;
const LOADER_CYCLE_S = LOADER_LEAD_S + LOADER_UNFOLD_S + LOADER_HOLD_S;
/* Act two: the window opens */
const LOADER_OPEN_S = 1.45;
/* …and glides to the middle of the screen while it does */
const LOADER_CENTRE_S = 0.95;

/* The window grows around one of the friends' chests, the two most solid
   points of the mark (as a share of the image), so the view fills without
   gaps. r is the circle that fits there, as a share of the mark's width
   (measured from loader-mark.png). The one nearer the middle of the screen
   is used. */
const HOLE_ANCHORS = [
  { x: 0.737, y: 0.55, r: 0.0688 },
  { x: 0.231, y: 0.56, r: 0.0675 },
];

const canOpenWindow =
  typeof CSS !== "undefined" &&
  (CSS.supports("mask-composite", "exclude") || CSS.supports("-webkit-mask-composite", "xor"));

const CORNER_ELS = [
  ".corners__top",
  ".corners__services",
  ".corners__statement",
  ".corners__mark",
  ".corners__tagline",
];

/** The bold cut is what the words are set in: wait for it, briefly. */
function fontsReady(ms) {
  if (!document.fonts?.load) return Promise.resolve();
  return Promise.race([
    document.fonts.load('700 1em "PP Neue Montreal"'),
    new Promise((resolve) => window.setTimeout(resolve, ms)),
  ]).catch(() => {});
}

function hideLoader(loader) {
  loader.setAttribute("hidden", "");
  loader.setAttribute("aria-hidden", "true");
  loader.removeAttribute("aria-valuenow");
  loader.classList.remove("is-opening");
}

function dismissLoader() {
  const loader = document.querySelector(".loader");
  if (!loader) return gsap.timeline();

  const mark = loader.querySelector(".loader__mark");
  const words = [...loader.querySelectorAll(".loader__word")];
  /* Red, blue, lime, white: no black, which vanished on the black ground */
  const colors = WORDMARK_COLORS;
  const step = LOADER_CYCLE_S / colors.length;

  gsap.set(mark, { backgroundColor: colors[0] });
  loader.setAttribute("aria-valuenow", "0");

  const tl = gsap.timeline({ onComplete: () => hideLoader(loader) });

  colors.forEach((color, i) => tl.set(mark, { backgroundColor: color }, i * step));

  tl.to(
    {},
    {
      duration: LOADER_CYCLE_S,
      ease: "none",
      onUpdate() {
        loader.setAttribute("aria-valuenow", String(Math.round(this.progress() * 100)));
      },
    },
    0
  );

  /* RE and CREO unfold out of the mark; the mark glides aside to make room */
  if (LOADER_UNFOLD_S > 0 && words.length) {
    tl.to(
      words,
      {
        width: (i, el) => el.firstElementChild?.offsetWidth ?? 0,
        duration: LOADER_UNFOLD_S,
        ease: "expo.inOut",
      },
      LOADER_LEAD_S
    );
  }

  tl.addLabel("exit", LOADER_CYCLE_S);

  if (!canOpenWindow) {
    /* No mask compositing: the lockup lifts away and the black fades */
    tl.to([mark, ...words], { autoAlpha: 0, y: -14, duration: 0.5, ease: "power3.in" }, "exit").to(
      loader,
      { autoAlpha: 0, duration: 0.55, ease: "expo.inOut" },
      "exit+=0.1"
    );
    return tl;
  }

  /* The black is cut by the mark's silhouette, laid exactly under the painted
     mark. Then the cut glides so its anchor (a chest) reaches the middle of the
     screen, and grows until it is the whole view.
     The growth runs on a log scale (each moment doubles the size in the same
     time), so the zoom reads as one even, fluid push instead of a slow start
     and a jump at the end. */
  const hole = { w0: 1, w1: 1, x0: 0, y0: 0, cx: 0, cy: 0, a: HOLE_ANCHORS[0] };
  const zoom = { grow: 0, glide: 0 };
  const applyHole = () => {
    const w = hole.w0 * Math.pow(hole.w1 / hole.w0, zoom.grow);
    const h = w * (150 / 264);
    const x = hole.x0 + (hole.cx - hole.x0) * zoom.glide;
    const y = hole.y0 + (hole.cy - hole.y0) * zoom.glide;
    loader.style.setProperty("--hole-w", `${w}px`);
    loader.style.setProperty("--hole-x", `${x - hole.a.x * w}px`);
    loader.style.setProperty("--hole-y", `${y - hole.a.y * h}px`);
  };

  tl.add(() => {
    loader.style.setProperty("--ground", "#000000");
    const r = mark.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    hole.cx = vw / 2;
    hole.cy = vh / 2;
    const at = (a) => ({ x: r.left + a.x * r.width, y: r.top + a.y * r.height });
    hole.a = HOLE_ANCHORS.reduce((best, a) => {
      const p = at(a);
      const q = at(best);
      return Math.hypot(p.x - hole.cx, p.y - hole.cy) < Math.hypot(q.x - hole.cx, q.y - hole.cy) ? a : best;
    });
    const p = at(hole.a);
    hole.x0 = p.x;
    hole.y0 = p.y;
    hole.w0 = r.width || 1;
    /* Far enough that the chest alone covers every corner, from the middle */
    hole.w1 = Math.max(hole.w0 * 2, (Math.hypot(hole.cx, hole.cy) / hole.a.r) * 1.12);
    zoom.grow = 0;
    zoom.glide = 0;
    applyHole();
    loader.classList.add("is-opening");
  }, "exit");

  /* A hard cut, like film: the ground turns white and the white mark becomes
     the window in the same frame. The site behind is mostly black, so the
     silhouette stays legible, reads as the logo inverted for a beat, then
     swallows the view. (A crossfade went through a muddy grey.) */
  tl.set(loader, { "--ground": "#ffffff" }, "exit")
    .set([mark, ...words], { autoAlpha: 0 }, "exit")
    .to(zoom, { glide: 1, duration: LOADER_CENTRE_S, ease: "power2.inOut", onUpdate: applyHole }, "exit+=0.12")
    .to(zoom, { grow: 1, duration: LOADER_OPEN_S, ease: "sine.inOut", onUpdate: applyHole }, "exit+=0.12");

  return tl;
}

function buildIntro(patioEntrance) {
  gsap.set(CORNER_ELS, { autoAlpha: 0 });
  gsap.set(".corners__top", { y: -14 });
  gsap.set(".corners__services", { y: 16 });
  gsap.set(".corners__statement", { y: 18, scale: 0.96 });
  gsap.set(".corners__mark", { y: 14, scale: 0.92 });
  gsap.set(".corners__tagline", { y: 16 });

  /* Safety: never leave chrome stuck invisible if intro errors */
  const ensureChromeVisible = () => {
    gsap.set(CORNER_ELS, {
      autoAlpha: 1,
      y: 0,
      scale: 1,
      /* Clear opacity too — leftover opacity on motto isolates blend groups */
      clearProps: "transform,opacity",
    });
  };
  const loaderTl = dismissLoader();
  window.setTimeout(ensureChromeVisible, (loaderTl.duration() + 1.5) * 1000);
  const exitAt = loaderTl.labels.exit ?? LOADER_CYCLE_S;

  const tl = gsap.timeline({
    onComplete: ensureChromeVisible,
  });
  tl.add(loaderTl, 0);
  /* Site reveals as the tinted mark exits. (Un-paused here: a paused timeline
     inside another one never plays, which is why the grid's entrance used to
     be skipped.) */
  if (patioEntrance) tl.add(patioEntrance.paused(false), exitAt - 0.05);
  tl.to(
    ".corners__top",
    { autoAlpha: 1, y: 0, duration: 0.85, ease: "expo.out" },
    exitAt + 0.18
  )
    .to(
      ".corners__statement",
      { autoAlpha: 1, y: 0, scale: 1, duration: 1.05, ease: "expo.out" },
      exitAt + 0.22
    )
    .to(
      ".corners__services",
      { autoAlpha: 1, y: 0, duration: 0.85, ease: "expo.out" },
      exitAt + 0.34
    )
    .to(
      ".corners__mark",
      { autoAlpha: 1, y: 0, scale: 1, duration: 0.9, ease: "expo.out" },
      exitAt + 0.36
    )
    .to(
      ".corners__tagline",
      { autoAlpha: 1, y: 0, duration: 0.85, ease: "expo.out" },
      exitAt + 0.4
    );

  return tl;
}

async function boot() {
  initFavicon();
  /* The catalog and the texts edited in the panel, both before anything is
     measured or animated (each falls back to what ships with the page) */
  await Promise.all([
    hydrateWorksFromApi({ timeoutMs: 1200 }),
    hydrateSiteTexts({ timeoutMs: 1000 }),
    fontsReady(1200),
  ]);
  buildPatio();
  initCursor();
  initNav();
  initContact();
  initWorks();
  initTeam();
  initRouter();

  const mm = gsap.matchMedia();
  mm.add(
    {
      reduce: "(prefers-reduced-motion: reduce)",
      noPref: "(prefers-reduced-motion: no-preference)",
    },
    (context) => {
      const { reduce } = context.conditions;

      if (reduce) {
        initPatio(true);
        const loader = document.querySelector(".loader");
        if (loader) {
          loader.setAttribute("hidden", "");
          loader.setAttribute("aria-hidden", "true");
        }
        gsap.set(CORNER_ELS, {
          autoAlpha: 1,
          clearProps: "scale,y",
        });
        initMotto();
        startRouter();
        return;
      }

      const start = () => {
        const entrance = initPatio(false);
        buildIntro(entrance).play();
        /* Start word cycle after the loader + exit settle */
        window.setTimeout(() => initMotto(), (LOADER_CYCLE_S + 0.8) * 1000);
        /* A direct link to a screen or a work opens once the home has arrived */
        window.setTimeout(() => startRouter(), (LOADER_CYCLE_S + 0.5) * 1000);
      };

      if (document.fonts?.ready) {
        document.fonts.ready.then(start).catch(start);
      } else {
        start();
      }
    }
  );
}

boot();