import { SITE_TEXTS } from "./data/site-texts.js";

/**
 * The general texts edited in the panel (/admin → Textos) reach the page
 * here, before anything measures or animates them (main.js awaits this).
 * index.html keeps the defaults, so a slow or failed request changes nothing.
 *
 *   data-text="key"        textContent (multiline: line breaks become <br>)
 *   data-text-list="key"   a <ul>: one <li> per line
 *   data-text-img="key"    an <img>: src; data-text-mask="key" → --stamp-mask
 *   data-text-email="key"  mailto: links (and their text when it is the address)
 *   data-text-phone="key"  tel: links (and their text)
 */

let values = {};

export function siteText(key) {
  const v = values[key];
  return typeof v === "string" ? v : SITE_TEXTS.get(key)?.default ?? "";
}

export function siteList(key) {
  return siteText(key)
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

function setLines(el, text) {
  const parts = String(text).split("\n");
  el.replaceChildren();
  parts.forEach((part, i) => {
    if (i) el.append(document.createElement("br"));
    el.append(document.createTextNode(part));
  });
}

function apply() {
  for (const key of Object.keys(values)) {
    const def = SITE_TEXTS.get(key);
    if (!def) continue;
    const value = siteText(key);
    const q = (attr) => document.querySelectorAll(`[${attr}="${CSS.escape(key)}"]`);

    q("data-text").forEach((el) => {
      if (def.type === "multiline") setLines(el, value);
      else el.textContent = value;
      if (el.classList.contains("stamp__bio")) el.hidden = !value;
    });
    q("data-text-list").forEach((ul) => {
      ul.replaceChildren(
        ...siteList(key).map((item) => {
          const li = document.createElement("li");
          li.textContent = item;
          return li;
        })
      );
    });
    q("data-text-img").forEach((img) => {
      if (!value) return;
      /* Studio's photos may still be waiting to load (team.js) */
      if (img.hasAttribute("data-src")) img.dataset.src = value;
      else img.src = value;
      img.removeAttribute("width");
      img.removeAttribute("height");
    });
    q("data-text-mask").forEach((el) => {
      if (!value) return;
      if (el.hasAttribute("data-stamp-mask")) el.dataset.stampMask = value;
      else el.style.setProperty("--stamp-mask", `url("${value.replace(/"/g, "%22")}")`);
    });
    q("data-text-email").forEach((a) => {
      const old = (a.getAttribute("href") || "").replace(/^mailto:/, "");
      a.setAttribute("href", `mailto:${value}`);
      if (a.textContent.trim() === old) a.textContent = value;
    });
    q("data-text-phone").forEach((a) => {
      a.setAttribute("href", `tel:${value.replace(/[^\d+]/g, "")}`);
      a.textContent = value;
    });
  }
}

/** @param {{ timeoutMs?: number }} [opts] */
export async function hydrateSiteTexts({ timeoutMs = 1500 } = {}) {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch("/api/site", { headers: { Accept: "application/json" }, signal: ctrl.signal });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.values && typeof data.values === "object") {
      values = data.values;
      apply();
    }
  } catch {
    /* keep the copy in index.html */
  } finally {
    window.clearTimeout(timer);
  }
}
