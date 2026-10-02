/**
 * Film works — Recreo's own, self-hosted content.
 *
 * `id`    = slug, also the folder under public/works/.
 * `img`   = cover image. Defaults to /works/<id>/poster.jpg.
 * `video` = self-hosted mp4/webm. Empty until the file is uploaded from /cms
 *           (or dropped at public/works/<id>/video.mp4 and referenced here).
 *
 * This is the seed + offline fallback. Day-to-day editing happens in /cms,
 * which stores the live catalog in server/data/works.json.
 */
export const FILM_WORKS = [
  { id: "alfies-mission", name: "ALFIE'S MISSION", meta: "Dirección · Campaña" },
  { id: "nauta", name: "NAUTA", meta: "Dirección" },
  { id: "lottusse-navidad", name: "LOTTUSSE NAVIDAD", meta: "Comercial" },
  { id: "dior-beauty-nuria-oliu", name: "DIOR BEAUTY × NURIA OLIU", meta: "Fashion film" },
  { id: "alfies-mission-el-pueblo", name: "ALFIE'S MISSION: EL PUEBLO", meta: "Campaña" },
  { id: "dior-homme-nick-true-love", name: "DIOR HOMME × NICK TRUE LOVE", meta: "Fashion film" },
  { id: "kings-league-cupra", name: "KINGS LEAGUE × CUPRA", meta: "Comercial" },
  { id: "velodrome", name: "VELODROME", meta: "Dirección" },
  { id: "rendermaster-4k", name: "RENDERMASTER 4K", meta: "3D · Motion" },
  { id: "discover-must", name: "DISCOVER MUST", meta: "Documental · Serie" },
  { id: "kyoto-13-youth", name: "KYOTO 13 — YOUTH", meta: "Fashion film" },
  { id: "mejor-k-ayer", name: "MEJOR K AYER", meta: "Videoclip · Zé Gueretti" },
  { id: "hubert", name: "HUBERT", meta: "Cortometraje" },
  { id: "gozo", name: "GOZO", meta: "Comercial" },
  { id: "kyoto-13", name: "KYOTO 13", meta: "Comercial" },
];

/** Default cover location for a film work. */
export function filmCoverPath(id) {
  return `/works/${id}/poster.jpg`;
}
