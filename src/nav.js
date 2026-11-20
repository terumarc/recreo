import gsap from "gsap";
import { bindCursorTargets } from "./cursor.js";
import { goTo, currentScreen } from "./go.js";

/**
 * Top-left Menu disclosure — expands downward to Works · Studio · Contact.
 * Also wires every link that opens a screen from elsewhere on the page:
 * [data-contact-open] → Contact, [data-services-open] → Studio · Services,
 * [data-works-open] → Works (the skip link).
 */
export function initNav() {
  const nav = document.querySelector("#site-nav");
  if (!nav) return;

  const trigger = nav.querySelector(".nav__trigger");
  const panel = nav.querySelector(".nav__panel");
  const links = [...nav.querySelectorAll(".nav__link")];
  if (!trigger || !panel) return;

  /* On a screen, Menu moves to the middle of that screen's bar and rises to
     the line of its Close. The home bar centres Menu on the logo, so how far up
     depends on the logo's height at this width; how far across, on where Menu
     sits. Measured here (the .nav box itself never moves), applied in
     editorial.css (--menu-shift, --menu-lift). */
  const bar = nav.closest(".corners__top");
  const measureLift = () => {
    if (!bar) return;
    const box = nav.getBoundingClientRect();
    const lift = box.top - bar.getBoundingClientRect().top;
    const shift = document.documentElement.clientWidth / 2 - (box.left + box.width / 2);
    const root = document.documentElement.style;
    root.setProperty("--menu-lift", `${Math.max(0, lift).toFixed(1)}px`);
    root.setProperty("--menu-shift", `${shift.toFixed(1)}px`);
  };
  measureLift();
  window.addEventListener("resize", measureLift, { passive: true });
  document.fonts?.ready?.then(measureLift);
  document.querySelector(".corners__logo")?.addEventListener("load", measureLift, { once: true });

  bindCursorTargets(document.querySelector(".corners") ?? document);
  bindCursorTargets(nav);

  let open = false;
  let tween = null;

  /* Phones get the whole screen (editorial.css): the links rise in from below
     instead of unfolding, and Menu reads Close while the menu is open */
  const phone = window.matchMedia("(max-width: 640px)");
  const menuLabel = trigger.textContent.trim() || "Menu";
  const setLabel = () => {
    trigger.textContent = open && phone.matches ? "Close" : menuLabel;
  };
  phone.addEventListener?.("change", setLabel);

  const setActive = (name) => {
    links.forEach((link) => {
      link.classList.toggle("is-active", link.dataset.nav === name);
    });
  };

  setActive(null);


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
    setLabel();
    killTween();

    if (phone.matches) {
      tween = gsap
        .timeline({
          onComplete: () => {
            panel.hidden = true;
            gsap.set(links, { clearProps: "opacity,visibility,transform" });
            tween = null;
          },
        })
        .to(links, {
          autoAlpha: 0,
          y: -16,
          duration: 0.26,
          stagger: { each: 0.03, from: "end" },
          ease: "power3.in",
        });
      if (focusTrigger) trigger.focus();
      return;
    }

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
    setLabel();
    killTween();

    document.dispatchEvent(new CustomEvent("recreo:menu-open"));

    if (phone.matches) {
      gsap.set(panel, { clearProps: "height,overflow" });
      gsap.set(links, { autoAlpha: 0, y: 48 });
      tween = gsap.to(links, {
        autoAlpha: 1,
        y: 0,
        duration: 0.7,
        stagger: 0.06,
        ease: "expo.out",
        delay: 0.05,
        onComplete: () => {
          tween = null;
        },
      });
      return;
    }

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
    const works = e.target.closest("[data-works-open]");
    if (!contact && !services && !works) return;
    e.preventDefault();
    closeMenu();
    if (contact) goTo("contact");
    else if (works) goTo("works");
    else goTo("team", { tab: "services" });
  });

  document.addEventListener("pointerdown", (e) => {
    if (!open) return;
    /* The veil behind the links is the nav itself (::before): a press on it closes */
    if (nav.contains(e.target) && e.target !== nav) return;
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
    else setActive(null);
  };
  [
    "recreo:works-open",
    "recreo:works-close",
    "recreo:team-open",
    "recreo:team-close",
    "recreo:contact-open",
    "recreo:contact-close",
  ].forEach((type) => window.addEventListener(type, follow));

  /* Brand returns to patio (closes overlays) */
  document.querySelector(".corners__brand")?.addEventListener("click", (e) => {
    if (currentScreen() === "home") return;
    e.preventDefault();
    goTo("home");
    setActive(null);
  });
}
