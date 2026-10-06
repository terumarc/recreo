/**
 * Bento layout for a work's further pieces (videos, photos, GIFs) — the mosaic
 * under the main film on wide screens.
 *
 * Nothing is cropped: every piece keeps its own shape. Pieces are set in rows
 * that fill the width edge to edge, each row as tall as it needs to be; where
 * two wide photos follow another piece they are stacked beside it, which is
 * what gives the mosaic its big-and-small rhythm:
 *
 *   ┌───────────────┬───────┐      ┌─────┬─────┬─────┐
 *   │               │   b   │      │     │     │     │
 *   │       a       ├───────┤      │  d  │  e  │  f  │
 *   │               │   c   │      │     │     │     │
 *   └───────────────┴───────┘      └─────┴─────┴─────┘
 *
 * Pure geometry: it is given shapes and a width, and answers with boxes.
 */

/** A photo this wide (width / height) can be one of a stacked pair. */
const STACKABLE_FROM = 1.2;
/** A row is full once its pieces' shapes add up to this (width / height of the row);
 *  rows alternate between the two, so they are not all the same height. */
const ROW_FULL = [2.3, 3.0];
/** …or once it holds this many blocks, whatever their shapes. */
const ROW_MAX_BLOCKS = 4;
/** …and sooner when it holds a stacked pair. */
const ROW_FULL_WITH_STACK = 2.2;
/** A last row narrower than this (shapes added up) does not stand alone. */
const ORPHAN_BELOW = 1.0;

/**
 * @param {{ aspect: number, video?: boolean }[]} items  in the order they are shown
 * @param {number} width  width of the mosaic (px)
 * @param {{ gap?: number, maxRowHeight?: number }} [opts]
 * @returns {{ boxes: { left: number, top: number, width: number, height: number }[], height: number }}
 *   one box per item, same order
 */
export function layoutBento(items, width, { gap = 10, maxRowHeight = Infinity } = {}) {
  const boxes = items.map(() => ({ left: 0, top: 0, width: 0, height: 0 }));
  if (!items.length || !(width > 0)) return { boxes, height: 0 };

  const shape = (i) => (items[i].aspect > 0 ? items[i].aspect : 16 / 9);
  const stackable = (i) => i < items.length && !items[i].video && shape(i) >= STACKABLE_FROM;

  const stackShape = (i) => 1 / (1 / shape(i) + 1 / shape(i + 1));

  /* 1 — Rows. Pieces are taken in order until the row is full. When a row
     holds one piece and the next two are wide photos, those two are stacked
     beside it (the classic bento unit). */
  const rows = [];
  let row = [];
  let sum = 0;
  for (let i = 0; i < items.length; i += 1) {
    if (row.length === 1 && !row[0].stack && stackable(i) && stackable(i + 1)) {
      row.push({ stack: [i, i + 1] });
      sum += stackShape(i);
      i += 1;
    } else {
      row.push({ item: i });
      sum += shape(i);
    }
    const full = row.some((b) => b.stack)
      ? ROW_FULL_WITH_STACK
      : ROW_FULL[rows.length % ROW_FULL.length];
    if (sum >= full || row.length >= ROW_MAX_BLOCKS) {
      rows.push(row);
      row = [];
      sum = 0;
    }
  }
  /* 2 — What is left over makes the last row; a lone narrow piece would stand
     huge on its own, so it takes a neighbour from the row above (or joins it). */
  if (row.length) {
    const above = rows[rows.length - 1];
    if (above && sum < ORPHAN_BELOW) {
      if (above.length >= 3) row.unshift(above.pop());
      else {
        above.push(...row);
        row = [];
      }
    }
    if (row.length) rows.push(row);
  }

  /* 3 — Boxes. A row of height h is as wide as
       Σ single: a·h   +   Σ stack: (h − gap) / s   +   gaps between blocks
     with s = 1/a₁ + 1/a₂ for a stacked pair. Solved for h so it fills `width`. */
  let top = 0;
  rows.forEach((blocksInRow, rowIndex) => {
    /* Every other row with a stacked pair is mirrored, so they do not line up */
    const ordered =
      rowIndex % 2 && blocksInRow.some((b) => b.stack) ? [...blocksInRow].reverse() : blocksInRow;
    let singles = 0;
    let stacks = 0;
    for (const b of ordered) {
      if (b.stack) stacks += 1 / (1 / shape(b.stack[0]) + 1 / shape(b.stack[1]));
      else singles += shape(b.item);
    }
    const between = (ordered.length - 1) * gap;
    let h = (width - between + gap * stacks) / (singles + stacks);
    h = Math.min(h, maxRowHeight);

    const widths = ordered.map((b) =>
      b.stack
        ? (h - gap) / (1 / shape(b.stack[0]) + 1 / shape(b.stack[1]))
        : shape(b.item) * h
    );
    const used = widths.reduce((a, w) => a + w, 0) + between;
    /* A row kept from growing too tall does not reach both edges: it is centred */
    let left = Math.max(0, (width - used) / 2);

    ordered.forEach((b, i) => {
      const w = widths[i];
      if (b.stack) {
        const [first, second] = b.stack;
        const firstH = w / shape(first);
        boxes[first] = { left, top, width: w, height: firstH };
        boxes[second] = { left, top: top + firstH + gap, width: w, height: h - firstH - gap };
      } else {
        boxes[b.item] = { left, top, width: w, height: h };
      }
      left += w + gap;
    });
    top += h + gap;
  });

  return { boxes, height: Math.max(0, top - gap) };
}
