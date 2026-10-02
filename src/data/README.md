# Works data (seed + offline fallback)

- `film-works.js` — Recreo's own film works (self-hosted video + cover).
- `instagram-works.js` — Instagram works (local copies under `public/instagram/`).
- `projects.js` — merges both into the catalog used by the patio and Works index.
- `works-api.js` — loads the live catalog from `/api/works` (CMS), falling back to the files above.

Day-to-day editing happens in `/cms`; these files are the seed and the fallback when the API is down.
