/**
 * Film works — Recreo's own, self-hosted content.
 *
 * `id`    = slug, also the folder under public/works/.
 * `img`   = cover image. Defaults to /works/<id>/poster.jpg.
 *           The addresses below are the works' original thumbnails. They are
 *           only the seed: on start the API copies each one into its own
 *           storage and re-points the live catalog at the copy (see
 *           server/lib/migrate.js), so the published site serves its own files.
 * `video` = self-hosted mp4/webm. Empty until the file is uploaded from /cms
 *           (or dropped at public/works/<id>/video.mp4 and referenced here).
 * `vimeo` = the film on Vimeo (link or number), played in the detail when the
 *           work has no `video` file. Defaults to VIMEO_SEED in ./vimeo.js.
 *
 * This is the seed + offline fallback. Day-to-day editing happens in /cms,
 * which stores the live catalog in server/data/works.json.
 */
export const FILM_WORKS = [
  {
    id: "alfies-mission",
    name: "ALFIE'S MISSION",
    meta: "Dirección · Campaña",
    img: "https://i.vimeocdn.com/video/2112362005-fc2d2480759c341f2860ef5efe434ce8d8fbef970f3045d3edf0dd81acc8298d-d_1280?region=us",
  },
  {
    id: "nauta",
    name: "NAUTA",
    meta: "Dirección",
    img: "https://i.vimeocdn.com/video/2103401381-45bf8654c1801266699b4edb14a24820e15b9a0d06327300c50c72c94432010b-d_1280?region=us",
  },
  {
    id: "lottusse-navidad",
    name: "LOTTUSSE NAVIDAD",
    meta: "Comercial",
    img: "https://i.vimeocdn.com/video/2103400298-97dbb60fa059d55d8b4d457ddeb63509495caf9adfe76b1d22e240be08552b59-d_1280?region=us",
  },
  {
    id: "dior-beauty-nuria-oliu",
    name: "DIOR BEAUTY × NURIA OLIU",
    meta: "Fashion film",
    img: "https://i.vimeocdn.com/video/2073933369-8291e8fbe6a532d6f1e4a0c174b7c95e9ef0fc7f107a39ba242036042854de1c-d_1280?region=us",
  },
  {
    id: "alfies-mission-el-pueblo",
    name: "ALFIE'S MISSION: EL PUEBLO",
    meta: "Campaña",
    img: "https://i.vimeocdn.com/video/2073930712-1d62198a2df241548b557ba653d86f92d118e96f0d2fcf2d34f2c6b105f6ec7f-d_1280?region=us",
  },
  {
    id: "dior-homme-nick-true-love",
    name: "DIOR HOMME × NICK TRUE LOVE",
    meta: "Fashion film",
    img: "https://i.vimeocdn.com/video/2027588446-6184d3afb0eb65a33385e9643ae610d586004b5cddec4fb7f86ae192c7dea2f6-d_1280?region=us",
  },
  {
    id: "kings-league-cupra",
    name: "KINGS LEAGUE × CUPRA",
    meta: "Comercial",
    img: "https://i.vimeocdn.com/video/1991002836-ca5fa8d97e6d310126f93cee30b566fad60799fefa518a27b31ce412722a38e1-d_1280?region=us",
  },
  {
    id: "velodrome",
    name: "VELODROME",
    meta: "Dirección",
    img: "https://i.vimeocdn.com/video/1927161342-2b1e9a4bebf95cb6a3eb1be5cf94e43270cc45c0fb4e1bba65707b6db7a6e15f-d_1280?region=us",
  },
  {
    id: "rendermaster-4k",
    name: "RENDERMASTER 4K",
    meta: "3D · Motion",
    img: "https://i.vimeocdn.com/video/1840927576-e08ede40c2f2296cb5ede92f4c47b9513a8bc44745888e742f4c6f595896060d-d_1280?region=us",
  },
  {
    id: "discover-must",
    name: "DISCOVER MUST",
    meta: "Documental · Serie",
    img: "https://i.vimeocdn.com/video/1592482731-066808352bcb7a3cd3c4300a8e3c700b078c8226d50f312f1c05ceddd8b0ae55-d_1280?region=us",
  },
  {
    id: "kyoto-13-youth",
    name: "KYOTO 13 — YOUTH",
    meta: "Fashion film",
    img: "https://i.vimeocdn.com/video/1592268543-404b7d18fd0aeac5aa972f2510d654e25c79a1ebcf68e9bf56aef2e002a7307d-d_1280?region=us",
  },
  {
    id: "mejor-k-ayer",
    name: "MEJOR K AYER",
    meta: "Videoclip · Zé Gueretti",
    img: "https://i.vimeocdn.com/video/1592266152-498acfa2abc9af158507a8ed9c3c5261bdd309a1df7bec85c3971ba587a13c2c-d_1280?region=us",
  },
  {
    id: "hubert",
    name: "HUBERT",
    meta: "Cortometraje",
    img: "https://i.vimeocdn.com/video/1784693597-1c94ab79902706a5dea2ea95c223dd33e0ca9e5787bc80f3ddc39990a291aa55-d_1280?region=us",
  },
  {
    id: "gozo",
    name: "GOZO",
    meta: "Comercial",
    img: "https://i.vimeocdn.com/video/1592481341-35ac8083a8e5035dd8451903f618ad3b404062e49426e18001772b50ba39dba8-d_1280?region=us",
  },
  {
    id: "kyoto-13",
    name: "KYOTO 13",
    meta: "Comercial",
    img: "https://i.vimeocdn.com/video/1783902974-58cec27a592169a3a5dff9eb9175e322db81f600751d05655c1f1da7aca020b7-d_1280?region=us",
  },
];

/** Default cover location for a film work. */
export function filmCoverPath(id) {
  return `/works/${id}/poster.jpg`;
}
