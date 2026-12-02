# Potokuadrat

Self-hosted client gallery over Google Drive. Potokuadrat indexes photo folders,
serves a fast grid, and gives clients a branded share link with filters, favorites, and
downloads at the quality you allow.

Status: v1 feature set shipped. The application indexes Google Drive folders into
albums, serves a fast masonry client gallery through public, password, and magic-link
share links, and gives organizers an admin workspace for albums, shares, branding,
team access, audit history, and Drive health. Product behavior lives in
`docs/specs/`, and the decisions that changed the original plan live in `docs/adr/`.

## Requirements

- Node.js 24 and npm 10 (see `.nvmrc`)
- Postgres 16, or Docker with Compose

## Start locally

1. `cp .env.example .env.local` and fill in the database URL, Better Auth secret, and
   the path to a Google Drive service-account key.
2. `npm install`
3. `npm run db:migrate`
4. `npm run db:seed` (optional) for a sample organization, admin, album, and shares
5. `npm run dev` and open `http://localhost:3000`. The first visit redirects to
   `/setup`, where you create the organization and the admin account. With the seed,
   sign in as `admin@potokuadrat.local` / `potokuadrat-seed`.

Share the photo folders with the service account email (Viewer). The key file stays
outside git; `GOOGLE_DRIVE_KEY_FILE` only carries its path.

## Run with Docker

```bash
cp .env.example .env
mkdir -p secrets && cp /path/to/service-account.json secrets/
docker compose up --build
```

Compose starts `postgres`, runs migrations once in the `migrate` service, then starts
`app` on port 3000. The thumbnail cache lives in the `thumbs` volume; deleting it only
forces a rebuild.

## Backup and restore

Postgres is the source of truth for organizations, albums, photos, shares, sessions,
favorites, analytics, audit history, and the pg-boss queue. Back it up with a custom
format dump so schema and data restore together:

```bash
docker compose exec -T postgres pg_dump -U potokuadrat -Fc potokuadrat \
  > potokuadrat-$(date +%F).dump
```

Restore into the Compose database:

```bash
docker compose stop app
docker compose exec -T postgres dropdb -U potokuadrat --if-exists potokuadrat
docker compose exec -T postgres createdb -U potokuadrat potokuadrat
docker compose exec -T postgres pg_restore -U potokuadrat -d potokuadrat \
  --no-owner < potokuadrat-2026-12-02.dump
docker compose start app
```

If the dump predates the current schema, run `docker compose run --rm migrate` after
the restore. Without Compose, use the same tools against `DATABASE_URL`:
`pg_dump "$DATABASE_URL" -Fc -f potokuadrat.dump` and
`pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" potokuadrat.dump`.

The `thumbs` volume is disposable cache and rebuilds from Drive. Uploaded logos live in
the `branding` volume (`BRANDING_DIR`) and are not in the database; copy that directory
too if custom branding must survive the restore.

## Environment

| Variable | Purpose |
| --- | --- |
| `APP_URL` | Public base URL used in share links |
| `DATABASE_URL` | Direct Postgres connection (no transaction pooler) |
| `MIGRATION_DATABASE_URL` | Optional direct connection for `db:migrate`; falls back to `DATABASE_URL` |
| `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` | Better Auth session signing and base URL |
| `GOOGLE_DRIVE_KEY_FILE` | Path to the service-account JSON key |
| `DRIVE_INDEX_MAX_DEPTH` | Recursion depth while listing folders (default 5) |
| `DRIVE_CONCURRENCY` | Concurrent Drive requests per service account (default 4) |
| `THUMB_CACHE_DIR` | Thumbnail cache directory |
| `THUMB_CACHE_MAX_BYTES` / `THUMB_CACHE_MAX_FILES` | Cache cap and LRU eviction |
| `BRANDING_DIR` | Uploaded logo directory (Docker uses the `branding` volume) |
| `SEED_MEDIA_DIR` / `SEED_SKIP_MEDIA` | Development seed photo cache location; `1` skips the warm-up |
| `STRIP_METADATA` | `1` (default) strips EXIF/IPTC/comments from thumbnails |
| `SMTP_*` | Optional SMTP for magic links; without it links are copied manually |
| `ANALYTICS_RETENTION_MONTHS` | Retention for first-party analytics (default 12) |
| `AUDIT_RETENTION_MONTHS` | Retention for audit events (defaults to the analytics window) |

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript without emit |
| `npm test` | Vitest unit tests |
| `npm run test:integration` | Auth and setup tests against `TEST_DATABASE_URL` |
| `npm run test:e2e` | Playwright journeys against a seeded database |
| `npm run test:e2e:ui` | Playwright UI mode for debugging |
| `npm run db:generate` | Generate SQL migrations from the Drizzle schema |
| `npm run db:migrate` | Apply migrations |
| `npm run db:seed` | Create the sample organization, admin, album, and shares |
| `npm run db:studio` | Inspect the database |

