import gsap from "gsap";

/** The caption that rides next to the cursor (see setCursorCaption). */
let captionEl = null;
let captionName = null;
let captionMeta = null;
let ringEl = null;

/**
 * Custom cursor: one small inverting point (the "ring" element) that follows
 * the pointer closely, grows on links/buttons and becomes a labeled pill on
 * elements with [data-cursor="Texto"]. Over a piece of the home grid a
 * caption with the work's name rides next to it (setCursorCaption).
 * Disabled on touch devices.
 */
export function initCursor() {
  if (!window.matchMedia("(pointer: fine)").matches) return;

  const dot = document.createElement("div");
  dot.className = "cursor-dot";
  const ring = document.createElement("div");
  ring.className = "cursor-ring";
  const label = document.createElement("span");
  label.className = "cursor-ring__label";
  ring.appendChild(label);
  const caption = document.createElement("div");
  caption.className = "cursor-caption";
  caption.setAttribute("aria-hidden", "true");
  /* The outer box is moved by GSAP (which resets `translate` / `scale` on what it
     moves); the tag inside carries the offset from the ring and the fade */
  caption.innerHTML =
    '<div class="cursor-caption__tag"><span class="cursor-caption__line"><span class="cursor-caption__name"></span></span><span class="cursor-caption__line"><span class="cursor-caption__meta"></span></span></div>';
  document.body.append(dot, ring, caption);
  document.body.classList.add("has-cursor");
  captionEl = caption;
  captionName = caption.querySelector(".cursor-caption__name");
  captionMeta = caption.querySelector(".cursor-caption__meta");
  ringEl = ring;

  gsap.set([dot, ring, caption], { x: -100, y: -100 });

  const dotX = gsap.quickTo(dot, "x", { duration: 0.1, ease: "power2.out" });
  const dotY = gsap.quickTo(dot, "y", { duration: 0.1, ease: "power2.out" });
  const ringX = gsap.quickTo(ring, "x", { duration: 0.14, ease: "power3.out" });
  const ringY = gsap.quickTo(ring, "y", { duration: 0.14, ease: "power3.out" });

  const capX = gsap.quickTo(caption, "x", { duration: 0.3, ease: "power3.out" });
  const capY = gsap.quickTo(caption, "y", { duration: 0.3, ease: "power3.out" });

  window.addEventListener("mousemove", (e) => {
    dotX(e.clientX);
    dotY(e.clientY);
    ringX(e.clientX);
    ringY(e.clientY);
    capX(e.clientX);
    capY(e.clientY);
    /* Near the right edge the caption goes to the other side of the ring */
    caption.classList.toggle("cursor-caption--left", e.clientX > window.innerWidth - 400);
  });

  window.addEventListener("mousedown", () => ring.classList.add("cursor-ring--press"));
  window.addEventListener("mouseup", () => ring.classList.remove("cursor-ring--press"));
  /* Off the window, the mark goes too */
  document.documentElement.addEventListener("mouseleave", () => gsap.to(ring, { autoAlpha: 0, duration: 0.2 }));
  document.documentElement.addEventListener("mouseenter", () => gsap.to(ring, { autoAlpha: 1, duration: 0.2 }));

  bindCursorTargets(document, { dot, ring, label });
}

/**
 * Show a work's name (and what it is) next to the cursor, or hide it with
 * `null`. No-op on touch devices, where there is no cursor.
 * @param {{ name?: string, meta?: string } | null} work
 */
export function setCursorCaption(work) {
  if (!captionEl) return;
  const name = work?.name?.trim() || "";
  if (!name) {
    captionEl.classList.remove("is-on");
    ringEl?.classList.remove("cursor-ring--work");
    return;
  }
  captionName.textContent = name;
  captionMeta.textContent = work.meta?.trim() || "";
  captionEl.classList.add("is-on");
  ringEl?.classList.add("cursor-ring--work");
}

/** Bind cursor pill/hover on dynamically added elements. */
export function bindCursorTargets(root, cursor = null) {
  if (!window.matchMedia("(pointer: fine)").matches) return;

  const dot = cursor?.dot ?? document.querySelector(".cursor-dot");
  const ring = cursor?.ring ?? document.querySelector(".cursor-ring");
  const label = cursor?.label ?? document.querySelector(".cursor-ring__label");
  if (!dot || !ring || !label) return;

  root.querySelectorAll("[data-cursor]").forEach((el) => {
    if (el.dataset.cursorBound) return;
    el.dataset.cursorBound = "1";
    el.addEventListener("mouseenter", () => {
      if (!label) return;
      label.textContent = el.dataset.cursor;
      ring.classList.add("cursor-ring--label");
      gsap.to(dot, { autoAlpha: 0, duration: 0.2 });
    });
    el.addEventListener("mouseleave", () => {
      ring.classList.remove("cursor-ring--label");
      gsap.to(dot, { autoAlpha: 1, duration: 0.2 });
    });
  });

  root.querySelectorAll("a:not([data-cursor]), button").forEach((el) => {
    if (el.dataset.hoverBound) return;
    el.dataset.hoverBound = "1";
    el.addEventListener("mouseenter", () => ring.classList.add("cursor-ring--hover"));
    el.addEventListener("mouseleave", () => ring.classList.remove("cursor-ring--hover"));
  });
}
