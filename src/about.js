import gsap from "gsap";
import { ABOUT_ENABLED } from "./site-config.js";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { bindCursorTargets } from "./cursor.js";
import { bindBrandFooter, unbindBrandFooter } from "./brand-footer.js";

gsap.registerPlugin(ScrollTrigger);

let aboutEl = null;
let scrollEl = null;
let isOpen = false;
let onOpenCb = null;
let onCloseCb = null;
let ctx = null;
let openTween = null;
let mm = null;

/**
 * About — sticky editorial chapters.
 * Craft: monumental poster → rail dock (no scale-crop) → rule draw → row spotlight.
 */
export function initAbout({ onOpen, onClose } = {}) {
  aboutEl = document.querySelector(".about");
  if (!aboutEl) return;

  scrollEl = aboutEl.querySelector("[data-about-scroll]");
  onOpenCb = onOpen;
  onCloseCb = onClose;
  bindCursorTargets(aboutEl);

  aboutEl.querySelectorAll("[data-about-close]").forEach((el) => {
    el.addEventListener("click", () => closeAbout());
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen) closeAbout();
  });
}

export function isAboutOpen() {
  return isOpen;
}

function killChoreography() {
  mm?.revert();
  mm = null;
  ctx?.revert();
  ctx = null;
  unbindBrandFooter(scrollEl);
  ScrollTrigger.getAll().forEach((t) => {
    if (t.vars?.id?.startsWith?.("about-")) t.kill();
  });
  document.body.classList.remove("about-on-paper");
  aboutEl?.classList.remove("about--why-docked", "about--svc-docked");
  aboutEl
    ?.querySelectorAll("[data-about-row]")
    .forEach((row) => row.classList.remove("is-active", "is-revealed"));
  aboutEl
    ?.querySelectorAll("[data-about-progress]")
    .forEach((el) => {
      el.textContent = "0";
    });
}

function setProgress(els, progress) {
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  els.forEach((el) => {
    el.textContent = String(pct);
  });
}

function setRowFocus(rows, activeIndex) {
  rows.forEach((row, i) => {
    row.classList.toggle("is-revealed", i <= activeIndex);
    row.classList.toggle("is-active", i === activeIndex);
  });
}

