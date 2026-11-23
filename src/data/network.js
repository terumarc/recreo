/**
 * The Recreo network (/network): the professionals who sign up to work with
 * the studio. One list of roles and options, shared by the public form, the
 * API that checks what arrives, and the panel that filters it.
 */

export const NETWORK_ROLES = [
  "Dirección",
  "Producción",
  "Ayudantía de dirección",
  "Dirección de fotografía",
  "Cámara y foco",
  "Eléctrico / gaffer",
  "Dirección de arte",
  "Vestuario / estilismo",
  "Maquillaje y peluquería",
  "Sonido directo",
  "Montaje",
  "Color",
  "Motion / VFX",
  "Música y diseño sonoro",
  "Foto fija",
  "Guion",
  "Otro",
];

export const NETWORK_EXPERIENCE = ["Menos de 2 años", "2 a 5 años", "5 a 10 años", "Más de 10 años"];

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
