import gsap from "gsap";
import { bindCursorTargets } from "./cursor.js";
import { submitContactForm } from "./lib/contact-api.js";

/**
 * Top-right Contact disclosure — expands to meta + form.
 */
let closeContactFn = null;
let openContactFn = null;

export function openContact() {
  openContactFn?.();
}

export function closeContact(opts) {
  closeContactFn?.(opts);
}

export function initContact() {
  const root = document.querySelector("#site-contact");
  if (!root) return;

  const trigger = root.querySelector(".contact__trigger");
  const panel = root.querySelector(".contact__panel");
  const form = root.querySelector(".contact__form");
  const status = root.querySelector(".contact__status");
  if (!trigger || !panel) return;

  bindCursorTargets(root);

  let open = false;
  let tween = null;

  const killTween = () => {
    if (tween) {
      tween.kill();
      tween = null;
    }
  };

  const close = ({ focusTrigger = false } = {}) => {
    if (!open) return;
    open = false;
    trigger.setAttribute("aria-expanded", "false");
    root.classList.remove("is-open");
    killTween();

    const parts = panel.querySelectorAll(
      ".contact__meta, .contact__form, .contact__status"
    );

    tween = gsap
      .timeline({
        onComplete: () => {
          panel.hidden = true;
          gsap.set(panel, { clearProps: "height,overflow" });
          gsap.set(parts, { clearProps: "opacity,visibility,transform" });
          tween = null;
        },
      })
      .to(
        parts,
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
          duration: 0.45,
          ease: "expo.inOut",
        },
        0.04
      );

    if (focusTrigger) trigger.focus();
  };

  const openPanel = () => {
    if (open) return;
    open = true;
    trigger.setAttribute("aria-expanded", "true");
    root.classList.add("is-open");
    panel.hidden = false;
    killTween();

    /* Close menu if open — avoid stacked disclosures */
    document.dispatchEvent(new CustomEvent("recreo:contact-open"));

    const parts = panel.querySelectorAll(
      ".contact__meta, .contact__form, .contact__status"
    );

    gsap.set(panel, { height: "auto", overflow: "hidden" });
    const full = panel.offsetHeight;
    gsap.set(panel, { height: 0 });
    gsap.set(parts, { autoAlpha: 0, y: -12 });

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
          duration: 0.6,
          ease: "expo.out",
        },
        0
      )
      .to(
        parts,
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.5,
          stagger: 0.06,
          ease: "expo.out",
        },
        0.1
      );
  };

  closeContactFn = close;
  openContactFn = openPanel;

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    if (open) close();
    else openPanel();
  });

  document.addEventListener("pointerdown", (e) => {
    if (!open) return;
    if (root.contains(e.target)) return;
    close();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      close({ focusTrigger: true });
    }
  });

  document.addEventListener("recreo:menu-open", () => {
    if (open) close();
  });

  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submitContactForm(form, { statusEl: status });
    });
  }
}
