import "./network.css";
import { NETWORK_ROLES, NETWORK_EXPERIENCE, NETWORK_CITIES } from "../data/network.js";
import { initFavicon } from "../favicon.js";

/**
 * /network — sign-up to the Recreo network. Builds the role chips from the
 * shared list, checks the sheet before sending, posts it to /api/network and
 * swaps the form for the person's own credit line.
 *
 * Campaign links can carry ?src=instagram (or utm_source) so the panel shows
 * which channel each sign-up came from.
 */

const body = document.body;
const form = document.querySelector("[data-network-form]");
const done = document.querySelector("[data-done]");
const statusEl = form.querySelector("[data-status]");
const sendBtn = form.querySelector("[data-send]");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IG_RE = /^@?[A-Za-z0-9._]{1,30}$|instagram\.com\/[A-Za-z0-9._]+/i;
const PHONE_RE = /^[+\d][\d\s().-]{5,29}$/;

/* ---------- Opening ---------- */

initFavicon();

const today = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
document.querySelectorAll("[data-today]").forEach((el) => (el.textContent = today));

/* The mark cycles the brand colours, like the loader (no card, no black) */
const logoMark = document.querySelector("[data-mark]");
const MARK_COLORS = ["#FF2D2D", "#3B6CFF", "#95BA5A", "#FFFFFF"];
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (logoMark && !reduced) {
  let i = 0;
  window.setInterval(() => {
    if (document.hidden) return;
    i = (i + 1) % MARK_COLORS.length;
    logoMark.style.backgroundColor = MARK_COLORS[i];
  }, 1600);
}

const ready = () => requestAnimationFrame(() => body.classList.add("is-ready"));
if (document.fonts?.ready) {
  Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 900))]).then(ready);
} else {
  ready();
}

/* ---------- Menu ---------- */

const menu = document.getElementById("net-menu");
const toggle = document.querySelector("[data-menu-toggle]");

function setMenu(open) {
  toggle.setAttribute("aria-expanded", String(open));
  toggle.textContent = open ? "Close" : "Menu";
  body.style.overflow = open ? "hidden" : "";
  if (open) {
    menu.hidden = false;
    requestAnimationFrame(() => menu.classList.add("is-open"));
    menu.querySelector("a")?.focus({ preventScroll: true });
  } else {
    menu.classList.remove("is-open");
    window.setTimeout(() => {
      if (toggle.getAttribute("aria-expanded") === "false") menu.hidden = true;
    }, 450);
  }
}

toggle.addEventListener("click", () => setMenu(toggle.getAttribute("aria-expanded") !== "true"));
menu.addEventListener("click", (e) => {
  const link = e.target.closest("a");
  if (link?.getAttribute("aria-current") === "page") {
    e.preventDefault();
    setMenu(false);
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
    setMenu(false);
    toggle.focus();
  }
});

/* ---------- Building the sheet ---------- */

function chip(type, name, value, label = value) {
  const wrap = document.createElement("label");
  wrap.className = "net-chip";
  const input = document.createElement("input");
  input.type = type;
  input.name = name;
  input.value = value;
  const span = document.createElement("span");
  span.textContent = label;
  wrap.append(input, span);
  return wrap;
}

form.querySelector('[data-roles="role"]').append(...NETWORK_ROLES.map((r) => chip("radio", "role", r)));
form.querySelector('[data-roles="also"]').append(...NETWORK_ROLES.filter((r) => r !== "Otro").map((r) => chip("checkbox", "also", r)));
form.querySelector("[data-experience]").append(...NETWORK_EXPERIENCE.map((r) => chip("radio", "experience", r)));
form.querySelector("[data-cities]").append(
  ...NETWORK_CITIES.map((c) => {
    const o = document.createElement("option");
    o.value = c;
    return o;
  })
);

/* "También haces" never offers the main role again */
function syncAlso() {
  const main = form.querySelector('input[name="role"]:checked')?.value;
  form.querySelectorAll('input[name="also"]').forEach((input) => {
    const isMain = input.value === main;
    input.disabled = isMain;
    if (isMain) input.checked = false;
  });
}
form.addEventListener("change", (e) => {
  if (e.target.name === "role") syncAlso();
  const row = e.target.closest(".net-row, .net-consent");
  if (row?.classList.contains("is-invalid")) check(row);
});

/* ---------- Checking ---------- */

function values() {
  const fd = new FormData(form);
  const travel = fd.get("travel");
  return {
    name: String(fd.get("name") || "").trim(),
    email: String(fd.get("email") || "").trim(),
    city: String(fd.get("city") || "").trim(),
    role: String(fd.get("role") || ""),
    reel: String(fd.get("reel") || "").trim(),
    also: fd.getAll("also").map(String),
    experience: String(fd.get("experience") || ""),
    instagram: String(fd.get("instagram") || "").trim(),
    phone: String(fd.get("phone") || "").trim(),
    gear: String(fd.get("gear") || "").trim(),
    travel: travel ? String(travel) : null,
    referral: String(fd.get("referral") || "").trim(),
    note: String(fd.get("note") || "").trim(),
    consent: fd.get("consent") === "on",
    website: String(fd.get("website") || ""),
    source: source(),
  };
}

