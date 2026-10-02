import gsap from "gsap";
import { bindCursorTargets } from "./cursor.js";
import { submitContactForm } from "./lib/contact-api.js";
import { ABOUT_ENABLED } from "./site-config.js";

/** Active observers keyed by scroller element */
const observersByScroller = new WeakMap();

/**
 * Navigate between overlays from footer links.
 * Dynamic imports avoid circular deps with about.js / works.js.
 */
async function navigateFromFooter(name) {
  const [{ openAbout, closeAbout, isAboutOpen }, { openWorks, closeWorks, isWorksOpen }, { openContact, closeContact }] =
    await Promise.all([
      import("./about.js"),
      import("./works.js"),
      import("./contact.js"),
    ]);

  if (name === "about") {
    if (!ABOUT_ENABLED) return;
    if (isWorksOpen()) closeWorks();
    closeContact();
    openAbout();
    return;
  }

  if (name === "works") {
    if (isAboutOpen()) closeAbout();
    closeContact();
    openWorks();
    return;
  }

  if (name === "contact") {
    if (isAboutOpen()) closeAbout();
    if (isWorksOpen()) closeWorks();
    openContact();
  }
}

function wireFooterInteractions(footer) {
  if (footer.dataset.brandFooterWired === "1") return;
  footer.dataset.brandFooterWired = "1";

  bindCursorTargets(footer);

  if (!ABOUT_ENABLED) {
    footer
      .querySelectorAll('[data-brand-footer-nav="about"]')
      .forEach((link) => link.setAttribute("hidden", ""));
  }

  footer.querySelectorAll("[data-brand-footer-nav]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      const name = link.getAttribute("data-brand-footer-nav");
      if (name) navigateFromFooter(name);
    });
  });

  const form = footer.querySelector("[data-brand-footer-form]");
  const status = footer.querySelector("[data-brand-footer-status]");
  if (!form) return;

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submitContactForm(form, { statusEl: status });
  });
}

/**
 * Signature poster footer — content → mark → word clip reveal when scrolled into view.
 * IntersectionObserver (root = overlay scroller) + GSAP expo.out choreography.
 */
export function bindBrandFooter(scroller) {
  if (!scroller) return;
  unbindBrandFooter(scroller);

  const footer = scroller.querySelector("[data-brand-footer]");
  if (!footer) return;

  const mark = footer.querySelector("[data-brand-footer-mark]");
  const wordInner = footer.querySelector("[data-brand-footer-word-inner]");
  const body = footer.querySelector("[data-brand-footer-body]");
  if (!mark || !wordInner) return;

  wireFooterInteractions(footer);

  const revealEls = body
    ? gsap.utils.toArray(
        "[data-brand-footer-reveal]",
        body
      )
    : [];

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) {
    gsap.set([mark, wordInner, ...revealEls], { clearProps: "all" });
    footer.classList.add("is-revealed");
    return;
  }

  footer.classList.remove("is-revealed");
  gsap.killTweensOf([mark, wordInner, ...revealEls]);
  gsap.set(mark, { autoAlpha: 0, y: 48, scale: 0.88 });
  gsap.set(wordInner, { yPercent: 115 });
  if (revealEls.length) {
    gsap.set(revealEls, { autoAlpha: 0, y: 28 });
  }

  let played = false;

  const play = () => {
    if (played) return;
    played = true;
    footer.classList.add("is-revealed");

    const tl = gsap.timeline({ defaults: { ease: "expo.out" } });

    if (revealEls.length) {
      tl.to(
        revealEls,
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.95,
          stagger: 0.07,
        },
        0
      );
    }

    tl.to(
      mark,
      {
        autoAlpha: 1,
        y: 0,
        scale: 1,
        duration: 1.15,
      },
      revealEls.length ? 0.22 : 0
    ).to(
      wordInner,
      {
        yPercent: 0,
        duration: 1.25,
      },
      revealEls.length ? 0.32 : 0.14
    );
  };

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio > 0.12) {
          play();
          io.disconnect();
          observersByScroller.delete(scroller);
          break;
        }
      }
    },
    {
      root: scroller,
      threshold: [0, 0.12, 0.25],
      rootMargin: "0px 0px -8% 0px",
    }
  );

  io.observe(footer);
  observersByScroller.set(scroller, { io, mark, wordInner, revealEls, footer });

  /* If already in view (short lists / deep link), reveal on next frame */
  requestAnimationFrame(() => {
    const rect = footer.getBoundingClientRect();
    const rootRect = scroller.getBoundingClientRect();
    if (rect.top < rootRect.bottom - rootRect.height * 0.08) {
      play();
      io.disconnect();
      observersByScroller.delete(scroller);
    }
  });
}

export function unbindBrandFooter(scroller) {
  if (!scroller) return;

  const active = observersByScroller.get(scroller);
  if (active) {
    active.io.disconnect();
    observersByScroller.delete(scroller);
  }

  const footer = scroller.querySelector("[data-brand-footer]");
  if (!footer) return;

  const mark = footer.querySelector("[data-brand-footer-mark]");
  const wordInner = footer.querySelector("[data-brand-footer-word-inner]");
  const revealEls = footer.querySelectorAll("[data-brand-footer-reveal]");
  footer.classList.remove("is-revealed");
  gsap.killTweensOf([mark, wordInner, ...revealEls].filter(Boolean));
  gsap.set([mark, wordInner, ...revealEls].filter(Boolean), { clearProps: "all" });
}
