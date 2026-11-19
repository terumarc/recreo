import "./contact-screen.css";
import gsap from "gsap";
import { bindCursorTargets } from "./cursor.js";
import { submitContactForm } from "./lib/contact-api.js";
import {
  HANDOVER_IN_AT,
  HANDOVER_OUT_S,
  handoverClear,
  handoverIn,
  homeLeave,
  curtainIn,
  curtainOut,
  holdLayer,
  homeReturn,
  releaseLayer,
} from "./screens.js";

/**
 * Contact — SAY [ postcard ] HELLO, the same lockup as Works and Team, with the
 * form as the card in the middle: message on the left, sender and address on
 * the right. Once it is sent, the postcard gets a postmark with today's date.
 * It used to be a disclosure in the top-right corner, over the home statement.
 *
 * Every link that should open it carries [data-contact-open] (see nav.js).
 * The form posts to /api/contact (lib/contact-api.js).
 */

let screenEl = null;
let isOpen = false;
let openTween = null;
let closeTween = null;

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function isContactOpen() {
  return isOpen;
}

export function initContact() {
  screenEl = document.querySelector("#contact");
  if (!screenEl) return;

  bindCursorTargets(screenEl);

  screenEl.querySelectorAll("[data-contact-close]").forEach((el) => {
    el.addEventListener("click", () => closeContactScreen());
  });

  const form = screenEl.querySelector("[data-contact-form]");
  const status = screenEl.querySelector("[data-contact-status]");
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    form.classList.remove("is-sent");
    const sent = await submitContactForm(form, { statusEl: status });
    if (sent) stampPostmark(form);
  });
  /* Writing a new message takes the old postmark off */
  form?.addEventListener("input", () => form.classList.remove("is-sent"));

  window.addEventListener("keydown", (e) => {
    /* (Menu) takes its keys first when it is open */
    if (!isOpen || e.defaultPrevented) return;
    if (e.key === "Escape") closeContactScreen();
  });
}

/* ---------- Postmark: today's date, stamped once the card is sent ---------- */

function setPostmarkDate() {
  const el = screenEl?.querySelector("[data-postmark-date]");
  if (!el) return;
  try {
    el.textContent = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Madrid",
      day: "2-digit",
      month: "short",
      year: "numeric",
    })
      .format(new Date())
      .toUpperCase();
  } catch {
    el.textContent = "";
  }
}

function stampPostmark(card) {
  card.classList.add("is-sent");
  const mark = card.querySelector(".postcard__postmark");
  if (!mark || reducedMotion()) return;
  gsap.fromTo(
    mark,
    { autoAlpha: 0, scale: 1.6, rotation: -24 },
    { autoAlpha: 1, scale: 1, rotation: -12, duration: 0.5, ease: "back.out(2.2)", clearProps: "transform,opacity,visibility" }
  );
}

/* ---------- Open / close (the shared moves are in screens.js) ---------- */

function parts() {
  return {
    name: screenEl.querySelector(".contact-screen__name"),
    close: screenEl.querySelector(".contact-screen__close"),
    dock: screenEl.querySelector(".contact-screen__dock"),
    lines: [...screenEl.querySelectorAll(".lockup__word")],
    fields: [...screenEl.querySelectorAll(".postcard")],
    scroll: screenEl.querySelector(".contact-screen__scroll"),
  };
}

function resetParts() {
  const { name, close, dock, lines, fields, scroll } = parts();
  const all = [name, close, dock, scroll, ...lines, ...fields].filter(Boolean);
  gsap.killTweensOf([screenEl, ...all]);
  gsap.set(all, { clearProps: "transform,opacity,visibility" });
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.swap] another screen is handing over (no curtain: the black stays)
 */
