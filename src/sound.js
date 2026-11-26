/**
 * Optional sound for the home. Off when the visitor arrives; a small toggle
 * at the bottom turns it on (remembered on this device). Everything is made
 * in the browser with Web Audio, so there are no files to load:
 *   click()  a soft, short click as the cursor reaches a new piece
 *   tick()   the faint rattle of the split-flap motto, kept sparse
 */

const KEY = "recreo:sound";
let on = false;
let ctx = null;
let noise = null;
let lastTick = 0;

function readSaved() {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

function save() {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private mode: the choice lasts for this visit only */
  }
}

function audio() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  /* A short buffer of white noise, reused by every click */
  const len = Math.round(ctx.sampleRate * 0.05);
  noise = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return ctx;
}

/** A filtered noise burst: `freq` sets the colour, `gain` the level, `dur` in s */
function burst(freq, gain, dur, q = 1.2) {
  const ac = audio();
  if (!ac || ac.state !== "running") return;
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noise;
  const band = ac.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = freq;
  band.Q.value = q;
  const amp = ac.createGain();
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.002);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(band).connect(amp).connect(ac.destination);
  src.start(t);
  src.stop(t + dur + 0.02);
}

/* Over an open work its film has the sound; the home keeps quiet */
const quiet = () => !on || document.body.classList.contains("detail-open");

/** The visitor's one sound choice, shared by the home and the films */
export function isSoundOn() {
  return on;
}

let renderToggle = () => {};

export function setSound(value) {
  if (on === Boolean(value)) return;
  on = Boolean(value);
  save();
  renderToggle();
}

export function click() {
  if (quiet()) return;
  burst(2400 + Math.random() * 500, 0.16, 0.035, 1.6);
}

export function tick() {
  if (quiet()) return;
  const now = performance.now();
  /* A board of thirty letters must not become a buzz */
  if (now - lastTick < 34) return;
  lastTick = now;
  burst(3800 + Math.random() * 1600, 0.05, 0.018, 2.2);
}

export function initSound() {
  const corners = document.querySelector(".corners");
  if (!corners || corners.querySelector(".sound-toggle")) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "sound-toggle";
  corners.appendChild(btn);

  const render = () => {
    btn.setAttribute("aria-pressed", String(on));
    btn.innerHTML = `<span class="sound-toggle__label">Sound</span> <span class="sound-toggle__state">${on ? "On" : "Off"}</span>`;
    btn.classList.toggle("is-on", on);
  };
  renderToggle = render;

  btn.addEventListener("click", () => {
    on = !on;
    save();
    render();
    const ac = audio();
    if (on && ac?.state === "suspended") ac.resume().then(() => click());
    else click();
  });

  /* A choice made on an earlier visit: browsers only let sound start after a
     tap or a key, so it waits for the first one */
  if (readSaved()) {
    on = true;
    const wake = () => {
      audio()?.resume();
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
  }
  render();
}
