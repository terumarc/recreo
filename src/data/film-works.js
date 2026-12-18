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
 * The project page (what opens when a work is clicked) also shows, when set:
 * `caption` = the explanation of the project (blank line = new paragraph).
 * `client`, `year` = shown beside it.
 * `credits` = one "Role: Name" per line, e.g. "Direction: Marc Teruel\nDOP: …".
 * `pieces`  = the photos (and extra videos) of the work, in order:
 *             [{ image: "/works/<id>/01.jpg" }, { image: "…", caption: "…" }, …]
 *             Photos go in public/works/<id>/.
 *
 * This is the seed + offline fallback. Day-to-day editing happens in /cms,
 * which stores the live catalog in server/data/works.json.
 */
export const FILM_WORKS = [
  {
    id: "samuel-slzr-mentira",
    name: "SAMUEL SLZR FT. ISRAEL B — MENTIRA",
    meta: "Music video",
    youtube: "B7t4gc_it1M",
    aspect: 2.3472,
    client: "Samuel SLZR",
    year: "2024",
    caption:
      "«Mentira», el videoclip de Samuel SLZR con Israel B.\n\nDesde Recreo pusimos la idea creativa y la producción.",
    credits: [
      "Creative idea: Recreo",
      "Production: Recreo — Marc Teruel, Marcus de Barry, Arnau García",
      "Direction: Puig Films",
      "DOP: Oriol Catafal",
      "Executive production: Helsinki",
      "Production assistant: Llorenç Mariages",
      "Editing: Puig Films",
      "Color grading: Lluc Suárez",
      "VFX: Govinda Martínez",
      "1AC: Alexander Mengual Howes",
      "2AC: Jan Santeugini Ferre",
      "Steadicam: Pol Villà",
      "Gaffer: José Bruzual",
      "Electricians: Aleix Vila, Lucas Maffei Kerbauy, Sergi Martínez Soler, Gonzalo Giménez Delgado",
      "Styling: Sol Hernández",
      "Sound: Tidiane Diedhiou",
      "BTS: Aleix Vila",
      "Talent: Nell Caballero",
      "Drivers: Carlos Martín, Albert López",
      "Lyrics: Samuel SLZR, Israel B",
      "Mix & Rec: Lowlight",
      "Master: Slatinize",
    ].join("\n"),
  },
  {
    id: "evra-quietly-active",
    name: "EVRA — QUIETLY ACTIVE",
    meta: "Campaña",
    img: "https://i.vimeocdn.com/video/2225606981-3570afa3e383046a76b37cd6aa4880cfe1a729418ed2cb7cc676536b9287d5d9-d_1280?region=us",
    vimeo: "1246260875",
    client: "EVRA",
    year: "2026",
    caption:
      "«You know who you are», la campaña de EVRA para su línea Quietly active.\n\nLa hicimos de principio a fin: desde la idea creativa hasta la entrega, eligiendo al equipo y dirigiendo las cápsulas y el spot principal.",

    pieces: [
      { image: "/works/evra-quietly-active/01-office-grupo.jpg", aspect: 1.5004 },
      { image: "/works/evra-quietly-active/02-tenis-retrato.jpg", aspect: 0.6663 },
      { image: "/works/evra-quietly-active/03-tenis-red.jpg", aspect: 1.5009 },
      { image: "/works/evra-quietly-active/04-lookbook-ella.jpg", aspect: 0.7502 },
      { image: "/works/evra-quietly-active/05-lookbook-gris.jpg", aspect: 0.7502 },
      { image: "/works/evra-quietly-active/06-lookbook-blanco.jpg", aspect: 0.7502 },
      { image: "/works/evra-quietly-active/07-lookbook-bolsa.jpg", aspect: 0.6663 },
      { image: "/works/evra-quietly-active/08-office-fotocopiadora.jpg", aspect: 0.6663 },
      { image: "/works/evra-quietly-active/09-tenis-raqueta.jpg", aspect: 0.6663 },
      { image: "/works/evra-quietly-active/10-tenis-banco.jpg", aspect: 1.5009 },
      { image: "/works/evra-quietly-active/11-studio-trio.jpg", aspect: 0.6663 },
    ],
  },
  {
    id: "issey-miyake-black-salt",
    name: "ISSEY MIYAKE — BLACK SALT",
    meta: "Fashion film",
    img: "https://i.vimeocdn.com/video/2225607852-a47d49c343f3a654ed1b3854f193d4693c9d8f26ca1f3a2952fb34963ad489bb-d_1280?region=us",
    vimeo: "1246261583",
    aspect: 0.5624,
    client: "Issey Miyake",

    pieces: [
      { image: "/works/issey-miyake-black-salt/01.jpg", aspect: 0.7425 },
      { image: "/works/issey-miyake-black-salt/02.jpg", aspect: 0.7425 },
      { image: "/works/issey-miyake-black-salt/03.jpg", aspect: 0.7425 },
      { image: "/works/issey-miyake-black-salt/04.jpg", aspect: 0.7425 },
    ],
  },
  {
    id: "alfies-mission",
    name: "ALFIE'S MISSION",
    meta: "Direction · Campaign",
    img: "https://i.vimeocdn.com/video/2112362005-fc2d2480759c341f2860ef5efe434ce8d8fbef970f3045d3edf0dd81acc8298d-d_1280?region=us",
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
    meta: "Campaign",
    img: "https://i.vimeocdn.com/video/2073930712-1d62198a2df241548b557ba653d86f92d118e96f0d2fcf2d34f2c6b105f6ec7f-d_1280?region=us",
  },
  {
    id: "dior-homme-nick-true-love",
    name: "DIOR HOMME × NICK TRUE LOVE",
    meta: "Fashion film",
    img: "https://i.vimeocdn.com/video/2027588446-6184d3afb0eb65a33385e9643ae610d586004b5cddec4fb7f86ae192c7dea2f6-d_1280?region=us",
  },
  {
    id: "velodrome",
    name: "VELODROME",
    meta: "Direction",
    img: "https://i.vimeocdn.com/video/1927161342-2b1e9a4bebf95cb6a3eb1be5cf94e43270cc45c0fb4e1bba65707b6db7a6e15f-d_1280?region=us",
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
    meta: "Music video · Zé Gueretti",
    img: "https://i.vimeocdn.com/video/1592266152-498acfa2abc9af158507a8ed9c3c5261bdd309a1df7bec85c3971ba587a13c2c-d_1280?region=us",
  },
  {
    id: "hubert",
    name: "HUBERT",
    meta: "Short film",
    img: "https://i.vimeocdn.com/video/1784693597-1c94ab79902706a5dea2ea95c223dd33e0ca9e5787bc80f3ddc39990a291aa55-d_1280?region=us",
  },
  {
    id: "gozo",
    name: "GOZO",
    meta: "Commercial",
    img: "https://i.vimeocdn.com/video/1592481341-35ac8083a8e5035dd8451903f618ad3b404062e49426e18001772b50ba39dba8-d_1280?region=us",
  },
  {
    id: "kyoto-13",
    name: "KYOTO 13",
    meta: "Commercial",
    img: "https://i.vimeocdn.com/video/1783902974-58cec27a592169a3a5dff9eb9175e322db81f600751d05655c1f1da7aca020b7-d_1280?region=us",
  },
];

/** Default cover location for a film work. */
export function filmCoverPath(id) {
  return `/works/${id}/poster.jpg`;
}
