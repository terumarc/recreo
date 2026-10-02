import "./lockup.css";
import gsap from "gsap";

/** Horizontal drag (px) needed to change card. */
const SWIPE_PX = 44;
/** Movement (px) before a press counts as a drag rather than a click. */
const DRAG_START_PX = 6;

/**
 * Lockup carousel — the card between the two words (THE · TEAM, OUR · WORKS).
 * One card at a time: autoplay, drag / swipe, and a box that takes the active
 * card's width (see lockup.css).
 *
 * Markup: carouselEl > [data-lockup-track] > [data-lockup-slide]…
 * A slide's proportion comes from its data-ar (width / height) when given,
 * otherwise from its <img>.
 *
 * @param {HTMLElement} carouselEl
 * @param {object} [opts]
 * @param {number} [opts.autoplaySeconds] seconds per card; 0 = never moves by itself
 * @param {boolean} [opts.clickAdvances] a plain click on the card moves to the next one
 * @param {(index: number, slide: HTMLElement, prev: number) => void} [opts.onChange]
 */
export function createLockupCarousel(
  carouselEl,
  { autoplaySeconds = 4.5, clickAdvances = false, onChange } = {}
) {
  const trackEl = carouselEl.querySelector("[data-lockup-track]") ?? carouselEl;
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  let slides = [];
  let index = 0;
  let running = false;
  let held = false;
  let timer = null;
  let slideTween = null;

  const CLEAR = "transform,opacity,visibility";

  /* ---------- Proportions ---------- */

  function setAspect(slide, ar) {
    const value = Number(ar);
    if (!(value > 0)) return;
    const text = value.toFixed(4);
    slide.style.setProperty("--ar", text);
    if (slide === slides[index]) carouselEl.style.setProperty("--ar", text);
  }

  function watchAspect(slide) {
    if (slide.dataset.ar) {
      setAspect(slide, slide.dataset.ar);
      return;
    }
    const img = slide.querySelector("img");
    if (!img || slide.dataset.lockupWatched) return;
    slide.dataset.lockupWatched = "1";
    const apply = () => {
      if (img.naturalWidth && img.naturalHeight) {
        setAspect(slide, img.naturalWidth / img.naturalHeight);
      }
    };
    if (img.complete) apply();
    img.addEventListener("load", apply);
  }

  /* ---------- State ---------- */

  function syncState(prev) {
    slides.forEach((slide, i) => {
      const active = i === index;
      slide.classList.toggle("is-active", active);
      slide.setAttribute("aria-hidden", active ? "false" : "true");
    });
    const current = slides[index];
    if (!current) return;
    const ar = current.style.getPropertyValue("--ar");
    if (ar) carouselEl.style.setProperty("--ar", ar);
    onChange?.(index, current, prev);
  }

  function show(next, { dir = 1, immediate = false } = {}) {
    const n = slides.length;
    if (!n) return;
    const target = ((next % n) + n) % n;
    if (target === index && !immediate) return;

    const prev = index;
    const from = slides[index];
    const to = slides[target];
    index = target;

    slideTween?.kill();
    gsap.killTweensOf(slides);
    slides.forEach((slide) => {
      if (slide !== from && slide !== to) gsap.set(slide, { clearProps: CLEAR });
    });

    if (immediate || from === to || !from) {
      gsap.set(slides, { clearProps: CLEAR });
      syncState(prev);
      return;
    }

    /* Keep the leaving card painted until it has faded */
    gsap.set(from, { autoAlpha: 1 });
    syncState(prev);

    if (reducedMotion) {
      gsap.set([from, to], { clearProps: CLEAR });
      return;
    }

    slideTween = gsap
      .timeline({
        onComplete: () => gsap.set([from, to], { clearProps: CLEAR }),
      })
      .to(
        from,
        {
          autoAlpha: 0,
          xPercent: -16 * dir,
          rotation: -5 * dir,
          scale: 0.96,
          duration: 0.4,
          ease: "power3.in",
        },
        0
      )
      .fromTo(
        to,
        { autoAlpha: 0, xPercent: 16 * dir, rotation: 5 * dir, scale: 1.04 },
        {
          autoAlpha: 1,
          xPercent: 0,
          x: 0,
          rotation: 0,
          scale: 1,
          duration: 0.9,
          ease: "expo.out",
        },
        0.14
      );
  }

  /** Re-read the slides from the DOM (after building or replacing them). */
  function refresh() {
    slideTween?.kill();
    slides = [...trackEl.querySelectorAll("[data-lockup-slide]")];
    index = 0;
    slides.forEach((slide, i) => {
      slide.setAttribute("role", "group");
      slide.setAttribute("aria-roledescription", "slide");
      slide.setAttribute("aria-label", `${i + 1} de ${slides.length}`);
      watchAspect(slide);
    });
    if (slides.length) show(0, { immediate: true });
    tick();
  }

  /* ---------- Autoplay ---------- */

  function clearTimer() {
    if (timer) window.clearInterval(timer);
    timer = null;
    /* Announce card changes only when the carousel is not moving by itself */
    trackEl.setAttribute("aria-live", "polite");
  }

  /** (Re)start the autoplay clock if the carousel is allowed to move. */
  function tick() {
    clearTimer();
    if (!running || held || reducedMotion) return;
    if (!(autoplaySeconds > 0) || slides.length < 2 || document.hidden) return;
    trackEl.setAttribute("aria-live", "off");
    timer = window.setInterval(() => {
      show(index + 1, { dir: 1 });
    }, autoplaySeconds * 1000);
  }

  function setHeld(value) {
    held = value;
    tick();
  }

  /** Manual move — restarts the autoplay clock. */
  function step(dir) {
    show(index + dir, { dir });
    tick();
  }

  /** Allow the carousel to move by itself (overlay open and in view). */
  function start() {
    running = true;
    held = false;
    tick();
  }

  function stop() {
    running = false;
    clearTimer();
  }

  /* Autoplay holds while the pointer rests on the card, or keyboard focus is in it */
  carouselEl.addEventListener("pointerenter", () => setHeld(true));
  carouselEl.addEventListener("pointerleave", () => setHeld(false));
  carouselEl.addEventListener("focusin", (e) => {
    if (e.target instanceof Element && e.target.matches(":focus-visible")) {
      setHeld(true);
    }
  });
  carouselEl.addEventListener("focusout", () => {
    if (!carouselEl.matches(":hover")) setHeld(false);
  });
  document.addEventListener("visibilitychange", tick);

  /* ---------- Drag / swipe ---------- */

  let startX = 0;
  let dx = 0;
  let pressed = false;
  let dragging = false;
  let swallowClick = false;
  let pointerId = null;
  let pointerType = "mouse";

  const release = (commit) => {
    if (!pressed) return;
    pressed = false;
    const wasDragging = dragging;
    dragging = false;
    carouselEl.classList.remove("is-dragging");
    if (pointerId !== null && carouselEl.hasPointerCapture?.(pointerId)) {
      carouselEl.releasePointerCapture(pointerId);
    }
    pointerId = null;
    if (!wasDragging) return;

    /* The click that follows a drag must not open or advance anything */
    swallowClick = true;
    window.setTimeout(() => {
      swallowClick = false;
    }, 0);

    /* Touch has no hover to hold autoplay; a mouse still resting on the card does */
    held = pointerType === "mouse" && carouselEl.matches(":hover");

    const card = slides[index];
    if (commit && Math.abs(dx) >= SWIPE_PX) {
      step(dx < 0 ? 1 : -1);
    } else {
      gsap.to(card, {
        x: 0,
        rotation: 0,
        duration: 0.5,
        ease: "expo.out",
        clearProps: "transform",
      });
      tick();
    }
  };

  carouselEl.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (slides.length < 2) return;
    pressed = true;
    dragging = false;
    startX = e.clientX;
    dx = 0;
    pointerId = e.pointerId;
    pointerType = e.pointerType;
  });

  carouselEl.addEventListener("pointermove", (e) => {
    if (!pressed) return;
    dx = e.clientX - startX;
    if (!dragging) {
      if (Math.abs(dx) < DRAG_START_PX) return;
      dragging = true;
      carouselEl.setPointerCapture?.(pointerId);
      carouselEl.classList.add("is-dragging");
      clearTimer();
      slideTween?.progress(1);
    }
    if (reducedMotion) return;
    gsap.set(slides[index], { x: dx * 0.6, rotation: dx * 0.02 });
  });

  carouselEl.addEventListener("pointerup", () => release(true));
  carouselEl.addEventListener("pointercancel", () => release(false));

  carouselEl.addEventListener(
    "click",
    (e) => {
      if (swallowClick) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (clickAdvances) step(1);
    },
    true
  );

  if (clickAdvances) {
    carouselEl.addEventListener("keydown", (e) => {
      if (e.target !== carouselEl) return;
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      step(1);
    });
  }

  refresh();

  return {
    refresh,
    show,
    step,
    start,
    stop,
    setAspect,
    get index() {
      return index;
    },
    get slides() {
      return slides;
    },
    get reducedMotion() {
      return reducedMotion;
    },
  };
}
