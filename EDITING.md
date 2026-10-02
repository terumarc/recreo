# Editing Recreo content

Two ways to manage works:

1. **Visual CMS (Framer-like)** → open [`/cms`](http://localhost:5173/cms) while `npm run dev` is running. Unlock with the `ADMIN_TOKEN` set in `.env`.
2. **Cursor / files** → edit the tables below directly (seed source + site fallback if API is down).

## Visual CMS

| What | Where |
|---|---|
| Unlock | The `ADMIN_TOKEN` value from `.env` (on the live site: the one set on the API host) |
| Collection + editor | `cms.html` + `src/cms/` |
| Persisted data | `server/data/works.json` |
| Uploaded media | `server/uploads/` → served at `/uploads/…` |

CMS edits appear on the live site via `GET /api/works` (patio + Works overlay hydrate on load, with static fallback).

### Own video (no third-party hosting)

Every film work plays Recreo's own file in the site's own player.

1. Open `/cms`, pick the work (works without a file are flagged **No video yet**).
2. **Upload video** — MP4 (H.264) or WebM. Large files are streamed to disk with a progress bar; keep the tab open until it finishes.
3. The tile shape (aspect) is read from the video. If the work has no cover, one is taken from the video; **Use video frame** replaces the cover with the frame showing in the preview.
4. For an existing work the upload is saved straight away. For a new work, press **Save**.

Export tip: enable “fast start / web optimised” so playback starts before the whole file downloads.
Until a work has a video, its detail page shows the cover only.

Covers of the original 15 film works live in `public/works/<id>/poster.jpg` (copied there automatically the first time the server starts).

## Files to open in Cursor

| What | File(s) |
|---|---|
| **Film works (seed)** | `src/data/film-works.js` — `FILM_WORKS` |
| **Instagram works (seed)** | `src/data/instagram-works.js` |
| **Catalog merge / fallback** | `src/data/projects.js` — builds `PROJECTS` |
| **Team cards (THE · carousel · TEAM)** | `index.html` — `#team .lockup-card` (one `<li>` per person) + images in `public/team/` |
| **Team overlay** | `src/team.js` (autoplay seconds: `AUTOPLAY_S`), `src/team.css` |
| **Works (OUR · 3D wheel · WORKS)** | `src/works-lockup.js` + `src/works-lockup.css` — one card per work in the catalog on a vertical drum, follows the filter; turns with scroll, drag or arrow keys; the front card plays the work's `video`, else shows its cover. Feel: constants at the top of the `.js` (`RADIUS_VH`, `GAP_VH`, …); sizes: `--wheel-w`, `--wheel-maxh`, `--wheel-depth` |
| **Word · carousel · word component** | `src/lockup.js` + `src/lockup.css` — the Team carousel; Works reuses its two words (sizes: `--lockup-u`, `--lockup-wide`, `--lockup-font`) |
| **Transitions between screens** | `src/screens.js` + `src/screens.css` — curtain home ↔ Works/Team, home chrome leaving/returning, Works ↔ Team handover, (Menu) kept above every screen. Timings: `CURTAIN`, `HANDOVER_OUT_S`, `HANDOVER_IN_AT` |
| **About / Services copy** | `index.html` — `.about-scene--ink` / `.about-scene--paper` |
| **Contact email (display)** | `index.html` — `mailto:hello.recreo@gmail.com` |
| **Contact inbox (API mail)** | `.env` → `CONTACT_TO` |
| **Motto verbs** | `src/motto.js` — `WORDS` |
| **Home corner copy** | `index.html` — `.corners__*` |
| **Brand colors** | `src/brand-colors.js` |
| **Styles** | `src/style.css` |
| **CMS UI** | `cms.html`, `src/cms/main.js`, `src/cms/cms.css` |

Re-seed CMS from static files: CMS “Re-seed” button, or `npm run seed:force`.

## Contact forms

`index.html` forms → `src/lib/contact-api.js` → `POST /api/contact` (honeypot fields `website` / `company`).

## Run

```bash
cp .env.example .env
npm run dev
```

- Site: http://localhost:5173/
- CMS: http://localhost:5173/cms.html
- API: http://localhost:8787/api/health

See `server/README.md` for endpoints and Resend, and `DEPLOY.md` for publishing the site.
