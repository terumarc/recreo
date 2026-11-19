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
      { key: "home.motto.after", label: "Lema · última línea", type: "text", default: "(but seriously)" },
      { key: "home.motto.hint", label: "Pista bajo el lema", type: "text", default: "(Drag and click to see our works)" },
      { key: "home.tagline", label: "Frase de abajo", type: "text", default: "Welcome to our playground." },
    ],
  },
  {
    id: "about",
    title: "Sobre nosotros",
    items: [
      { key: "about.title1", label: "Título · primera palabra", type: "text", default: "Why" },
      { key: "about.title2", label: "Título · segunda palabra", type: "text", default: "Recreo?" },
      { key: "about.1.title", label: "Punto 1 · título", type: "text", default: "Ideas First" },
      { key: "about.1.text", label: "Punto 1 · texto", type: "multiline", default: "We develop and shape ideas into clear, visual concepts. From creative direction to treatment and storytelling, we make sure every project starts with a strong foundation." },
      { key: "about.2.title", label: "Punto 2 · título", type: "text", default: "Form Follows the Idea" },
      { key: "about.2.text", label: "Punto 2 · texto", type: "multiline", default: "We work across film, AI or both, depending on what the project needs. Each production defines its own process, tools and visual language." },
      { key: "about.3.title", label: "Punto 3 · título", type: "text", default: "Built for Speed" },
      { key: "about.3.text", label: "Punto 3 · texto", type: "multiline", default: "Efficient workflows, flexible teams and smart pipelines. We move fast without compromising craft or creative control." },
      { key: "about.4.title", label: "Punto 4 · título", type: "text", default: "Premium Without the Drama" },
      { key: "about.4.text", label: "Punto 4 · texto", type: "multiline", default: "We deliver high-end visuals with clarity and control. Clear scopes, transparent budgets and focused execution, no unnecessary steps, no inflated processes." },
    ],
  },
  {
    id: "services",
    title: "Servicios",
    items: [
      { key: "services.1.title", label: "Servicio 1 · nombre", type: "text", default: "Video Production" },
      { key: "services.1.desc", label: "Servicio 1 · texto", type: "multiline", default: "You explain the idea, we make it a reality. We bring your brand identity to life, from paper to screen." },
      { key: "services.1.tags", label: "Servicio 1 · etiquetas", type: "list", hint: "Una por línea", default: "TV advertising\nReel advertising\nPhotoshoots\nShooting organitzation" },
      { key: "services.2.title", label: "Servicio 2 · nombre", type: "text", default: "Full Campaign" },
      { key: "services.2.desc", label: "Servicio 2 · texto", type: "multiline", default: "No time to brainstorm? Leave it to us. Complete, multi-format campaign ideas tailored to your budget." },
      { key: "services.2.tags", label: "Servicio 2 · etiquetas", type: "list", hint: "Una por línea", default: "Campaign ideas\nEnd-to-end projects\nMulti-format\nShort/long term campaings" },
      { key: "services.3.title", label: "Servicio 3 · nombre", type: "text", default: "Brand Identity" },
      { key: "services.3.desc", label: "Servicio 3 · texto", type: "multiline", default: "Just spawned as a brand and you need to identify yourself, we are here for you." },
      { key: "services.3.tags", label: "Servicio 3 · etiquetas", type: "list", hint: "Una por línea", default: "Visual concept\nAesthetic decisions\nMarketing\nTarget projection" },
      { key: "services.4.title", label: "Servicio 4 · nombre", type: "text", default: "Ai Content" },
      { key: "services.4.desc", label: "Servicio 4 · texto", type: "multiline", default: "Modern times require modern solutions. Contact us to create quality AI-supervised content." },
      { key: "services.4.tags", label: "Servicio 4 · etiquetas", type: "list", hint: "Una por línea", default: "User generated content\nProduct media\nStoryboard\nFull generated advertising\nVFX" },
    ],
  },
  {
    id: "team",
    title: "Equipo",
    items: [
      { key: "team.1.photo", label: "Persona 1 · foto", type: "image", hint: "PNG recortado, como los sellos actuales", default: "/team/barry.png" },
      { key: "team.1.name", label: "Persona 1 · nombre", type: "multiline", hint: "Un salto de línea parte el nombre en dos", default: "M.D.\nBarry" },
      { key: "team.1.role", label: "Persona 1 · cargo", type: "text", default: "Producer" },
      { key: "team.1.bio", label: "Persona 1 · frase", type: "text", hint: "Opcional", default: "" },
      { key: "team.2.photo", label: "Persona 2 · foto", type: "image", hint: "PNG recortado, como los sellos actuales", default: "/team/teruel.png" },
      { key: "team.2.name", label: "Persona 2 · nombre", type: "multiline", default: "M.\nTeruel" },
      { key: "team.2.role", label: "Persona 2 · cargo", type: "text", default: "Creative Dir." },
      { key: "team.2.bio", label: "Persona 2 · frase", type: "text", hint: "Opcional", default: "" },
      { key: "team.3.photo", label: "Persona 3 · foto", type: "image", hint: "PNG recortado, como los sellos actuales", default: "/team/garcia.png" },
      { key: "team.3.name", label: "Persona 3 · nombre", type: "multiline", default: "A.\nGarcía" },
      { key: "team.3.role", label: "Persona 3 · cargo", type: "text", default: "Producer" },
      { key: "team.3.bio", label: "Persona 3 · frase", type: "text", hint: "Opcional", default: "" },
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
