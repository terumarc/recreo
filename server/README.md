# Recreo API

Hono + JSON file store. Handles **contact** and **works CMS** (Framer-like UI at `/cms`).

## Quick start

```bash
cp .env.example .env   # then set ADMIN_TOKEN to a value of your own
npm run dev            # API (:8787) + Vite
```

Open CMS: [http://localhost:5173/cms](http://localhost:5173/cms) (or `/cms.html`). It opens without a password (see `ADMIN_OPEN`).

## Environment

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `8787` | Vite proxies `/api` + `/uploads` |
| `ADMIN_OPEN` | `true` | The CMS opens without a password. Set to `false` to require `ADMIN_TOKEN` again |
| `ADMIN_TOKEN` | — | Only used when `ADMIN_OPEN=false`: the password for `/cms` and `/api/admin/*`. Long and random; never commit it. After 10 wrong tokens from one address, that address waits 15 minutes |
| `STORAGE_DIR` | — | Hosting: folder on a persistent disk. `data/` and `uploads/` are created inside it. Unset = `server/data` + `server/uploads` |
| `RESEND_API_KEY` | — | Optional contact email |
| `CONTACT_TO` | `hello.recreo@gmail.com` | |
| `CONTACT_FROM` | `Recreo <onboarding@resend.dev>` | Verified Resend sender |
| `MAX_UPLOAD_MB` | `8192` | Largest single CMS upload |

## Endpoints

### Public
- `POST /api/contact` — honeypot + rate limit + persist (+ optional Resend)
- `GET /api/works?channel=all|film|instagram` — published works
- `GET /api/works/:id`

### Admin (`Authorization: Bearer <ADMIN_TOKEN>`)
- `GET /api/admin/me` — token check
- `GET/POST /api/admin/works`
- `PUT|PATCH|DELETE /api/admin/works/:id`
- `POST /api/admin/media` — multipart `file` → `/uploads/…` (small files)
- `POST /api/admin/media/raw?name=<filename>` — request body is the file, streamed to disk (videos; images `.jpg .png .webp .avif .gif .svg`, video `.mp4 .webm`)
- `POST /api/admin/seed?force=1` — re-seed from static catalog

## Data

```
server/data/works.json      # CMS works (seeded from src/data on first boot)
server/data/contacts.json   # contact submissions
server/uploads/             # media uploads (videos + covers), served at /uploads with range requests
                            # (both move to $STORAGE_DIR/data and $STORAGE_DIR/uploads when STORAGE_DIR is set)
public/works/<id>/          # covers of the seeded film works
```

On start the server runs `lib/migrate.js` once per boot (idempotent): works that pointed at a third-party video host become own-content works, and covers still hot-linked from another site are copied into `public/works/`.

Works can also be edited as files in Cursor — see root `EDITING.md`.
