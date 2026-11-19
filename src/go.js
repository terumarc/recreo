import { openWorks, closeWorks, isWorksOpen } from "./works.js";
import { openTeam, closeTeam, isTeamOpen, setStudioTab } from "./team.js";
import { openContactScreen, closeContactScreen, isContactOpen } from "./contact.js";

/**
 * One way to move between screens, for the menu, the router and every link
 * that opens a screen. Screen → screen hands over without going through home
 * (no curtain, the black stays: see screens.js).
 *
 *   goTo("works") · goTo("team", { tab: "services" }) · goTo("contact") · goTo("home")
 */
const SCREENS = {
  works: { open: openWorks, close: closeWorks, isOpen: isWorksOpen },
  team: { open: openTeam, close: closeTeam, isOpen: isTeamOpen },
  contact: { open: openContactScreen, close: closeContactScreen, isOpen: isContactOpen },
};

/** "works" | "team" | "contact" | "home" */
export function currentScreen() {
  for (const [name, screen] of Object.entries(SCREENS)) {
    if (screen.isOpen()) return name;
  }
  return "home";
}

/**
 * @param {"works" | "team" | "contact" | "home"} name
 * @param {{ tab?: "team" | "services" }} [opts] Studio only: which tab to show
 */
export function goTo(name, opts = {}) {
  const now = currentScreen();
  if (now === name) {
    if (name === "team" && opts.tab) setStudioTab(opts.tab);
    return;
  }
  const swap = now !== "home" && name !== "home";
  if (now !== "home") SCREENS[now].close({ swap });
  if (name !== "home") SCREENS[name].open({ swap, ...opts });
}
