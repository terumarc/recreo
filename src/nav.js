import gsap from "gsap";
import { openAbout, closeAbout, isAboutOpen } from "./about.js";
import { ABOUT_ENABLED } from "./site-config.js";
import { bindCursorTargets } from "./cursor.js";
import { goTo, currentScreen } from "./go.js";

/**
 * Top-center (Menu) disclosure — expands downward to Works · Studio · Contact.
 * Also wires every link that opens a screen from elsewhere on the page:
 * [data-contact-open] → Contact, [data-services-open] → Studio · Services.
 */
export function initNav() {
  const nav = document.querySelector("#site-nav");
  if (!nav) return;

  const trigger = nav.querySelector(".nav__trigger");
  const panel = nav.querySelector(".nav__panel");
  const links = [...nav.querySelectorAll(".nav__link")];
  if (!trigger || !panel) return;

  bindCursorTargets(document.querySelector(".corners") ?? document);
  bindCursorTargets(nav);

  let open = false;
  let tween = null;

  const setActive = (name) => {
    links.forEach((link) => {
      link.classList.toggle("is-active", link.dataset.nav === name);
    });
  };

  setActive("works");

  if (!ABOUT_ENABLED) {
    nav.querySelector('[data-nav="about"]')?.setAttribute("hidden", "");
  }

  const killTween = () => {
    if (tween) {
      tween.kill();
      tween = null;
    }
  };

  const closeMenu = ({ focusTrigger = false } = {}) => {
    if (!open) return;
    open = false;
    trigger.setAttribute("aria-expanded", "false");
    nav.classList.remove("is-open");
    killTween();

    tween = gsap
      .timeline({
        onComplete: () => {
          panel.hidden = true;
          gsap.set(panel, { clearProps: "height,overflow" });
          gsap.set(links, { clearProps: "opacity,visibility,transform" });
          tween = null;
        },
      })
      .to(
        links,
        {
          autoAlpha: 0,
          y: -8,
          duration: 0.28,
          stagger: { each: 0.03, from: "end" },
          ease: "power3.in",
        },
        0
      )
      .to(
        panel,
        {
          height: 0,
          duration: 0.42,
          ease: "expo.inOut",
        },
        0.04
      );

    if (focusTrigger) trigger.focus();
  };

  const openMenu = () => {
    if (open) return;
    open = true;
    trigger.setAttribute("aria-expanded", "true");
    nav.classList.add("is-open");
    panel.hidden = false;
    killTween();

    document.dispatchEvent(new CustomEvent("recreo:menu-open"));

    gsap.set(panel, { height: "auto", overflow: "hidden" });
    const full = panel.offsetHeight;
    gsap.set(panel, { height: 0 });
    gsap.set(links, { autoAlpha: 0, y: -10 });

    tween = gsap
      .timeline({
        onComplete: () => {
          gsap.set(panel, { height: "auto", overflow: "visible" });
          tween = null;
        },
      })
      .to(
        panel,
        {
          height: full,
          duration: 0.55,
          ease: "expo.out",
        },
        0
      )
      .to(
        links,
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.45,
          stagger: 0.055,
          ease: "expo.out",
        },
        0.08
      );
  };

  const toggleMenu = () => {
    if (open) closeMenu();
    else openMenu();
  };

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMenu();
  });

  links.forEach((link) => {
    link.addEventListener("click", (e) => {
      const name = link.dataset.nav;
      e.preventDefault();
      closeMenu();

      if (name === "about") {
        goTo("home");
        openAbout();
        setActive("about");
        return;
      }

      if (isAboutOpen()) closeAbout();
      /* The Studio link always lands on the people first */
      goTo(name, name === "team" ? { tab: "team" } : {});
      setActive(name);
    });
  });

  /* Links that open a screen from anywhere (home corner, Studio, stamps…) */
  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const contact = e.target.closest("[data-contact-open]");
    const services = e.target.closest("[data-services-open]");
    if (!contact && !services) return;
    e.preventDefault();
    closeMenu();
    if (isAboutOpen()) closeAbout();
    if (contact) goTo("contact");
    else goTo("team", { tab: "services" });
  });

  document.addEventListener("pointerdown", (e) => {
    if (!open) return;
    if (nav.contains(e.target)) return;
    closeMenu();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      closeMenu({ focusTrigger: true });
    }
  });

  /* The active link follows whatever screen is up, however it was opened */
  const follow = () => {
    const now = currentScreen();
    if (now !== "home") setActive(now);
    else if (!isAboutOpen()) setActive("works");
  };
  [
    "recreo:works-open",
    "recreo:works-close",
    "recreo:team-open",
    "recreo:team-close",
    "recreo:contact-open",
    "recreo:contact-close",
    "recreo:about-close",
  ].forEach((type) => window.addEventListener(type, follow));

  document.querySelectorAll("[data-about-close]").forEach((el) => {
    el.addEventListener("click", () => setActive("works"));
  });

  /* Brand returns to patio (closes overlays) */
  document.querySelector(".corners__brand")?.addEventListener("click", (e) => {
    if (!isAboutOpen() && currentScreen() === "home") return;
    e.preventDefault();
    if (isAboutOpen()) closeAbout();
    goTo("home");
    setActive("works");
  });
}
