import gsap from "gsap";
import { openAbout, closeAbout, isAboutOpen } from "./about.js";
import { ABOUT_ENABLED } from "./site-config.js";
import { openWorks, closeWorks, isWorksOpen } from "./works.js";
import { openTeam, closeTeam, isTeamOpen } from "./team.js";
import { openContact, closeContact } from "./contact.js";
import { bindCursorTargets } from "./cursor.js";

/**
 * Top-center (Menu) disclosure — expands downward to Works · About · Team · Contact.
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
    closeContact();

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

      if (name === "about") {
        e.preventDefault();
        closeMenu();
        if (isWorksOpen()) closeWorks();
        if (isTeamOpen()) closeTeam();
        openAbout();
        setActive("about");
        return;
      }

      if (name === "works") {
        e.preventDefault();
        closeMenu();
        if (isAboutOpen()) closeAbout();
        /* Team → Works hands over without going through home (see screens.js) */
        const swap = isTeamOpen();
        if (swap) closeTeam({ swap });
        closeContact();
        openWorks({ swap });
        setActive("works");
        return;
      }

      if (name === "team") {
        e.preventDefault();
        closeMenu();
        if (isAboutOpen()) closeAbout();
        const swap = isWorksOpen();
        if (swap) closeWorks({ swap });
        closeContact();
        openTeam({ swap });
        setActive("team");
        return;
      }

      if (name === "contact") {
        e.preventDefault();
        closeMenu();
        if (isAboutOpen()) closeAbout();
        if (isWorksOpen()) closeWorks();
        if (isTeamOpen()) closeTeam();
        setActive("contact");
        openContact();
        return;
      }

      closeMenu();
    });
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

  document.addEventListener("recreo:contact-open", () => {
    if (open) closeMenu();
  });

  document.querySelectorAll("[data-about-close]").forEach((el) => {
    el.addEventListener("click", () => setActive("works"));
  });

  document.querySelectorAll("[data-works-close]").forEach((el) => {
    el.addEventListener("click", () => setActive("works"));
  });

  /* Screens opened without the menu (a direct link, Back / Forward) */
  window.addEventListener("recreo:works-open", () => setActive("works"));
  window.addEventListener("recreo:team-open", () => setActive("team"));

  window.addEventListener("recreo:about-close", () => {
    if (!isTeamOpen()) setActive("works");
  });
  window.addEventListener("recreo:works-close", () => {
    if (!isTeamOpen()) setActive("works");
  });
  window.addEventListener("recreo:team-close", () => {
    /* Team closing because another overlay took over keeps that one active */
    if (!isAboutOpen() && !isWorksOpen()) setActive("works");
  });

  /* Brand returns to patio (closes overlays) */
  document.querySelector(".corners__brand")?.addEventListener("click", (e) => {
    if (!isAboutOpen() && !isWorksOpen() && !isTeamOpen()) return;
    e.preventDefault();
    if (isAboutOpen()) closeAbout();
    if (isWorksOpen()) closeWorks();
    if (isTeamOpen()) closeTeam();
    setActive("works");
  });
}
