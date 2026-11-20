/**
 * General texts of the public site that the private panel can change
 * (/admin → Textos). Each entry is one piece of copy:
 *
 *   key      where it is used: index.html marks the element(s) with
 *            data-text="<key>" (or data-text-list / -img / -email / -phone)
 *   type     text      one line
 *            multiline line breaks are kept (a name on two lines)
 *            list      one item per line (service tags, motto verbs)
 *            image     an image address (team photos)
 *            email     an address: also updates every mailto: link
 *            phone     a phone number: also updates every tel: link
 *   default  the copy in index.html — what shows when nothing was changed
 *
 * The panel saves only the values that differ from the default
 * (server: data/site.json, read publicly from GET /api/site).
 */

/** @typedef {{ key: string, label: string, type: "text"|"multiline"|"list"|"image"|"email"|"phone", default: string, hint?: string }} SiteText */
/** @typedef {{ id: string, title: string, items: SiteText[] }} SiteTextGroup */

/** @type {SiteTextGroup[]} */
export const SITE_TEXT_GROUPS = [
  {
    id: "home",
    title: "Portada",
    items: [
      { key: "home.services", label: "Frase de arriba", type: "text", default: "We build creative solutions that drive real growth." },
      { key: "home.motto.before", label: "Lema · primera línea", type: "text", default: "We like to" },
      {
        key: "home.motto.words",
        label: "Lema · verbos que van cambiando",
        type: "list",
        hint: "Uno por línea",
        default: [
          "Play", "Misbehave", "Mess Around", "Fool Around", "Cause Trouble", "Break Rules",
          "Get Wild", "Goof Off", "Raise Hell", "Monkey Around", "Act Up", "Run Wild",
          "Make Mischief", "Go Too Far", "Cause A Scene", "Stir The Pot", "Go Rogue", "Cut Loose",
        ].join("\n"),
      },
      { key: "home.motto.after", label: "Lema · última línea", type: "text", default: "but seriously" },
      { key: "home.motto.hint", label: "Pista bajo el lema", type: "text", default: "Drag and click to see our works" },
      { key: "home.tagline", label: "Frase de abajo", type: "text", default: "Welcome to our playground." },
    ],
  },
  {
    id: "about",
    title: "Cómo trabajamos (Studio → Services)",
    items: [
      { key: "about.1.title", label: "Punto 1 · título", type: "text", default: "Ideas first" },
      { key: "about.1.text", label: "Punto 1 · texto", type: "multiline", default: "Creative direction, treatment and story come before any camera, so every project starts on solid ground." },
      { key: "about.2.title", label: "Punto 2 · título", type: "text", default: "Form follows the idea" },
      { key: "about.2.text", label: "Punto 2 · texto", type: "multiline", default: "Film, AI or both. Each project gets the process, tools and visual language it needs." },
      { key: "about.3.title", label: "Punto 3 · título", type: "text", default: "Built for speed" },
      { key: "about.3.text", label: "Punto 3 · texto", type: "multiline", default: "Lean teams and smart pipelines. We move fast without giving up craft or creative control." },
      { key: "about.4.title", label: "Punto 4 · título", type: "text", default: "Premium, without the drama" },
      { key: "about.4.text", label: "Punto 4 · texto", type: "multiline", default: "High-end work with clear scopes, transparent budgets and no inflated process." },
    ],
  },
  {
    id: "services",
    title: "Servicios (Studio → Services)",
    items: [
      { key: "services.lede", label: "Frase de entrada", type: "multiline", default: "From the first idea to the final cut. We shape the concept, shoot it and finish it, on film, with AI or both, depending on what the project needs." },
      { key: "services.1.title", label: "Servicio 1 · nombre", type: "text", default: "Video production" },
      { key: "services.1.desc", label: "Servicio 1 · texto", type: "multiline", default: "You explain the idea, we make it real. We bring your brand to life, from paper to screen." },
      { key: "services.1.tags", label: "Servicio 1 · etiquetas", type: "list", hint: "Una por línea", default: "TV advertising\nReels & social ads\nPhotoshoots\nShoot production" },
      { key: "services.2.title", label: "Servicio 2 · nombre", type: "text", default: "Full campaigns" },
      { key: "services.2.desc", label: "Servicio 2 · texto", type: "multiline", default: "No time to brainstorm? Leave it to us. Complete, multi-format campaign ideas built around your budget." },
      { key: "services.2.tags", label: "Servicio 2 · etiquetas", type: "list", hint: "Una por línea", default: "Campaign ideas\nEnd-to-end projects\nMulti-format\nShort & long-term campaigns" },
      { key: "services.3.title", label: "Servicio 3 · nombre", type: "text", default: "Brand identity" },
      { key: "services.3.desc", label: "Servicio 3 · texto", type: "multiline", default: "A new brand that needs to look like itself. We define how it looks, sounds and who it speaks to." },
      { key: "services.3.tags", label: "Servicio 3 · etiquetas", type: "list", hint: "Una por línea", default: "Visual concept\nArt direction\nMarketing\nAudience & positioning" },
      { key: "services.4.title", label: "Servicio 4 · nombre", type: "text", default: "AI content" },
      { key: "services.4.desc", label: "Servicio 4 · texto", type: "multiline", default: "Modern times, modern tools. Quality content made with AI and supervised by people who know film." },
      { key: "services.4.tags", label: "Servicio 4 · etiquetas", type: "list", hint: "Una por línea", default: "UGC\nProduct media\nStoryboards\nFully generated ads\nVFX" },
    ],
  },
  {
    id: "team",
    title: "Equipo",
    items: [
      { key: "team.1.photo", label: "Persona 1 · foto", type: "image", hint: "PNG o WebP recortado, como los sellos actuales", default: "/team/barry.webp" },
      { key: "team.1.name", label: "Persona 1 · nombre", type: "multiline", hint: "Un salto de línea parte el nombre en dos", default: "M.D.\nBarry" },
      { key: "team.1.role", label: "Persona 1 · cargo", type: "text", default: "Producer" },
      { key: "team.1.bio", label: "Persona 1 · frase", type: "text", hint: "Opcional", default: "Runs the shoot from first call to final delivery." },
      { key: "team.2.photo", label: "Persona 2 · foto", type: "image", hint: "PNG o WebP recortado, como los sellos actuales", default: "/team/teruel.webp" },
      { key: "team.2.name", label: "Persona 2 · nombre", type: "multiline", default: "M.\nTeruel" },
      { key: "team.2.role", label: "Persona 2 · cargo", type: "text", default: "Creative Dir." },
      { key: "team.2.bio", label: "Persona 2 · frase", type: "text", hint: "Opcional", default: "Shapes the idea, the look and the cut." },
      { key: "team.3.photo", label: "Persona 3 · foto", type: "image", hint: "PNG o WebP recortado, como los sellos actuales", default: "/team/garcia.webp" },
      { key: "team.3.name", label: "Persona 3 · nombre", type: "multiline", default: "A.\nGarcía" },
      { key: "team.3.role", label: "Persona 3 · cargo", type: "text", default: "Producer" },
      { key: "team.3.bio", label: "Persona 3 · frase", type: "text", hint: "Opcional", default: "Keeps crews, budgets and schedules in line." },
    ],
  },
  {
    id: "contact",
    title: "Contacto",
    items: [
      { key: "contact.email", label: "Email", type: "email", default: "hello.recreo@gmail.com" },
      { key: "contact.phone", label: "Teléfono", type: "phone", default: "+34 647233220" },
    ],
  },
];

/** @type {Map<string, SiteText>} */
export const SITE_TEXTS = new Map(
  SITE_TEXT_GROUPS.flatMap((g) => g.items).map((item) => [item.key, item])
);

export const SITE_TEXT_MAX = 5000;
