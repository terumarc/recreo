# Editing Recreo content

Private panel: [`/admin`](http://localhost:5173/admin) — one password for everything. **Trabajos** (the works CMS, `#trabajos`), **Textos** (general copy of the site: `src/data/site-texts.js` lists every piece, `index.html` marks it with `data-text…`, `src/site-texts-apply.js` applies the saved values), **CRM** and **Presupuestos** (quotes with PDF). Built with React + Tailwind + shadcn/ui in `src/admin/` (Tailwind only applies there). API: `server/routes/panel.js`.

Two ways to manage works:

1. **Visual CMS** → open [`/admin#trabajos`](http://localhost:5173/admin#trabajos) while `npm run dev` is running (the old `/cms` address redirects there).
2. **Cursor / files** → edit the tables below directly (seed source + site fallback if API is down).

## Visual CMS

| What | Where |
|---|---|
| Unlock | Nothing to type: the CMS is open. To put a password back, set `ADMIN_OPEN=false` and an `ADMIN_TOKEN` on the API host (and in `.env` locally) |
| Collection + editor | `src/admin/pages/Works.tsx` (+ `src/admin/lib/upload.ts` for uploads). `cms.html` only redirects `/cms` to `/admin#trabajos` |
| Layout | Works on the left; on the right the work in the editor, in the order of its page on the site: **Título**, **Película**, **Texto**, **Materiales**, **Ajustes**. Name, live / draft switch and **Guardar** stay on screen. On phones the list and the editor are two screens. shadcn/ui, in the panel's look (`src/admin/index.css`) |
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
| **Studio · Team cards (THE · carousel · TEAM)** | `index.html` — `#team .lockup-card` (one `<li>` per person) + images in `public/team/` |
| **Studio · Services** | `index.html` — `#studio-panel-services .svc` (one `<li>` per service: title, line, tags). The count on the tab and the row colours follow by themselves |
| **Studio screen (Team · Services tabs)** | `src/team.js` (autoplay seconds: `AUTOPLAY_S`; tabs: `setStudioTab`), `src/team.css` |
| **Contact screen** | `index.html` (`#contact`) + `src/contact.js` + `src/contact-screen.css`. Any link with `data-contact-open` opens it |
| **Moving between screens from code** | `src/go.js` — `goTo("works" \| "team" \| "contact" \| "home", { tab })` |
| **Works (OUR · 3D wheel · WORKS)** | `src/works-lockup.js` + `src/works-lockup.css` — one card per work in the catalog on a vertical drum, follows the filter; turns with scroll, drag or arrow keys; the front card plays the work's `video`, else shows its cover. Feel: constants at the top of the `.js` (`RADIUS_VH`, `GAP_VH`, …); sizes: `--wheel-w`, `--wheel-maxh`, `--wheel-depth` |
| **Word · carousel · word component** | `src/lockup.js` + `src/lockup.css` — the Team carousel; Works reuses its two words (sizes: `--lockup-u`, `--lockup-wide`, `--lockup-font`) |
| **Transitions between screens** | `src/screens.js` + `src/screens.css` — curtain home ↔ Works/Studio/Contact, home chrome leaving/returning, screen ↔ screen handover, (Menu) kept above every screen. Timings: `CURTAIN`, `HANDOVER_OUT_S`, `HANDOVER_IN_AT` |
| **Tile → detail transition** | `src/tile-transition3d.js` + `.css` — the picture leaves the grid from its real (tilted) outline, straightens up and lands on the detail; same in reverse. Curves `EASE_LIFT` / `EASE_RETURN` there; durations in `DUR` at the top of `src/detail.js` |
| **Detail as a case** | `src/detail.js` + `src/detail-case.css` — Prev / Next between works, frames strip taken from the film (click one to jump there), and the work's own text, client, year and credits. Fill them in `/cms`: *Description*, *Client*, *Year*, *Credits* (one per line, `Role: Name`). A work with none of these shows just the film |
| **Live tiles on the home grid** | `src/patio.js` (search "live tiles") + `src/patio-live.css` — the tile under the pointer plays its `video`, muted; on phones, the one nearest the middle of the clear space under the motto. Works without a video keep their cover |
| **Films played from Vimeo or YouTube** | Each work's **Or play it from Vimeo or YouTube** box in `/cms`: paste the video's link (stored as `vimeo` or `youtube`; one or the other). The detail then streams the film under the site's own controls (`src/vimeo-media.js`, `src/youtube-media.js`; on phones the service shows its own bar). A video file uploaded to the work is used instead. The video must allow embedding on other sites. The first Vimeo links are in `VIMEO_SEED`, `src/data/vimeo.js` |
| **More videos and photos in a work** | Each work's **Materials** part in `/cms` (the **Materials** tab under the work's name goes to it): drop or choose several photos, GIFs and videos at once, or paste a Vimeo / YouTube link; order them by dragging a row by its handle or with the arrows (stored as `pieces`, see `src/data/pieces.js`). In the work's page they follow the main film, one after another, and the page scrolls down through them (`renderMore` in `src/detail.js`). On wide screens they form a mosaic (`src/detail-bento.js`: rows that fill the width, two wide photos stacked beside another piece, nothing cropped); on phones they sit one under another. GIFs go in as photos. Prefer links for videos: files use the server's disk |
| **Home grid on desktop** | `src/patio.js` — how many pieces are in view: `CELL_W` / `CELL_H` (smaller → more pieces); how far the side pieces turn: `TILE_ROT_DEG`; how far pieces dim behind the motto: `CALM_DIM` (the oval is measured from the motto itself); the entrance from the middle outwards: `ENTRANCE_SPREAD_S`, `ENTRANCE_SCALE` |
| **Name next to the cursor on the home grid** | `src/patio.js` (`checkHover`) decides which piece is under the mouse; `src/cursor.js` (`setCursorCaption`) shows its `name` and `meta` — edit those per work in `/cms`. Look: `.cursor-caption` in `src/style.css`. How far the other pieces dim meanwhile: `HOVER_OTHERS_ALPHA` in `src/patio.js` |
| **Recreo® wordmark colours** | `WORDMARK_COLORS` in `src/brand-colors.js` (no black: the wordmark sits on the black home) |
| **Home grid on phones** | `src/patio.js` (search "Compact grid") + `src/patio-compact.css` — below 800 px the grid is a wall: columns of one width, pieces stacked with an even gutter, a gentler dome, and pieces crossing the motto step back. Column width `COMPACT_COL_W`, gutter `COMPACT_GUTTER`, how far they dim `CALM_DIM`. The bottom lines and the edge fades are in the CSS file |
| **Addresses (URLs)** | `src/router.js` — `/works`, `/studio`, `/studio/services`, `/contact`, `/work/<id>` (`/team` still opens Studio); Back / Forward and direct links. The server side of it is the last rule in `vercel.json` |
| **Team stamps (flip)** | `index.html` (`#team .lockup-card`) + `src/team.css` + `src/team.js` — the back of each stamp: name, role, an optional line in `.stamp__bio`, and a link to Contact |
| **Loader length** | `LOADER_FIRST_S` / `LOADER_REPEAT_S` at the top of `src/main.js` |
| **Light clips for the grid** | `src/data/preview.js` — the grid (and the Works wheel on phones) plays a 4-second, silent, small clip instead of the whole film. Reels: `public/instagram/<id>/preview.mp4`, next to `01.mp4` (the file explains how to make one). No clip → the film itself is used |
| **Link previews (cards in WhatsApp, LinkedIn…)** | `server/routes/share.js` + the user-agent rules in `vercel.json` — each work's card shows its name, description and cover. Default picture: `public/og.jpg` |
| **Services / How we work copy** | `index.html` — `#studio-panel-services` (`.svc` rows and `.studio-how__item`) |
| **404 page** | `index.html` (`#lost`) + `src/lost.js` + `src/lost.css` |
| **Catalog text in English** | `server/lib/migrate.js` — `translate` in `CATALOG_EDITS` (Spanish category / credit words swapped once on the live catalog) |
| **Contact email (display)** | `index.html` — `mailto:hello.recreo@gmail.com` |
| **Contact inbox (API mail)** | `.env` → `CONTACT_TO` |
| **Motto verbs** | `src/motto.js` — `WORDS` |
| **Home corner copy** | `index.html` — `.corners__*` |
| **Brand colors** | `src/brand-colors.js` |
| **Styles** | `src/style.css` |
| **CMS UI** | `src/admin/pages/Works.tsx`, `src/admin/lib/upload.ts` |

Re-seed CMS from static files: “Restablecer catálogo…” under the list of works, or `npm run seed:force`.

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
