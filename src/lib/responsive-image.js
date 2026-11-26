/**
 * Responsive copies of the local campaign photos (scripts/optimize-images.py).
 * For a photo the script processed, gives a WebP srcset and a tiny inline
 * placeholder; any other address (Vimeo, Blob uploads) comes back as is.
 */
import VARIANTS from "../data/image-variants.json";

export function imageVariants(src) {
  if (!src) return null;
  let key = src.split("?")[0];
  /* An absolute address on this site (read back from an <img>) counts too */
  if (typeof location !== "undefined" && key.startsWith(location.origin)) {
    key = key.slice(location.origin.length);
  }
  return VARIANTS[key] || null;
}

/** srcset string, or "" when the photo has no copies */
export function srcsetFor(src) {
  const v = imageVariants(src);
  return v ? v.srcset.map(([path, w]) => `${path} ${w}w`).join(", ") : "";
}

/** The copy closest to `width` px (for places that take a single src) */
export function sizedSrc(src, width) {
  const v = imageVariants(src);
  if (!v) return src;
  const fit = v.srcset.find(([, w]) => w >= width) || v.srcset[v.srcset.length - 1];
  return fit[0];
}

/**
 * Wraps a filled <img> in a <picture> with an AVIF source (about half the
 * WebP weight) when the photo has copies; returns what to append. The
 * <picture> is display: contents, so the <img> lays out as before.
 */
export function responsivePicture(img, src, sizes) {
  applyResponsive(img, src, sizes);
  const v = imageVariants(src);
  if (!v?.avif) return img;
  const pic = document.createElement("picture");
  pic.style.display = "contents";
  const source = document.createElement("source");
  source.type = "image/avif";
  source.sizes = sizes;
  source.srcset = v.avif.map(([path, w]) => `${path} ${w}w`).join(", ");
  pic.append(source, img);
  return pic;
}

/** Fills an <img>: srcset + sizes, its natural size, and the blurred placeholder behind it */
export function applyResponsive(img, src, sizes) {
  const v = imageVariants(src);
  if (v) {
    img.srcset = srcsetFor(src);
    img.sizes = sizes;
    img.width = v.w;
    img.height = v.h;
    img.style.backgroundImage = `url("${v.lqip}")`;
    img.style.backgroundSize = "cover";
    img.addEventListener("load", () => (img.style.backgroundImage = ""), { once: true });
  }
  img.src = v ? sizedSrc(src, 1280) : src;
}
