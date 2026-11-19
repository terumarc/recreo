/**
 * The catalog in English. The site is in English but works were written in
 * /cms in Spanish: category lines ("Campaña · Moda") and credit roles
 * ("Dirección: …") are swapped word by word when they match exactly.
 * Used by the one-off catalog edit (server/lib/migrate.js) and by the page
 * itself when it loads the catalog (works-api.js), so the site reads in
 * English wherever the API runs.
 */

export const CATALOG_WORDS = {
  "Dirección": "Direction",
  "Dirección de arte": "Art direction",
  "Dirección de fotografía": "DOP",
  "Campaña": "Campaign",
  "Comercial": "Commercial",
  "Cortometraje": "Short film",
  "Videoclip": "Music video",
  "Producción": "Production",
  "Productora": "Production company",
  "Postproducción": "Post-production",
  "Fotografía": "Photography",
  "Montaje": "Editing",
  "Edición": "Editing",
  "Guion": "Script",
  "Música": "Music",
  "Sonido": "Sound",
  "Etalonaje": "Color grading",
  "Color": "Color grading",
  "Cliente": "Client",
  "Agencia": "Agency",
  "Estilismo": "Styling",
  "Maquillaje": "Make-up",
  "Casting": "Casting",
};

/** Swap the parts of a category line / the roles of a credits block that match exactly. */
export function translateWork(work, words = CATALOG_WORDS) {
  const pick = (text) => words[text] ?? words[Object.keys(words).find((k) => k.toLowerCase() === text.toLowerCase())] ?? text;
  let changed = false;
  if (typeof work.meta === "string" && work.meta) {
    const meta = work.meta
      .split(" · ")
      .map((part) => pick(part.trim()))
      .join(" · ");
    if (meta !== work.meta) {
      work.meta = meta;
      changed = true;
    }
  }
  if (typeof work.credits === "string" && work.credits) {
    const credits = work.credits
      .split(/\r?\n/)
      .map((line) => {
        const cut = line.indexOf(":");
        if (cut <= 0) return line;
        const role = line.slice(0, cut).trim();
        const next = pick(role);
        return next === role ? line : `${next}${line.slice(cut)}`;
      })
      .join("\n");
    if (credits !== work.credits) {
      work.credits = credits;
      changed = true;
    }
  }
  return changed;
}
