import "./style.css";
import gsap from "gsap";
import { initCursor } from "./cursor.js";
import { buildPatio, initPatio } from "./patio.js";
import { initNav } from "./nav.js";
import { initContact } from "./contact.js";
import { initAbout } from "./about.js";
import { initWorks } from "./works.js";
import { initTeam } from "./team.js";
import { initMotto } from "./motto.js";
import { initFavicon } from "./favicon.js";
import { initBrandWordmark } from "./brand-wordmark.js";
import { BRAND_COLORS } from "./brand-colors.js";
import { hydrateWorksFromApi } from "./data/works-api.js";
import { hydrateSiteTexts } from "./site-texts-apply.js";
import { initRouter, startRouter } from "./router.js";

/**
 * One pass of the mark through the brand colours. Kept short on purpose: the
 * real waiting (catalog, fonts) has already happened by the time it starts.
 * Shorter still when the visitor has already seen it in this browser session.
 */
const LOADER_FIRST_S = 1.6;
const LOADER_REPEAT_S = 0.8;
const LOADER_SEEN_KEY = "recreo:loader-seen";

function loaderSeconds() {
  try {
    const seen = window.sessionStorage.getItem(LOADER_SEEN_KEY);
    window.sessionStorage.setItem(LOADER_SEEN_KEY, "1");
    return seen ? LOADER_REPEAT_S : LOADER_FIRST_S;
  } catch {
    return LOADER_FIRST_S;
  }
}

const LOADER_CYCLE_S = loaderSeconds();

const CORNER_ELS = [
  ".corners__top",
  ".corners__services",
  ".corners__statement",
  ".corners__mark",
  ".corners__tagline",
];

function dismissLoader() {
  const loader = document.querySelector(".loader");
  if (!loader) return gsap.timeline();

  const mark = loader.querySelector(".loader__mark");
  const hold = LOADER_CYCLE_S / BRAND_COLORS.length;

  gsap.set(mark, { backgroundColor: BRAND_COLORS[0] });
  loader.setAttribute("aria-valuenow", "0");

  const tl = gsap.timeline({
    onComplete: () => {
      loader.setAttribute("hidden", "");
      loader.setAttribute("aria-hidden", "true");
      loader.removeAttribute("aria-valuenow");
    },
  });

  /* One pass: red → blue → black → lime, an equal share of the cycle each */
  for (let i = 0; i < BRAND_COLORS.length; i += 1) {
    tl.set(mark, { backgroundColor: BRAND_COLORS[i] }, i * hold);
  }

  tl.to(
    {},
    {
      duration: LOADER_CYCLE_S,
      ease: "none",
      onUpdate() {
        loader.setAttribute(
          "aria-valuenow",
          String(Math.round(this.progress() * 100))
        );
      },
    },
    0
  );

  tl.addLabel("exit", LOADER_CYCLE_S)
    .to(
      mark,
      {
        autoAlpha: 0,
        y: -14,
        scale: 0.96,
        duration: 0.5,
        ease: "power3.in",
      },
      "exit"
    )
    .to(
      loader,
      {
        autoAlpha: 0,
        duration: 0.55,
        ease: "expo.inOut",
      },
      "exit+=0.1"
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
  window.setTimeout(ensureChromeVisible, (LOADER_CYCLE_S + 2) * 1000);

  const loaderTl = dismissLoader();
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
  initBrandWordmark();
  /* The catalog and the texts edited in the panel, both before anything is
     measured or animated (each falls back to what ships with the page) */
  await Promise.all([
    hydrateWorksFromApi({ timeoutMs: 2000 }),
    hydrateSiteTexts({ timeoutMs: 1500 }),
  ]);
  buildPatio();
  initCursor();
  initNav();
  initContact();
  initAbout();
  initWorks();
  initTeam();
  initRouter();

  /* 3D mark: loaded on its own so WebGL never holds up the page. */
  import("./logo3d.js")
    .then(({ initLogo3d }) => initLogo3d())
    .catch((err) => console.warn("logo3d: skipped", err));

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