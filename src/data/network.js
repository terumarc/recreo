/**
 * The Recreo network (/network): the professionals who sign up to work with
 * the studio. One list of roles and options, shared by the public form, the
 * API that checks what arrives, and the panel that filters it.
 */

export const NETWORK_ROLES = [
  "Director",
  "Producer",
  "Assistant director",
  "Cinematographer",
  "Camera and focus",
  "Gaffer / electric",
  "Art director",
  "Wardrobe / styling",
  "Hair and make-up",
  "Location sound",
  "Editor",
  "Colourist",
  "Motion / VFX",
  "Music and sound design",
  "Stills photographer",
  "Writer",
  "Other",
];

export const NETWORK_EXPERIENCE = ["Under 2 years", "2 to 5 years", "5 to 10 years", "Over 10 years"];

/** Spanish cities offered as suggestions; any other city can be typed. */
export const NETWORK_CITIES = [
  "Madrid",
  "Barcelona",
  "Valencia",
  "Sevilla",
  "Málaga",
  "Bilbao",
  "Zaragoza",
  "Palma",
  "Las Palmas",
  "Santa Cruz de Tenerife",
  "Alicante",
  "Valladolid",
  "Vigo",
  "A Coruña",
  "Granada",
  "San Sebastián",
  "Murcia",
  "Córdoba",
  "Pamplona",
  "Santander",
  "Oviedo",
  "Gijón",
];

/** Bumped when the consent text on the form changes, so each sign-up records which one it accepted. */
export const NETWORK_CONSENT_VERSION = "2026-11-23";