function buildChapterTimeline({
  scene,
  id,
  scroller,
  isDesktop,
  dockClass,
  paperMode = false,
}) {
  const poster = scene.querySelector("[data-about-poster]");
  const rail = scene.querySelector("[data-about-rail]");
  const chrome = scene.querySelector(".about-scene__chrome");
  const stage = scene.querySelector("[data-about-stage]");
  const rule = scene.querySelector("[data-about-rule]");
  const rows = gsap.utils.toArray("[data-about-row]", scene);
  const progressEls = gsap.utils.toArray("[data-about-progress]", scene);
  const inners = gsap.utils.toArray(".about-mega__inner", scene);

  gsap.set(poster, { autoAlpha: 1, yPercent: 0, scale: 1 });
  gsap.set(inners, { yPercent: 0, autoAlpha: 1 });
  gsap.set(rail, { autoAlpha: 0, y: 18 });
  gsap.set(chrome, { autoAlpha: 1, y: 0 });
  gsap.set(stage, { autoAlpha: 0, y: 28 });
  gsap.set(rule, { scaleX: 0 });
  gsap.set(rows, { autoAlpha: 0, y: 28 });
  rows.forEach((row) => {
    row.classList.remove("is-active", "is-revealed");
    const title = row.querySelector(".why-info__title, .svc-info__title");
    const num = row.querySelector(".why-info__num, .svc-info__num");
    const copy = row.querySelector(".why-info__text, .svc-info__desc");
    const tags = row.querySelectorAll(".svc-info__tags li");
    gsap.set([num, title].filter(Boolean), { y: 32, autoAlpha: 0 });
    if (copy) gsap.set(copy, { y: 20, autoAlpha: 0 });
    if (tags.length) gsap.set(tags, { y: 10, autoAlpha: 0 });
  });

  const tl = gsap.timeline({
    defaults: { ease: "none" },
    scrollTrigger: {
      id,
      scroller,
      trigger: scene,
      start: "top top",
      end: "bottom bottom",
      scrub: isDesktop ? 0.85 : 0.55,
      invalidateOnRefresh: true,
      onEnter: () => {
        if (paperMode) {
          document.body.classList.add("about-on-paper");
          aboutEl.classList.remove("about--why-docked");
        }
      },
      onEnterBack: () => {
        if (paperMode) {
          document.body.classList.add("about-on-paper");
          aboutEl.classList.remove("about--why-docked");
        }
      },
      onLeaveBack: () => {
        if (paperMode) {
          document.body.classList.remove("about-on-paper");
          aboutEl.classList.remove("about--svc-docked");
        }
      },
      onUpdate: (self) => {
        setProgress(progressEls, self.progress);
        aboutEl.classList.toggle(dockClass, self.progress > 0.28);
      },
    },
  });

  // 1) Hold monumental poster
  tl.to({}, { duration: 0.55 });

  // 2) Poster exits — rail docks (chrome stays as BTS-style top bar)
  tl.to(
    poster,
    {
      yPercent: isDesktop ? -18 : -12,
      autoAlpha: 0,
      duration: 0.85,
    },
    0.55
  )
    .to(
      rail,
      { autoAlpha: 1, y: 0, duration: 0.55 },
      0.95
    )
    .to(
      stage,
      { autoAlpha: 1, y: 0, duration: 0.4 },
      1.15
    )
    .to(
      rule,
      { scaleX: 1, duration: 0.55 },
      1.2
    );

  // 3) Progressive row spotlight — header first, then body, then tags
  let t = 1.55;
  const rowBeat = isDesktop ? 0.95 : 0.82;

  rows.forEach((row, i) => {
    const title = row.querySelector(".why-info__title, .svc-info__title");
    const num = row.querySelector(".why-info__num, .svc-info__num");
    const copy = row.querySelector(".why-info__text, .svc-info__desc");
    const tags = row.querySelectorAll(".svc-info__tags li");

    tl.call(() => setRowFocus(rows, i), null, t)
      .to(row, { autoAlpha: 1, y: 0, duration: 0.14 }, t)
      .to(
        [num, title].filter(Boolean),
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.45,
          stagger: 0.05,
          ease: "power4.out",
        },
        t
      )
      .to(
        copy,
        { y: 0, autoAlpha: 1, duration: 0.42, ease: "power4.out" },
        t + 0.2
      );

    if (tags.length) {
      tl.to(
        tags,
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.3,
          stagger: 0.028,
          ease: "power4.out",
        },
        t + 0.34
      );
    }

    t += rowBeat;
  });

  // Final hold — all rows settled, last remains active
  tl.call(() => {
    rows.forEach((row) => row.classList.add("is-revealed"));
    setRowFocus(rows, rows.length - 1);
  }, null, t)
    .to({}, { duration: 0.55 });

  return tl;
}

function setupScrollChoreography() {
  killChoreography();
  if (!scrollEl || !aboutEl) return;

  const scroller = scrollEl;

  mm = gsap.matchMedia();
  mm.add(
    {
      isDesktop: "(min-width: 800px)",
      reduce: "(prefers-reduced-motion: reduce)",
    },
    (context) => {
      const { isDesktop, reduce } = context.conditions;

      if (reduce) {
        aboutEl
          .querySelectorAll(
            ".about-mega, .about-mega__inner, .about-rail, .about-scene__chrome, .about-scene__stage, .about-scene__rule, [data-about-row], .why-info__title, .why-info__num, .why-info__main, .svc-info__title, .svc-info__num, .svc-info__main, .svc-info__tags li"
          )
          .forEach((el) => gsap.set(el, { clearProps: "all" }));
        aboutEl.querySelectorAll("[data-about-row]").forEach((row) => {
          row.classList.add("is-revealed", "is-active");
        });
        aboutEl.querySelectorAll(".about-mega").forEach((el) => {
          gsap.set(el, { autoAlpha: 0 });
        });
        aboutEl.querySelectorAll(".about-rail, .about-scene__stage").forEach((el) => {
          gsap.set(el, { autoAlpha: 1 });
        });
        aboutEl.querySelectorAll(".about-scene__rule").forEach((el) => {
          gsap.set(el, { scaleX: 1 });
        });
        bindBrandFooter(scroller);
        return () => unbindBrandFooter(scroller);
      }

      ctx = gsap.context(() => {
        const whyScene = aboutEl.querySelector('[data-about-scene="why"]');
        if (whyScene) {
          buildChapterTimeline({
            scene: whyScene,
            id: "about-why",
            scroller,
            isDesktop,
            dockClass: "about--why-docked",
          });
        }

        const svcScene = aboutEl.querySelector('[data-about-scene="services"]');
        if (svcScene) {
          buildChapterTimeline({
            scene: svcScene,
            id: "about-services",
            scroller,
            isDesktop,
            dockClass: "about--svc-docked",
            paperMode: true,
          });
        }
      }, aboutEl);

      bindBrandFooter(scroller);

      requestAnimationFrame(() => ScrollTrigger.refresh());

      return () => {
        unbindBrandFooter(scroller);
        ctx?.revert();
        ctx = null;
        document.body.classList.remove("about-on-paper");
        aboutEl?.classList.remove("about--why-docked", "about--svc-docked");
      };
    }
  );
}

