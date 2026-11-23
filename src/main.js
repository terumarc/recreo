import "./style.css";
import "./editorial.css";
import gsap from "gsap";

/* One motion curve for the whole site: a long expo-out (see --ease-out, --dur) */
gsap.defaults({ ease: "expo.out", duration: 0.9 });
import { initCursor } from "./cursor.js";
import { buildPatio, initPatio } from "./patio.js";
import { initNav } from "./nav.js";
import { initContact } from "./contact.js";
import { initWorks } from "./works.js";
import { initTeam } from "./team.js";
import { initMotto } from "./motto.js";
import { initSound } from "./sound.js";
import { initFavicon } from "./favicon.js";
import { WORDMARK_COLORS } from "./brand-colors.js";
import { hydrateWorksFromApi } from "./data/works-api.js";
import { hydrateSiteTexts } from "./site-texts-apply.js";
import { initRouter, startRouter } from "./router.js";

/**
 * The loader: RE [ mark ] CREO, the site's lockup grammar without the card.
 * The mark paints alone (inline CSS in index.html); the two words unfold out
 * of it while it runs through the brand colours; then the whole
 * lockup lifts away and the black dissolves into the site.
 * On a repeat visit in the same browser session: no words, one quick pass of
 * colour, the same exit.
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

  /* A sober exit: the lockup lifts away as one, then the black dissolves into
     the site */
  tl.to([mark, ...words], { autoAlpha: 0, y: -12, duration: 0.5, ease: "expo.in" }, "exit").to(
    loader,
    { autoAlpha: 0, duration: 0.7, ease: "expo.inOut" },
    "exit+=0.25"
  );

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
        initSound();
        startRouter();
        return;
      }

      const start = () => {
        const entrance = initPatio(false);
        buildIntro(entrance).play();
        /* Start word cycle after the loader + exit settle */
        window.setTimeout(() => {
          initMotto();
          initSound();
        }, (LOADER_CYCLE_S + 0.8) * 1000);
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