export function openContactScreen({ swap = false } = {}) {
  if (!screenEl || isOpen) return;
  isOpen = true;

  holdLayer("contact");
  handoverClear(screenEl);
  openTween?.kill();
  closeTween?.kill();
  resetParts();

  screenEl.removeAttribute("hidden");
  screenEl.setAttribute("aria-hidden", "false");
  document.body.classList.add("contact-open");
  gsap.set(screenEl, { autoAlpha: 1, clearProps: "clipPath" });
  const { name, close, dock, lines, fields, scroll } = parts();
  if (scroll) scroll.scrollTop = 0;
  setPostmarkDate();
  window.dispatchEvent(new CustomEvent("recreo:contact-open"));

  const onDone = () => {
    scroll?.focus({ preventScroll: true });
  };

  if (reducedMotion()) {
    handoverClear(screenEl);
    onDone();
    return;
  }

  const top = swap ? [name] : [name, close];
  const at = swap ? HANDOVER_IN_AT : 0.3;

  gsap.set(top, { autoAlpha: 0, y: -14 });
  gsap.set(dock, { autoAlpha: 0, y: 16 });
  gsap.set(lines, { autoAlpha: 0, y: 18 });
  gsap.set(fields, { autoAlpha: 0, scale: 0.92, rotation: -6 });

  openTween = gsap.timeline({
    defaults: { ease: "expo.out" },
    onComplete: onDone,
  });

  if (swap) {
    openTween.add(handoverIn(screenEl), 0);
  } else {
    homeLeave();
    openTween.add(curtainIn(screenEl), 0);
  }

  /* Same entrance grammar as Works and Team: the words rise, the card is set
     down, the chrome drops in last */
  openTween
    .to(lines, { autoAlpha: 1, y: 0, duration: 0.95, stagger: 0.09, clearProps: "all" }, at)
    .to(
      fields,
      { autoAlpha: 1, scale: 1, rotation: 0, duration: 1, clearProps: "transform,opacity,visibility" },
      at + 0.08
    )
    .to(dock, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, at + 0.2)
    .to(top, { autoAlpha: 1, y: 0, duration: 0.85, clearProps: "all" }, at + 0.22);
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.swap] another screen takes over: only the content leaves, the black stays
 */
export function closeContactScreen({ swap = false } = {}) {
  if (!screenEl || !isOpen) return;
  isOpen = false;

  openTween?.kill();
  closeTween?.kill();
  handoverClear(screenEl);

  const finish = () => {
    closeTween = null;
    screenEl.setAttribute("hidden", "");
    screenEl.setAttribute("aria-hidden", "true");
    document.body.classList.remove("contact-open");
    resetParts();
    gsap.set(screenEl, { clearProps: "opacity,visibility,clipPath" });
    releaseLayer("contact");
    window.dispatchEvent(new CustomEvent("recreo:contact-close"));
  };

  const { name, close, dock, lines, fields, scroll } = parts();
  gsap.killTweensOf([screenEl, name, close, dock, scroll, ...lines, ...fields]);

  if (reducedMotion()) {
    finish();
    return;
  }

  if (swap) {
    closeTween = gsap
      .timeline({
        defaults: { duration: HANDOVER_OUT_S, ease: "power3.in" },
        onComplete: finish,
      })
      .to(name, { autoAlpha: 0, y: -14 }, 0)
      .to(dock, { autoAlpha: 0, y: 16 }, 0)
      .to(lines, { autoAlpha: 0, y: -18, stagger: 0.02 }, 0)
      .to(fields, { autoAlpha: 0, scale: 0.92, rotation: 5 }, 0)
      .to({}, { duration: 0.15 });
    return;
  }

  document.body.classList.remove("contact-open");
  closeTween = gsap
    .timeline({ onComplete: finish })
    .to([name, close, dock], { autoAlpha: 0, duration: 0.22, ease: "power2.in" }, 0)
    .add(curtainOut(screenEl), 0)
    .to(scroll, { y: () => -0.12 * window.innerHeight, duration: 0.8, ease: "expo.inOut" }, 0);
  homeReturn();
}