### End-to-end tests

The Playwright suite signs in as the seeded admin and walks the guest and organizer
journeys against a real Postgres and a production build.

```bash
npx playwright install chromium
npm run db:migrate
npm run db:seed
npm run test:e2e
```

The config loads `.env.local` (then `.env`) and starts the standalone build on port
3100, or uses `E2E_BASE_URL` when set. Seeded thumbnails are disabled in production
builds, so bitmap and ZIP assertions run only with `E2E_SEED_MEDIA=1` against a dev
server. Reports land in `playwright-report/` and test results in `test-results/`.

## Share media API

| Route | Purpose |
| --- | --- |
| `GET /api/share/:slug` | `GalleryState`: access, album, and policy (no-store) |
| `POST /api/share/:slug/access` | Exchange a share password for a signed cookie |
| `POST /api/share/:slug/magic` | Exchange a one-time magic-link token for a client session |
| `POST /api/share/:slug/magic/request` | Request a fresh magic link by email; answers the same way whether or not the address is on the guest list |
| `GET /api/share/:slug/photos?filter=&sort=&cursor=&limit=` | `PhotoPage`; filter `all`, `favorites`, `landscape`, or `portrait`; sort `manual` (default), `name`, or `taken` |
| `POST /api/share/:slug/photos/:photoId/view` | Record a photo view for first-party analytics |
| `GET /api/share/:slug/favorites` | Server-side favorite photo ids of the magic-link session |
| `PUT /api/share/:slug/favorites/:photoId` | Favorite a photo; returns the updated id list |
| `DELETE /api/share/:slug/favorites/:photoId` | Remove a favorite; returns the updated id list |
| `GET /api/share/:slug/download.zip?quality=&scope=&ids=` | Streamed zip; quality `original`/`web`, scope `all`/`favorites` |
| `GET /s/:slug/thumb/:photoId?w=400\|800\|1600\|2048` | Cached thumbnail; `download=1` adds an attachment name |
| `GET /s/:slug/download/:photoId?quality=original\|web` | Original proxy, or a 2048px JPEG from the cache |

A photo is served only when it belongs to the share's album, is not tombstoned, and is
inside the share's frozen subset if one exists. Thumbnails carry a stable `ETag` and
`Cache-Control: immutable`; a matching `If-None-Match` returns `304`. The effective
metadata policy is the share override with the organization fallback, and clean and
raw entries never share a cache file.

The photo list orders by `sort_index`, uses an opaque cursor (`nextCursor`), and defaults
to 50 photos with a maximum of 200. `sort` accepts `manual` (default), `name`, or
`taken`; the cursor encodes the active sort, so a request that changes `sort` must start
again without a cursor. Filters never widen the share: tombstoned photos, other albums,
and photos outside a frozen subset stay hidden. The `total` field counts every photo
matching the filter.

Favorites are stored server-side only for magic-link sessions (`favorites` table, keyed by
the client session). Exchanging a new magic link for the same email reuses the live
session, so favorites survive re-authentication. Public and password shares keep
favorites in the browser; their favorites endpoints answer `400`, and `filter=favorites`
is refused the same way. An unknown or out-of-share photo returns `404`.

