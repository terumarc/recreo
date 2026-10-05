/**
 * Public posts from @recreostudios (scraped via public profile UI, saved locally).
 * Each entry = one Instagram post. Carousels use `images: []` (tile auto-cycles).
 * `aspect` = width/height of the lead frame (01.jpg) — drives portrait/landscape tiles.
 * `video` = local mp4 when the post (or a carousel slide) is a Reel / video.
 * Login wall / Graph API needed for older posts beyond the first grid page.
 */
export const INSTAGRAM_WORKS = [
  {
    id: "ig:DW8gv0giMPl",
    name: "",
    meta: "Instagram · Reel",
    type: "reel",
    aspect: 0.5641,
    url: "https://www.instagram.com/recreostudios/reel/DW8gv0giMPl/",
    images: ["/instagram/DW8gv0giMPl/01.jpg"],
    video: "/instagram/DW8gv0giMPl/01.mp4",
  },
  {
    id: "ig:DVYRHBzCQxz",
    name: "",
    meta: "Instagram · Reel",
    type: "reel",
    aspect: 0.6625,
    url: "https://www.instagram.com/recreostudios/reel/DVYRHBzCQxz/",
    images: ["/instagram/DVYRHBzCQxz/01.jpg"],
    video: "/instagram/DVYRHBzCQxz/01.mp4",
  },
  {
    id: "ig:DVJzPX3iI8h",
    name: "",
    meta: "Instagram · Reel",
    type: "reel",
    aspect: 0.5641,
    url: "https://www.instagram.com/recreostudios/reel/DVJzPX3iI8h/",
    images: ["/instagram/DVJzPX3iI8h/01.jpg"],
    video: "/instagram/DVJzPX3iI8h/01.mp4",
  },
];
