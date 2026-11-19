import { translateWork } from "./catalog-words.js";
import {
  PROJECTS as SEED_PROJECTS,
  getProjects as getSeedProjects,
  ASPECT,
  orientationFromAspect,
} from "./projects.js";

/**
 * Live works from `/api/works`, with static seed fallback (CMS + Cursor files).
 */

/** @type {object[] | null} */
let liveCatalog = null;
let hydratePromise = null;
let hydratedFromApi = false;

export { ASPECT, orientationFromAspect, SEED_PROJECTS };

export function isHydratedFromApi() {
  return hydratedFromApi;
}

export function getCatalog() {
  return liveCatalog ?? SEED_PROJECTS;
}

/**
 * @param {{ channel?: string }} [opts]
 */
export function getProjects({ channel = "all" } = {}) {
  if (!liveCatalog) return getSeedProjects({ channel });
  if (channel === "film") {
    return liveCatalog.filter(
      (p) => p.channel === "film" || (!p.channel && p.source !== "instagram")
    );
  }
  if (channel === "instagram") {
    return liveCatalog.filter(
      (p) => p.channel === "instagram" || p.source === "instagram"
    );
  }
  return liveCatalog;
}

/**
 * @param {{ timeoutMs?: number, force?: boolean }} [opts]
 */
export async function hydrateWorksFromApi({
  timeoutMs = 2500,
  force = false,
} = {}) {
  if (hydratePromise && !force) return hydratePromise;

  hydratePromise = (async () => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch("/api/works", {
        headers: { Accept: "application/json" },
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const works = Array.isArray(data.works) ? data.works : null;
      if (!works?.length) throw new Error("Empty works payload");
      /* Works written in Spanish in /cms read in English on the site */
      works.forEach((work) => translateWork(work));
      liveCatalog = works;
      hydratedFromApi = true;
      return liveCatalog;
    } catch {
      hydratedFromApi = false;
      return SEED_PROJECTS;
    } finally {
      window.clearTimeout(timer);
    }
  })();

  return hydratePromise;
}

export const PROJECTS = SEED_PROJECTS;
