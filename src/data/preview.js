/**
 * The light clip of a work — a few seconds, small and silent — used where a
 * film plays as decoration (the home grid, the Works wheel on phones) so the
 * full file is only downloaded when someone actually opens the work.
 *
 * A work can name its own in `preview`. Reels follow a convention instead:
 * the clip sits next to the film, public/instagram/<id>/preview.mp4.
 * No light clip → "" (callers fall back to the film itself).
 *
 * To make one (4 s, 540 px on the short side, no sound):
 *   ffmpeg -ss 2 -t 4 -i film.mp4 -an -vf "scale='if(lt(iw,ih),540,-2)':'if(lt(iw,ih),-2,540)',fps=24" \
 *          -c:v libx264 -crf 30 -movflags +faststart preview.mp4
 */
const REEL_FILM_RE = /^(\/instagram\/[^/]+\/)01\.mp4$/;

export function previewOf(work) {
  if (!work) return "";
  if (work.preview) return String(work.preview);
  const match = REEL_FILM_RE.exec(String(work.video || ""));
  return match ? `${match[1]}preview.mp4` : "";
}