Archives stream entries straight from Drive (originals) or the 2048 cache (`quality=web`)
through `yazl`; nothing is written to disk and only one Drive file is read at a time.
`scope=favorites` uses the magic-link session, while public and password clients pass the
ids they favorited locally via `ids` (comma separated, restricted to the share). Names in
the zip are flattened and deduplicated. A selection above 500 photos or 2 GB returns
`413` and asks for per-file downloads; an empty selection returns `404`.

Password and magic-link shares are protected by an HttpOnly, SameSite=Lax cookie signed
with `BETTER_AUTH_SECRET`; the password cookie lasts 12 hours, a magic-link session 7
days. Password attempts are limited to 5 per minute per share and client, magic-link
exchanges to 10. Expired shares return `410`, missing proof `403`, and unknown shares
or photos `404`. In development, the seeded magic token is `seed-magic-token`.

In development, the seeded album (`seed-photo-*`) serves travel and landscape
photographs from Unsplash, cached under `.cache/seed/` (override with
`SEED_MEDIA_DIR`). `npm run db:seed` warms the 400, 1600, and 2048 px versions; a
missing file is fetched on demand. `SEED_SKIP_MEDIA=1` skips the warm-up. The path
needs no Google credentials and is disabled in production builds.

## Documentation

- `docs/specs/` — product and PoC specifications
- `docs/adr/` — decisions that changed the original plan
- `docs/WORKFLOW.md` — backend/UI split, contracts, and review rules
- `docs/ARCHITECTURE.md` — module ownership and request flow
- `PRODUCT.md` / `DESIGN.md` — product scope and visual system

## Admin pages

| Route | Purpose |
| --- | --- |
| `/admin` | Overview metrics, recent albums, and Drive health |
| `/admin/albums` | Album list and table toolbar |
| `/admin/albums/new` | Create an album from Drive folders |
| `/admin/albums/[id]` | Album detail, indexing progress, photo grid, cover, and re-index |
| `/admin/shares` | Share list |
| `/admin/shares/new` | Create a share |
| `/admin/shares/[id]` | Share detail, analytics, recipients, magic links, photo subset, and revocation |
| `/admin/drive` | Redirects to `/admin/settings?tab=integrations`; the Drive summary also links there |
| `/admin/settings` | Tabs: `general`, `account`, `integrations`, `account-management`, and `audit-log` |
| `/admin/settings/users` / `/admin/settings/audit` | Redirect to the matching settings tab |

## Admin API

Every route requires a signed-in organizer session. Album routes are scoped to the
member's own albums; audit, branding, Drive, and team routes require the admin role.

| Route | Purpose |
| --- | --- |
| `GET /api/admin/drive/folders` | Shared folders and Shared Drives the service account can see |
| `GET /api/admin/albums` | Albums owned by the signed-in admin |
| `POST /api/admin/albums` | Create an album from `{ title, folders[] }` and queue indexing |
| `GET /api/admin/albums/:id` | Album, folders, and indexing progress |
| `POST /api/admin/albums/:id/reindex` | Queue a re-index; `?mode=incremental` only fetches modified files |
| `GET /api/admin/albums/:id/photos/:photoId/thumb` | Admin thumbnail preview for an album photo |
| `POST /api/admin/branding/logo` | Upload a PNG, JPEG, or WebP organization logo (multipart `file`) |
| `GET /api/admin/audit` | Audit log page with range, filters, and pagination |
| `GET /api/admin/audit/export` | Filtered audit log as a CSV attachment |
| `GET /api/admin/team` | Organizer users, invitations, and role overview |
| `POST /api/admin/team/invitations` | Invite a user by email |
| `DELETE /api/admin/team/invitations/:id` | Revoke an invitation |
| `POST /api/admin/team/invitations/:id/resend` | Reissue an invitation email |
| `DELETE /api/admin/team/users/:id` | Disable a team member; `PATCH` accepts the same disable body |
| `POST /api/admin/team/users/:id/reset-password` | Issue a password reset for a team member |
| `PATCH /api/admin/team/users/:id/role` | Set a team member's role |

