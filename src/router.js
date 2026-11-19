import { openWorkOnWheel } from "./works.js";
import { setStudioTab, studioTab } from "./team.js";
import { goTo, currentScreen } from "./go.js";
import {
  openDetail,
  closeDetail,
  currentWorkId,
  isWorkOpenable,
  nearestGridTile,
} from "./detail.js";
import { getCatalog } from "./data/works-api.js";
import { slugify } from "./data/slug.js";
import { showLost } from "./lost.js";

/**
 * Addresses — every screen and every work has its own URL, so a work can be
 * sent to someone and the browser's Back / Forward buttons do what they say.
 *
 *   /               home
 *   /works            Works
 *   /studio           Studio · Team   (/team still works, for old links)
 *   /studio/services  Studio · Services
 *   /contact          Contact
 *   /work/<slug>    a work's detail (over whichever screen it was opened from)
 *
 * The site stays one page: this module only keeps the address bar and the
 * screens in step, in both directions. Nothing else needs to know about it —
 * it listens to what the screens already announce, and opens / closes them
 * through their own functions.
 */

const BASE_TITLE = document.title;
const BRAND = "RECREO®";

/** While the screens are being moved to match the address, the address is left alone. */
let quiet = false;
let quietTimer = 0;

function hush(ms = 2200) {
  quiet = true;
  window.clearTimeout(quietTimer);
  quietTimer = window.setTimeout(() => {
    quiet = false;
  }, ms);
}

/* ---------- Works ⇄ slugs ---------- */

/** The part of a work's address after /work/. Built from its id, so renaming a work keeps its link. */
export function workSlug(id) {
  return slugify(String(id ?? ""));
}

function workBySlug(slug) {
  return getCatalog().find((p) => workSlug(p.id) === slug) ?? null;
}

function workById(id) {
  return getCatalog().find((p) => String(p.id) === String(id)) ?? null;
}

/** "ALFIE'S MISSION" → "Alfie's Mission", as the site writes names. */
function titleCase(name) {
  const raw = String(name || "").trim();
  if (!raw || raw !== raw.toUpperCase()) return raw;
  return raw
    .split(/(\s+)/)
    .map((word) =>
      /\d/.test(word) || word.length < 2 ? word : word.charAt(0) + word.slice(1).toLowerCase()
    )
    .join("");
}

/* ---------- State ⇄ address ---------- */

const screenNow = currentScreen;

const TITLES = { works: "Works", team: "Studio", contact: "Contact" };

function pathNow() {
  const work = currentWorkId();
  if (work) return `/work/${workSlug(work)}`;
  const screen = screenNow();
  if (screen === "home") return "/";
  if (screen === "team") return studioTab() === "services" ? "/studio/services" : "/studio";
  return `/${screen}`;
}

function parse(pathname) {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return { screen: "home", work: null };
  if (path === "/works") return { screen: "works", work: null };
  if (path === "/team" || path === "/studio") return { screen: "team", tab: "team", work: null };
  if (path === "/studio/services" || path === "/services") {
    return { screen: "team", tab: "services", work: null };
  }
  if (path === "/contact") return { screen: "contact", work: null };
  const match = path.match(/^\/work\/([^/]+)$/);
  if (match) return { screen: null, work: decodeURIComponent(match[1]) };
  return null;
}

function setTitle() {
  const workId = currentWorkId();
  const work = workId ? workById(workId) : null;
  if (work?.name) {
    document.title = `${titleCase(work.name)} — ${BRAND}`;
    return;
  }
  const screen = screenNow();
  if (screen === "team" && studioTab() === "services") {
    document.title = `Services — ${BRAND}`;
    return;
  }
  document.title = TITLES[screen] ? `${TITLES[screen]} — ${BRAND}` : BASE_TITLE;
}

/** Bring the address in line with what is on screen. */
function sync({ replace = false } = {}) {
  /* The 404 keeps its own title and address until it is closed (lost.js) */
  if (document.body.classList.contains("lost-open")) return;
  setTitle();
  if (quiet) return;
  const path = pathNow();
  if (path === window.location.pathname) return;
  const state = { screen: screenNow() };
  if (replace) window.history.replaceState(state, "", path);
  else window.history.pushState(state, "", path);
}

/* ---------- Address → screens ---------- */

function showWork(id, screen) {
  if (currentWorkId() === String(id)) return;
  const work = workById(id);
  if (!isWorkOpenable(work)) return;
  if (screen === "works" && openWorkOnWheel(id)) return;
  if (screenNow() !== "home") return;
  const tile = nearestGridTile(id);
  if (tile) openDetail(tile);
}

function apply(route) {
  hush();
  const wantWork = route.work ? workBySlug(route.work) : null;
  const wantId = wantWork ? String(wantWork.id) : null;
  const nowWork = currentWorkId();
  const nowScreen = screenNow();
  /* A work's address does not say which screen is under it: history remembers, else stay put */
  const screen =
    route.screen ?? (window.history.state?.screen || nowScreen);

  let wait = 0;
  if (nowWork && nowWork !== wantId) {
    closeDetail();
    wait = 1000;
  }

  if (screen !== nowScreen) {
    goTo(screen, screen === "team" ? { tab: route.tab || "team" } : {});
    wait = Math.max(wait, nowScreen === "home" || screen === "home" ? 1200 : 1900);
  } else if (screen === "team" && route.tab) {
    setStudioTab(route.tab);
  }

  if (wantId && wantId !== nowWork) {
    hush(wait + 2200);
    window.setTimeout(() => showWork(wantId, screen), wait);
  }
  setTitle();
}

/* ---------- Wiring ---------- */

export function initRouter() {
  [
    "recreo:works-open",
    "recreo:works-close",
    "recreo:team-open",
    "recreo:team-close",
    "recreo:contact-open",
    "recreo:contact-close",
    "recreo:detail-open",
    "recreo:detail-close",
  ].forEach((type) => window.addEventListener(type, () => sync()));
  /* Prev / Next inside a detail is the same place in history, on another work */
  window.addEventListener("recreo:detail-change", () => sync({ replace: true }));
  /* Team ⇄ Services is a new place too: Back returns to the other tab */
  window.addEventListener("recreo:studio-tab", () => sync());

  /* A click or a key is the visitor moving on their own: the address follows at once */
  const moved = () => {
    quiet = false;
    window.setTimeout(sync, 0);
  };
  window.addEventListener("click", moved, true);
  window.addEventListener("keyup", moved, true);

  window.addEventListener("popstate", () => {
    const route = parse(window.location.pathname);
    if (route) apply(route);
  });
}

/** Open whatever the address asks for (call once the home has arrived). */
export function startRouter() {
  const route = parse(window.location.pathname);
  if (!route || (route.work && !isWorkOpenable(workBySlug(route.work)))) {
    /* Unknown address (or a work that is not on the site any more): say so */
    showLost();
    return;
  }
  if (route.screen === "home") return;
  apply(route);
}
