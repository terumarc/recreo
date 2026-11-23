/**
 * The home's viewfinder, under the logo: a recording counter that runs from
 * the moment the site opens (● REC HH:MM:SS:FF, 25 frames a second — RECREO
 * starts with REC), and, once the visitor starts to explore the wall, the
 * motto in small caps. The big motto opens the page; on the first drag (or
 * zoom) it shrinks into this line and leaves the wall clear
 * (patio.js sets body.motto-docked and stops dimming the slates behind it).
 */

const FPS = 25;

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
    <p class="hud__rec"><span class="hud__dot"></span><span class="hud__rec-label">Rec</span><span class="hud__tc">00:00:00:00</span></p>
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

  /* The counter */
  const tcEl = hud.querySelector(".hud__tc");
  const t0 = performance.now();
  let last = -1;
  const pad = (n) => String(n).padStart(2, "0");
  const tick = (now) => {
    if (!document.hidden) {
      const frames = Math.floor(((now - t0) / 1000) * FPS);
      if (frames !== last) {
        last = frames;
        const f = frames % FPS;
        const s = Math.floor(frames / FPS);
        tcEl.textContent = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(f)}`;
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