function source() {
  const q = new URLSearchParams(window.location.search);
  return (q.get("src") || q.get("utm_source") || "").slice(0, 60);
}

function looksLikeUrl(s) {
  return /^(https?:\/\/)?[^\s/]+\.[^\s]{2,}/i.test(s);
}

const RULES = {
  name: (v) => v.name.length >= 2,
  email: (v) => EMAIL_RE.test(v.email),
  city: (v) => v.city.length >= 2,
  role: (v) => Boolean(v.role),
  reel: (v) => looksLikeUrl(v.reel),
  instagram: (v) => !v.instagram || IG_RE.test(v.instagram),
  phone: (v) => !v.phone || PHONE_RE.test(v.phone),
  consent: (v) => v.consent,
};

function rowFor(field) {
  return form.querySelector(`[data-err="${field}"]`)?.closest(".net-row, .net-consent");
}

function mark(field, bad) {
  const row = rowFor(field);
  if (!row) return;
  row.classList.toggle("is-invalid", bad);
  row.querySelectorAll("input, textarea").forEach((el) => {
    if (el.type !== "radio" && el.type !== "checkbox") el.setAttribute("aria-invalid", String(bad));
  });
}

function check(row) {
  const field = row.querySelector("[data-err]")?.dataset.err;
  if (field && RULES[field]) mark(field, !RULES[field](values()));
  if (statusEl.classList.contains("is-error") && !form.querySelector(".is-invalid")) say("");
}

/* A marked field clears as soon as it is fixed, while typing — not on blur,
   where the layout shift would swallow the tap on the next field */
form.addEventListener("input", (e) => {
  const row = e.target.closest?.(".net-row");
  if (row?.classList.contains("is-invalid")) check(row);
});

/* ---------- Sending ---------- */

function say(text, error = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("is-error", error);
}

function firstInvalid(fields) {
  const more = form.querySelector("[data-more]");
  for (const field of fields) {
    const row = rowFor(field);
    if (!row) continue;
    if (more.contains(row)) more.open = true;
    return row;
  }
  return null;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const v = values();
  const bad = Object.keys(RULES).filter((f) => !RULES[f](v));
  Object.keys(RULES).forEach((f) => mark(f, bad.includes(f)));
  if (bad.length) {
    say(bad.length === 1 ? "Falta un dato por revisar." : `Faltan ${bad.length} datos por revisar.`, true);
    const row = firstInvalid(bad);
    row?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    row?.querySelector("input, textarea")?.focus({ preventScroll: true });
    return;
  }

  sendBtn.disabled = true;
  say("Enviando…");
  try {
    const res = await fetch("/api/network", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(v),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) throw new Error("Demasiados envíos seguidos. Prueba de nuevo en unos minutos.");
    if (res.status === 400 && Array.isArray(data.fields)) {
      data.fields.forEach((f) => mark(f, true));
      firstInvalid(data.fields)?.scrollIntoView({ behavior: "smooth", block: "center" });
      throw new Error("Revisa los campos marcados.");
    }
    if (!res.ok || data.ok === false) throw new Error("No hemos podido guardar tus datos. Prueba de nuevo o escríbenos a hello.recreo@gmail.com.");
    showDone(v, Boolean(data.updated));
  } catch (err) {
    const offline = err instanceof TypeError;
    say(offline ? "Sin conexión. Comprueba tu red y vuelve a intentarlo." : err.message, true);
  } finally {
    sendBtn.disabled = false;
  }
});

function showDone(v, updated) {
  done.querySelector("[data-done-name]").textContent = v.name;
  done.querySelector("[data-done-role]").textContent = [v.role, ...v.also].join(" · ") + ` — ${v.city}`;
  if (updated) {
    done.querySelector("[data-done-copy]").textContent =
      "Ya estabas en la red: hemos actualizado tus datos. Gracias por tenerlos al día.";
  }
  form.hidden = true;
  done.hidden = false;
  document.getElementById("hoja").scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  done.focus({ preventScroll: true });
}

/* Pass it on: the phone's share sheet, or copy the link */
done.querySelector("[data-share]").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const url = `${window.location.origin}/network?src=referido`;
  const text = "RECREO® amplía su red de profesionales del audiovisual. Apúntate:";
  try {
    if (navigator.share) {
      await navigator.share({ title: "RECREO® amplía su red", text, url });
      return;
    }
    await navigator.clipboard.writeText(`${text} ${url}`);
    const label = btn.textContent;
    btn.textContent = "Enlace copiado";
    window.setTimeout(() => (btn.textContent = label), 2200);
  } catch {
    /* share sheet closed: nothing to do */
  }
});
