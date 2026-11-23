import gsap from "gsap";

/**
 * Mask reveal: text rises into place line by line out of its own mask, and
 * pictures open from the bottom edge, instead of fading in.
 *
 * Every word is wrapped in a small mask (with room above and below, so accents
 * and descenders are never cut) and words on the same line move together, so
 * it reads as line by line while links and emphasis inside a paragraph stay as
 * they are. When the reveal is over the original markup is put back, so the
 * text reflows freely afterwards.
 */

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
const TEXT = "p, h1, h2, h3, h4, dt, dd, li, blockquote, figcaption";
const MEDIA = "img, video, iframe, picture, .case__frame";
const LINE_STAGGER = 0.08;

function wrapWords(block) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) nodes.push(walker.currentNode);
  const words = [];
  for (const node of nodes) {
    const frag = document.createDocumentFragment();
    node.nodeValue.split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) {
        frag.appendChild(document.createTextNode(part));
        return;
      }
      const mask = document.createElement("span");
      mask.className = "mw";
      const inner = document.createElement("span");
      inner.className = "mw__in";
      inner.textContent = part;
      mask.appendChild(inner);
      frag.appendChild(mask);
      words.push(inner);
    });
    node.replaceWith(frag);
  }
  return words;
}

/** Reveal everything readable or visible inside `root` (or root itself). */
export function maskReveal(root, { delay = 0 } = {}) {
  if (!root || root.dataset.masked) return;
  root.dataset.masked = "1";
  if (reduced.matches) return;

  const blocks = root.matches(TEXT) ? [root] : [...root.querySelectorAll(TEXT)];
  const leafBlocks = blocks.filter((b) => !blocks.some((o) => o !== b && b.contains(o)));
  let line = 0;
  leafBlocks.forEach((block) => {
    const original = block.innerHTML;
    const words = wrapWords(block);
    if (!words.length) return;
    /* Words that share a top share a line */
    let lastTop = null;
    const lines = [];
    words.forEach((w) => {
      const top = Math.round(w.parentElement.offsetTop);
      if (top !== lastTop) {
        lines.push([]);
        lastTop = top;
      }
      lines[lines.length - 1].push(w);
    });
    const tl = gsap.timeline({
      delay,
      onComplete: () => {
        block.innerHTML = original;
      },
    });
    lines.forEach((ws, i) => {
      gsap.set(ws, { yPercent: 110 });
      tl.to(ws, { yPercent: 0, duration: 0.9, ease: "expo.out" }, (line + i) * LINE_STAGGER);
    });
    line += lines.length;
  });

  const media = root.matches(MEDIA) ? [root] : [...root.querySelectorAll(MEDIA)];
  media
    .filter((m) => !media.some((o) => o !== m && o.contains(m)))
    .forEach((m, i) => {
      gsap.fromTo(
        m,
        { clipPath: "inset(100% 0% 0% 0%)" },
        {
          clipPath: "inset(0% 0% 0% 0%)",
          duration: 1.1,
          ease: "expo.out",
          delay: delay + i * 0.08,
          clearProps: "clipPath",
        }
      );
    });
}
