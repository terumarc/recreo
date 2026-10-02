import gsap from "gsap";

/**
 * Custom cursor: instant dot + lagging ring.
 * The ring grows on links/buttons and becomes a labeled pill
 * on elements with [data-cursor="Texto"]. Disabled on touch devices.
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
  document.body.append(dot, ring);
  document.body.classList.add("has-cursor");

  gsap.set([dot, ring], { x: -100, y: -100 });

  const dotX = gsap.quickTo(dot, "x", { duration: 0.1, ease: "power2.out" });
  const dotY = gsap.quickTo(dot, "y", { duration: 0.1, ease: "power2.out" });
  const ringX = gsap.quickTo(ring, "x", { duration: 0.45, ease: "power3.out" });
  const ringY = gsap.quickTo(ring, "y", { duration: 0.45, ease: "power3.out" });

  window.addEventListener("mousemove", (e) => {
    dotX(e.clientX);
    dotY(e.clientY);
    ringX(e.clientX);
    ringY(e.clientY);
  });

  bindCursorTargets(document, { dot, ring, label });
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
