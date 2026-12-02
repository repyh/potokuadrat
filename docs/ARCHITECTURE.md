# Potokuadrat Architecture

## Direction

Potokuadrat is a self-hosted client gallery over Google Drive. A Next.js App Router
application acts as the backend-for-frontend: it reads Drive with a service account,
indexes photo metadata into Postgres, caches thumbnails on local disk, and serves
share pages and downloads to anonymous clients.

The product behavior is defined in `docs/specs/`; the decisions that changed the
original plan are in `docs/adr/`. This file only covers how the code is organized.

## Stack

- Next.js 16 (App Router, TypeScript) on Node 24
- Postgres 16 with Drizzle ORM (`pg` driver)
- `pg-boss` for jobs, running in the app process for v1
- Better Auth for organization users; signed cookies for client sessions
- Tailwind 4 plus the in-repo design system in `src/components/ui`
- Docker Compose: `app`, `postgres`, and a one-shot `migrate` service

## Request and data flow

```mermaid
flowchart LR
  Browser[Browser UI] --> Page[Server Components]
  Browser --> Route[Route Handlers]
  Page --> UseCase[Server use cases]
  Route --> UseCase
  UseCase --> Repo[Domain repositories]
  Repo --> Drizzle[Drizzle ORM]
  Drizzle --> PG[(Postgres 16)]
  UseCase --> Drive[Drive client]
  Drive --> Google[(Google Drive)]
  UseCase --> Cache[(Thumbnail cache)]
  Worker[Job worker] --> Repo
  Worker --> Drive
```

The browser never receives a Drive URL. Thumbnails and downloads are served by this
application, which fetches from Drive and writes the stripped thumbnail to the cache.

## Ownership and dependency rules

| Area | Owns |
| --- | --- |
| `src/app/**` | Pages, layouts, Server Actions, and thin HTTP route adapters |
| `src/features/<domain>/**` | Domain UI and browser interactions |
| `src/app/api/**` | Route Handler adapters: input validation, authorization, response mapping |
| `src/server/<domain>/**` | Use cases, repository interfaces, persistence adapters |
| `src/server/analytics/**` | First-party view/download events, visitor hashing, retention |
| `src/server/audit/**` | Audit log queries, CSV export, retention |
| `src/server/team/**` | Organizer users, invitations, and roles |
| `src/server/mail/**` | SMTP configuration and message delivery |
| `src/server/drive/**` | Drive auth, listing, thumbnail fetch, cache, segment stripping |
| `src/server/jobs/**` | pg-boss registration and job handlers |
| `src/server/db/**` | Drizzle connection, schema, migrations access |
| `src/contracts/**` | Types and schemas shared across the browser/server boundary |
| `src/components/ui/**` | Generic design-system primitives |
| `drizzle/**` | Generated database migrations |

There is no `src/server/api` layer. HTTP concerns stay in `src/app/api/**`, which
delegates to a use case and maps its result to a response.

How the backend and UI workstreams split this repository, run contracts first, and
review across the boundary is in `docs/WORKFLOW.md`. ESLint enforces the import
boundary: UI modules cannot import `src/server/**`, and contracts cannot import
server, UI, or framework code.

Allowed flow:

```text
Browser UI -> shared contract -> Route Handler -> use case -> repository -> Drizzle -> Postgres
Route Handler -> use case -> Drive client -> thumbnail cache -> response
```

Client components must not import `src/server/**`, Drizzle, or credentials. Route
Handlers delegate instead of holding business rules. Validate at the HTTP boundary;
TypeScript types do not validate input. Mark server-only modules with `server-only`.

## Domain rules that affect structure

- **Shares are the access unit, not albums.** Every thumbnail, download, and gallery
  page is authorized against the share, its expiry, its photo subset, and its allowed
  qualities.
- **Thumbnails are cache, not data.** They live on disk, are safe to delete, and are
  keyed by Drive file ID, width, and metadata mode. Postgres is the source of truth
  for metadata.
- **Originals are streamed.** Never persist them. Proxy from Drive on request, and build
  multi-photo zips in memory through `yazl` without a temporary archive.
- **Photo rows are not deleted on re-index.** Missing files become `missing` and are
  hidden from clients; favorites and history survive.
- **Favorites have one owner per mode.** Magic-link sessions persist them in Postgres,
  keyed by the client session, and a returning email reuses its live session so the list
  survives a new link. Public and password shares keep favorites in the browser.
- **Branding is data.** Organization and share rows own title, logo, and accent; no
  static file is read at request time.
- **Revocation is soft.** Removing a share sets `shares.revoked_at` instead of deleting
  the row. Access resolves to `unavailable` (404) even with a live cookie, while the
  slug reservation, client sessions, favorites, analytics, and audit history stay in
  place. Only deleting the parent album cascades the share away.

## Background jobs

`src/instrumentation.ts` starts pg-boss workers in the app process. The queues are:

- `index-album` — full or incremental Drive listing for one album; one pending job per
  album, and a failure marks the album `failed`.
- `warm-thumbnails` — pre-fills the 400, 1600, and 2048 px cache after indexing; one
  pending job per album.
- `cleanup` — scheduled daily at 03:00 UTC; prunes analytics and audit rows past
  retention and enforces the thumbnail cache size and file caps.
- `send-magic-link`, `send-share-email`, `send-invite` — optional SMTP delivery. Without
  SMTP the jobs skip delivery and the UI falls back to copied links.

pg-boss keeps its own `pgboss` schema, so `DATABASE_URL` must be a direct connection,
not a transaction pooler.

## Analytics and audit

Analytics are first-party and best-effort: a gallery view, photo view, and download
insert never fails the client request. Each event stores the share, optional photo,
download quality, and a SHA-256 hash of the client address plus the UTC day, so one
visitor is indistinguishable within a day and across shares. `cleanup` prunes events
older than `ANALYTICS_RETENTION_MONTHS` (default 12). Audit events use
`AUDIT_RETENTION_MONTHS` when set and otherwise fall back to the analytics window.

## Auth and sessions

- Organization users sign in with Better Auth (email + password). Sessions are
  HttpOnly, Secure, SameSite=Lax cookies.
- Clients never get an account. Public shares need no session; password shares get a
  signed cookie after the password check; magic-link shares exchange a one-time token
  for a client session row. Admins issue those links from Server Actions, which store
  only a hash with a short expiry.
- `/setup` is only available while no user exists, then redirects to `/login`.
- Rate-limit login, share passwords, and magic-link exchange.

## Files and storage

- Postgres stores organizations, users, albums, photos, shares, sessions, favorites,
  analytics events, and audit events. Generated SQL migrations are committed.
- `THUMB_CACHE_DIR` holds `<drive-file-id>-<width>-<mode>.jpg`. The cache has a size
  and file cap with LRU eviction and no backup.
- `DATABASE_URL` points at the Compose Postgres directly. No transaction pooler; if one
  is introduced later, migrations and `pg-boss` need their own direct connection.

## Growth path

Add a feature only after its behavior and data ownership are defined in a spec. Keep
request/response contracts independent of the schema where practical, add repository
methods for domain operations, then the minimum schema and policy needed. Background
work goes through `pg-boss`; split a separate worker process only when lifecycle,
credentials, or retries diverge from web requests.
