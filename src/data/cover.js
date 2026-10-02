/** Neutral cover shown while a work has no image yet (or its file is missing). */
export const COVER_PLACEHOLDER =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#161616"/></svg>'
  );

/**
 * Swap any <img> inside `root` that fails to load for the neutral placeholder,
 * so a missing cover never shows as a broken image.
 * @param {Element | null | undefined} root
 */
export function guardBrokenCovers(root) {
  if (!root || root.dataset.coverGuard) return;
  root.dataset.coverGuard = "1";
  root.addEventListener(
    "error",
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.fallback) return;
      img.dataset.fallback = "1";
      img.removeAttribute("crossorigin");
      img.src = COVER_PLACEHOLDER;
    },
    true
  );
}
