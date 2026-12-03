<div align="center">

# Potokuadrat

**Self-hosted client photo gallery backed by Google Drive**

Index Google Drive photo folders, serve a fast gallery grid from disk-cached thumbnails, and deliver branded share links with orientation filters, client favorites, and ZIP downloads at the quality you allow.

</div>

> Photos remain in your Google Drive folders. Potokuadrat only stores metadata in PostgreSQL and caches resized thumbnails on disk, stripping EXIF, XMP, IPTC, and GPS tags by default before serving previews.

## About Potokuadrat

Potokuadrat connects read-only Google Drive folders to branded client galleries. Organizers link shared folders or Shared Drives to albums, set optional studio branding and metadata policies, and create share links backed by public access, passwords, or single-use magic links.

Clients browse cursor-paginated grids, filter by orientation or favorites, inspect photos in a keyboard and touch lightbox, and download individual files or streamed ZIP archives without requiring a Google account.

## Features

- Read-only Google Drive v3 service-account indexing for Shared Drives, shared folders, and pasted folder URLs, with incremental re-indexing and rate-limit backoff.
- Public links, password-protected links with 12-hour signed cookies, and recipient-scoped single-use magic links with 7-day client sessions and optional expiration dates.
- Frozen photo subsets so shares can follow album updates or lock to a curated selection.
- EXIF, XMP, IPTC, and GPS stripping on cached thumbnails and 2048px web exports by default (`STRIP_METADATA=1`), configurable per organization and per share.
- Streamed `yazl` ZIP archives built on the fly without writing temporary archives to disk, capped at 500 photos or 2 GB per request.
- Better Auth accounts with Admin and Member roles, invitation links via optional SMTP or manual copy, first-party analytics, and CSV-exportable audit logs.

## Hosting Locally

### Prerequisites

- **Node.js 24** (`>=24 <25` in `package.json`, see `.nvmrc`) and **npm 10**
- **PostgreSQL 16**, or Docker with Compose
- **Google Drive service-account JSON key** with Viewer access to your photo folders
- **Optional SMTP credentials** for sending invitation and magic-link emails (links are shown for manual copy without SMTP)

### Local development

```bash
cp .env.example .env.local
# Fill in DATABASE_URL, BETTER_AUTH_SECRET, and GOOGLE_DRIVE_KEY_FILE
npm install
npm run db:migrate
npm run db:seed          # optional sample organization, admin, album, and shares
npm run dev
```

Open `http://localhost:3000`. On an empty database, the first visit redirects to `/setup` to create the studio organization and initial admin account. After running `npm run db:seed`, you can sign in at `/login` as `admin@potokuadrat.local` with password `potokuadrat-seed`.

Share photo folders with the service account email as Viewer. Keep the JSON key file outside git; `GOOGLE_DRIVE_KEY_FILE` points to its path on disk.

### Docker

```bash
cp .env.example .env
mkdir -p secrets && cp /path/to/service-account.json secrets/
docker compose up --build
```

Compose starts `postgres`, runs database migrations once in the `migrate` service, and starts `app` on port 3000. Cached thumbnails live in the `thumbs` volume and uploaded logos live in `branding`; deleting `thumbs` only forces a cache rebuild on demand.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `APP_URL` | Public base URL used in share and invite links |
| `DATABASE_URL` | Direct PostgreSQL connection string (no transaction pooler) |
| `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` | Better Auth cookie signing secret and base URL |
| `GOOGLE_DRIVE_KEY_FILE` | Path to the Google Drive service-account JSON key |
| `DRIVE_INDEX_MAX_DEPTH` | Maximum folder recursion depth while indexing (default `5`) |
| `THUMB_CACHE_DIR` | Directory for cached JPEG thumbnails |
| `THUMB_CACHE_MAX_BYTES` / `THUMB_CACHE_MAX_FILES` | Cache size and file-count limits before LRU eviction |
| `BRANDING_DIR` | Directory for uploaded studio logos |
| `STRIP_METADATA` | `1` (default) strips EXIF, XMP, IPTC, and GPS from thumbnails |
| `SMTP_*` | Optional SMTP host, port, credentials, and sender address |
| `ANALYTICS_RETENTION_MONTHS` | Retention window for first-party analytics (default `12`) |

### Scripts and testing

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` / `npm start` | Build and run the production server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run `next typegen` and `tsc --noEmit` |
| `npm test` | Run Vitest unit tests |
| `npm run test:integration` | Run auth and setup integration tests against `TEST_DATABASE_URL` |
| `npm run test:e2e` | Run Playwright journeys against a seeded database |
| `npm run test:e2e:ui` | Open Playwright UI mode for debugging |
| `npm run db:generate` | Generate SQL migrations from the Drizzle schema |
| `npm run db:migrate` | Apply pending database migrations |
| `npm run db:seed` | Seed a sample organization, admin, album, and shares |
| `npm run db:studio` | Open Drizzle Studio |

Playwright runs against a real PostgreSQL instance and starts the production build on port 3100 unless `E2E_BASE_URL` is set:

```bash
npx playwright install chromium firefox webkit
npm run db:migrate
npm run db:seed
npm run test:e2e
```

Seeded placeholder media (`seed-photo-*`) is disabled in production builds, so bitmap and ZIP assertions run only with `E2E_SEED_MEDIA=1` against a dev server. Reports are saved to `playwright-report/` and `test-results/`.

CI runs the same suite as its own job after the integration tests, with `npm ci` and
a `postgres:16-alpine` service. Two differences from a local run, both deliberate:
`SEED_SKIP_MEDIA=1` skips the Unsplash warm-up (the images are unreachable from a
production build anyway), and `BETTER_AUTH_URL`/`APP_URL` point at
`http://127.0.0.1:3100` to match the port `webServer` starts on. A local run needs
no such override because the config reads `.env.local`. Failure artifacts are
uploaded as `playwright-report` for seven days.

## Tech Stack

- **Application:** Next.js 16 (App Router, Turbopack), React 19, TypeScript 5
- **Styling and icons:** Custom CSS design tokens, React Icons
- **Database and jobs:** PostgreSQL 16, Drizzle ORM, `pg-boss`
- **Authentication and email:** Better Auth, Nodemailer
- **Downloads and testing:** `yazl`, Vitest, Playwright

## Documentation

- [Product & PoC specs](docs/specs/)
- [Architecture decision records](docs/adr/)
- [Workflow and contract rules](docs/WORKFLOW.md)
- [Architecture overview](docs/ARCHITECTURE.md)
- [Product scope](PRODUCT.md)
- [Visual design system](DESIGN.md)

## License

AGPL-3.0-only. See [LICENSE](LICENSE).
