/** Shared Recreo friends palette — favicon, loader */
export const BRAND_COLORS = [
  "#FF2D2D", // red
  "#3B6CFF", // blue
  "#262A29", // black
  "#95BA5A", // lime
];

/**
 * Top-left Recreo® wordmark — the brand palette + white, without the black:
 * the wordmark only ever sits on the black home, where black made it vanish
 * for one beat of every cycle.
 */
export const WORDMARK_COLORS = [
  "#FF2D2D", // red
  "#3B6CFF", // blue
  "#95BA5A", // lime
  "#FFFFFF", // white
];

export function brandColorAt(index) {
  const n = BRAND_COLORS.length;
  return BRAND_COLORS[((index % n) + n) % n];
}