Album lifecycle changes are admin Server Actions in `src/app/admin/albums/actions.ts`,
all returning `ActionResult<T>`: `updateAlbumAction`, `deleteAlbumAction`, and
`setAlbumCoverAction`.

- `updateAlbumAction` edits the title, the branding override, and the folder set.
  Replacing folders queues a full re-index, and photos from removed folders become
  tombstones.
- `setAlbumCoverAction` accepts a photo of the album or `null`; tombstoned photos and
  photos from another album are rejected.
- `deleteAlbumAction` cascades photos, folder links, shares, client sessions, and
  favorites.

Indexing runs through `pg-boss` in the app process. A full re-index re-lists every
folder and sets `missing_at` on files that disappeared. `mode=incremental` requests
only files modified since each folder's last successful listing, keeps existing
tombstones, and falls back to a full run until every folder has a timestamp. Drive
`403` rate-limit responses are retried with the same backoff as `429`/`5xx`.

## Share management

Share changes are admin Server Actions in `src/app/admin/shares/actions.ts`, all
returning `ActionResult<T>` from `src/contracts/actions.ts`: list, create, update,
revoke, replace the photo subset, add/remove a recipient, and reissue a magic link.
Their shapes live in `src/contracts/share.ts`.

- Slugs are random and unguessable, and a revoked slug is never reused.
- Password shares store a Better Auth hash; switching a share to `password` mode
  requires a password.
- `photoIds: null` keeps the whole album and follows re-indexing. An array freezes the
  subset, and every id must belong to the album.
- Magic links are single use. Only the SHA-256 hash is stored; issuance returns a
  copyable `${APP_URL}/s/:slug?token=...` URL that expires after 7 days.
- Revoking is soft: it sets `revoked_at`, disables client access immediately, and keeps
  recipients, the frozen subset, client sessions, favorites, analytics, and audit
  history. Deleting the album is the only path that cascades those rows away.

## Organization settings

`src/app/admin/settings/actions.ts` exposes admin Server Actions returning
`ActionResult<T>`: read and update the organization's branding (`name`, `title`,
`logo`, `accent`, `footerEnabled`) and metadata policy (`stripMetadata`), plus a Drive
status probe.

- The organization is a singleton; it is created with defaults on first read when setup
  has not created it yet.
- `stripMetadata` is the default every share inherits; a share-level value still wins.
- Drive status reports `not_configured`, `reachable` (with the number of visible folders
  and Shared Drives), or `failing`. It never returns the service-account key, client
  email, or raw Google errors.

## Other routes

| Route | Purpose |
| --- | --- |
| `GET /s/:slug` | Public gallery page; gate, gallery, or unavailable state |
| `GET /api/health` | Liveness and readiness; `200` only when Postgres is reachable |
| `GET /api/branding/logo/:filename` | Uploaded logo bytes with immutable caching |
| `GET /favicon.ico` | Favicon from the uploaded organization logo, or the shipped default |
| `GET /api/invitations/accept?token=` | Preview an invitation and its organization |
| `POST /api/invitations/accept` | Accept an invitation and create the user |
| `/api/auth/*` | Better Auth session, sign-in, sign-out, and callback handlers |
| `/setup`, `/login`, `/invite` | First-run setup, organizer sign-in, and invitation acceptance pages |
| `/share-unavailable` | Internal 404 target for unknown, revoked, or failed-album shares |

## Security notes

- Never commit the service-account key or `.env.local`. The key grants read access to
  every folder shared with the service account.
- `/setup` stays reachable until the first account exists. Finish setup right after
  deploying, or keep the instance off the public network until it is done. Sign-up is
  rejected once a user exists.
- `STRIP_METADATA=0` serves Drive thumbnails untouched; that can include GPS and
  photographer identity. Keep the default unless a share explicitly needs it.
- Original downloads are proxied from Drive and never rewritten.

## License

AGPL-3.0-only. See `LICENSE`.
