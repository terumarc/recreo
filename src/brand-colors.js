/** Shared Recreo friends palette — favicon, loader */
export const BRAND_COLORS = [
  "#FF2D2D", // red
  "#3B6CFF", // blue
  "#262A29", // black
  "#95BA5A", // lime
];

/** Top-left Recreo® wordmark — brand palette + white */
export const WORDMARK_COLORS = [
  ...BRAND_COLORS,
  "#FFFFFF", // white
];

export function brandColorAt(index) {
  const n = BRAND_COLORS.length;
  return BRAND_COLORS[((index % n) + n) % n];
}
