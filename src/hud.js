/**
 * The docked motto, under the logo. The big motto opens the page; once the
 * visitor starts to explore the wall (first drag, zoom or opened work) it
 * steps up here in small caps, brackets and rolling verb included, and leaves
 * the wall clear (patio.js sets body.motto-docked and stops dimming the
 * pieces behind it).
 */

let started = false;

export function initHud() {
  if (started) return;
  const corners = document.querySelector(".corners");
  if (!corners) return;
  started = true;

  const hud = document.createElement("div");
  hud.className = "hud";
  hud.setAttribute("aria-hidden", "true");
  hud.innerHTML = `
    <p class="hud__motto">
      <span class="hud__before"></span>
      <span class="hud__bracket">[</span><span class="hud__verb"><span class="hud__word"></span></span><span class="hud__bracket">]</span>
      <span class="hud__after"></span>
    </p>`;
  corners.appendChild(hud);

  /* The words come from the big motto (they can be changed in the panel) */
  const lineText = (sel, fallback) =>
    document.querySelector(sel)?.textContent?.trim() || fallback;
  hud.querySelector(".hud__before").textContent = lineText('[data-text="home.motto.before"]', "We like to");
  hud.querySelector(".hud__after").textContent = lineText('[data-text="home.motto.after"]', "but seriously");
  const wordEl = hud.querySelector(".hud__word");
  wordEl.textContent = lineText(".corners__motto-word", "Play");

  /* The verb follows the big motto's: a short roll out of its mask */
  window.addEventListener("recreo:motto-word", (e) => {
    const text = e.detail?.text;
    if (!text || text === wordEl.textContent) return;
    wordEl.classList.remove("is-rolling");
    void wordEl.offsetWidth;
    wordEl.textContent = text;
    wordEl.classList.add("is-rolling");
  });
}