export function openAbout() {
  if (!ABOUT_ENABLED || !aboutEl || isOpen) return;
  isOpen = true;

  aboutEl.removeAttribute("hidden");
  aboutEl.setAttribute("aria-hidden", "false");
  document.body.classList.add("about-open");
  document.body.classList.remove("about-on-paper");
  aboutEl.classList.remove("about--why-docked", "about--svc-docked");

  const closeBtn = aboutEl.querySelector(".about__close");
  const whyInners = aboutEl.querySelectorAll(
    '[data-about-scene="why"] .about-mega__inner'
  );
  const whyChrome = aboutEl.querySelector(
    '[data-about-scene="why"] .about-scene__chrome'
  );
  const whyRail = aboutEl.querySelector(
    '[data-about-scene="why"] [data-about-rail]'
  );
  const whyStage = aboutEl.querySelector(
    '[data-about-scene="why"] [data-about-stage]'
  );
  const whyPoster = aboutEl.querySelector(
    '[data-about-scene="why"] [data-about-poster]'
  );

  if (scrollEl) scrollEl.scrollTop = 0;

  openTween?.kill();
  killChoreography();

  gsap.set(aboutEl, {
    clearProps: "transform,width,height,top,left,x,y,scale",
  });
  gsap.killTweensOf([aboutEl, closeBtn, whyInners, whyChrome, whyRail, whyStage]);
  gsap.set(aboutEl, { autoAlpha: 1, x: 0, y: 0, scale: 1 });
  gsap.set(closeBtn, { autoAlpha: 0, scale: 0.92 });
  gsap.set(whyPoster, { autoAlpha: 1, yPercent: 0 });
  gsap.set(whyStage, { autoAlpha: 0 });
  gsap.set(whyRail, { autoAlpha: 0 });
  gsap.set(whyInners, { yPercent: 110 });
  gsap.set(whyChrome, { autoAlpha: 0, y: -8 });

  openTween = gsap.timeline({
    defaults: { ease: "expo.out" },
    onComplete: () => {
      setupScrollChoreography();
      scrollEl?.focus({ preventScroll: true });
      ScrollTrigger.refresh();
    },
  });

  openTween
    .fromTo(aboutEl, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.45 }, 0)
    .to(closeBtn, { autoAlpha: 1, scale: 1, duration: 0.5 }, 0.08)
    .to(
      whyInners,
      {
        yPercent: 0,
        duration: 1.1,
        stagger: 0.1,
        ease: "expo.out",
      },
      0.12
    )
    .to(whyChrome, { autoAlpha: 1, y: 0, duration: 0.55 }, 0.48);

  onOpenCb?.();
}

export function closeAbout() {
  if (!aboutEl || !isOpen) return;
  isOpen = false;

  openTween?.kill();
  killChoreography();

  const closeBtn = aboutEl.querySelector(".about__close");
  gsap.killTweensOf([aboutEl, closeBtn]);

  gsap
    .timeline({
      defaults: { ease: "power4.in" },
      onComplete: () => {
        aboutEl.setAttribute("hidden", "");
        aboutEl.setAttribute("aria-hidden", "true");
        document.body.classList.remove("about-open");
        aboutEl.classList.remove("about--why-docked", "about--svc-docked");
        gsap.set(aboutEl, {
          clearProps: "transform,width,height,top,left,x,y,scale",
        });
        if (scrollEl) scrollEl.scrollTop = 0;
        window.dispatchEvent(new CustomEvent("recreo:about-close"));
        onCloseCb?.();
      },
    })
    .to(closeBtn, { autoAlpha: 0, scale: 0.92, duration: 0.22 }, 0)
    .to(aboutEl, { autoAlpha: 0, duration: 0.35 }, 0.05);
}
