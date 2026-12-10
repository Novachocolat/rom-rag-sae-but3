# Changelog

**All notable changes to this project are documented here.**

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Please, follow these types of changes:

- `Added` for new features.
- `Changed` for changes in existing functionality.
- `Deprecated` for soon-to-be removed features.
- `Removed` for now removed features.
- `Fixed` for any bug fixes.
- `Security` in case of vulnerabilities.

_The changelog must only be updated at the end of the day or when a sprint is
completed, **not at every single commit!**_

## [Unreleased] - 2026-12-08

### Added

- Rate limiting (US 6.2): a homemade fixed-window limiter in Redis answers
  `429 RATE_LIMITED` with `Retry-After` on login (per IP and per email), signup
  (per IP), `identify-batch`, `embeddings/backfill` and `collections/detect`
  (per user)
- `startExclusiveJob`: a second identification batch or embedding backfill of
  the same user answers `409` while the first one runs, like the detection
- Production stack (US 6.3): a multi-stage `Dockerfile` (`node:24-alpine`,
  non-root), `docker-compose.prod.yml`, `.env.prod.example` and
  `npm run docker:prod:logs`. The backend serves the built frontend, runs
  `prisma migrate deploy` at startup, and is only published on `127.0.0.1`
  (ADR-014)
- `docs/SECURITY.md` covers path confinement, the read-only mount, Argon2id,
  sessions, ownership checks route by route, rate limiting, Zod, raw SQL,
  Helmet, CORS, error disclosure, secrets and the accepted limits
- The CI `docker-build` job also validates the production compose file and
  builds the production image

### Changed

- The `/api/dat*` and `/api/platforms` routes require a session;
  `scripts/import-dat.*` log in first (demo user, or `DAT_USER_EMAIL` /
  `DAT_USER_PASSWORD`)
- A missing HNSW index stops the backend in production, before it listens; it is
  still only logged in development
- Helmet no longer sends HSTS nor `upgrade-insecure-requests`, meaningless on
  plain HTTP

### Security

- An unknown email costs one Argon2 verification at login, so the response time
  no longer tells which accounts exist
- `/api/library/browse` compares real paths: a symlink inside the library can no
  longer list a folder outside it
- Prisma error metadata (table and column names) is logged, no longer sent to
  the client

## [Unreleased] - 2026-11-24

### Added

- `ROM_HOST_DIR` chooses the host folder mounted read-only on `/roms`, instead
  of the fixed `./dataset/roms`
- Import a `.dat` catalog from **Settings**, through
  `POST /api/dat/upload?fileName=` (raw body, 50 MB at most)
- Export the library or one collection as CSV or JSON, through
  `GET /api/roms/export?format=csv|json[&collectionId=]`; the CSV starts with a
  BOM for Excel and neutralizes cells a spreadsheet would run as formulas
- Incremental scan: `incremental: true` on `POST /api/scans` (checked by default
  on the scan page) only processes new or modified files
- Bulk review: `POST /api/ai/proposals/review-batch` applies one review to every
  pending proposal at or above `minConfidence`, and the review page gets an
  "Accept all ≥ 90%" button
- Bruno requests for the new routes

### Changed

- `importDatFile` delegates to `importDatContent`, shared with the upload route

## [Unreleased] - 2026-10-07

### Added

- Add collection and duplicate detection: catalog families and identical base
  titles without any model call, then semantic clusters confirmed by the LLM
  with the versioned `grouping` prompt, each answer kept as a `GROUPING`
  proposal; exact and header duplicates are reported apart. Exposed by the
  `/api/collections` routes (detect, list, duplicates, detail, create, update,
  merge, delete), documented in `docs/AI.md`
- Add the ROM detail page (`/roms/:id`) with metadata, whole-file and data-only
  fingerprints, a plain-language explanation of `headerBytesSkipped`, the
  matched DAT entry and the AI proposal history, backed by `GET /api/roms/:id`
- Add `ConfidenceBadge` (gauge, level and raw score), `ProposalCard` (proposed
  fields, reasoning, model, prompt version, accept/reject) and `OllamaStatus`
  components, plus `AiButton`, which disables any inference action with an
  explanatory tooltip while Ollama is down
- Add frontend hooks `useIdentifyWithAi`, `useProposals`, `useReviewProposal`,
  `useOllamaStatus`, `useHealth` and `useRom`
- Add AI-assisted identification of `UNIDENTIFIED` ROMs with human review:
  coherence checks, confidence threshold, Redis cache, proposal storage, and the
  `/api/ai` routes (identify, identify-batch, proposals, review), documented in
  `docs/AI.md`
- Add versioned prompt files (`identification`, `grouping`, `summary`) with
  `prompts/README.md` and a prompt loader
- Add the Ollama adapter: a single resilient HTTP transport (timeout, retries
  with backoff), one error class per failure mode, LLM and embedding clients,
  and `/api/version` and `/api/tags` health probes
- Add `AppError` factories for `413`, `502` and `504`
- Add a headerless NES `.dat` catalog and the sprint 4 monitoring notes

### Changed

- `GET /api/ai/proposals` accepts `romId` and `status=ALL`, and a proposal now
  exposes `reviewedAt`
- The header's Ollama indicator follows the health probe instead of a hard-coded
  constant; the health report is polled every 10 seconds and on window focus,
  and is still read when the API answers `503`
- Library rows link to the ROM detail page and show the confidence badge instead
  of a bare percentage
- `GET /api/health` reports Ollama and answers `200` with a `degraded` status
  when only Ollama is down

### Fixed

- Remove a duplicate rule in the commitlint configuration

## [Unreleased] - 2026-09-28

### Added

- Add scan orchestration, Redis-backed progress tracking, and a job runner, with
  `scan.routes`, `rom.storage`, `scan-job.storage` and `scan-progress.storage`
- Add the library and scan pages with filters, an identification status badge
  and live scan progress, backed by `GET /api/roms` and `GET /api/platforms`
- Add a `normalizedName` column on DAT entries for name-based identification,
  and broken, truncated and duplicate ROM samples to the test dataset
- Add shadcn UI components and functional login/signup pages
- Add a GitHub Actions workflow to deploy the user documentation site online
- Add `.github/ISSUE_TEMPLATE.md` and sprint 3 monitoring notes

### Changed

- Move `docs-user` workspace to `docs/user`
- Translate backend logs and error messages to English

### Fixed

- Normalize `relativePath` to POSIX separators across scan/storage code so paths
  stay consistent on Windows (Issue MIYACO-001)

### Removed

- Remove a duplicate ADR-010 file

## [Unreleased] - 2026-09-23

### Added

- Add session-based authentication (signup/login/logout/me) with opaque Redis
  sessions, Argon2id password hashing, and `docs/SECURITY.md`
- Add recursive directory scan (`filesystem.storage`), MD5/SHA1 file
  fingerprinting, ROM extension/magic-byte identification, and
  `GET /api/library/browse`
- Add a `.dat` catalog XML parser pipeline (`fast-xml-parser`), DAT
  import/storage services, and DAT routes
- Add ROM identification via DAT cascade matching and No-Intro title
  normalization
- Add the Astro Starlight user documentation site (`docs-user` workspace,
  ADR-013)

## [Unreleased] - 2026-09-20

### Added

- Add the full Prisma schema (users, ROMs, DAT entries, scans, sessions) with a
  `pgvector` HNSW index, a follow-up migration adding SHA1/MD5 data columns, and
  seed data
- Add a centralized Zod `env` schema for Ollama/Redis/library configuration,
  mount the ROM library read-only in `docker-compose.yml`, and add
  `.github/CODEOWNERS`
- Add ADR-009 (SonarQube), ADR-010 (EmbeddingGemma vectors in pgvector), ADR-011
  (opaque Redis sessions with Argon2id), ADR-012 (in-process job with Redis
  progress, no BullMQ), and Mermaid diagrams in `ARCHITECTURE.md` /
  `DATA_MODEL.md`
- Add NES, SNES and Game Boy Advance `.dat` catalogs

### Fixed

- Fix corrupted MegaDrive ROM samples in `dataset/roms`
- Fix `ProtectedRoute.tsx` casing to avoid a Git case-rename issue on Windows

## [Unreleased] - 2026-09-16

### Added

- Add `AppLayout` (sidebar + header with Ollama status and logged-in user) and
  `HealthPanel` UI component polling `GET /api/health` every 30s
- Add frontend auth hooks: `useMe`, `useLogin`, `useSignup`, `useLogout` (React
  Query, `/auth/*` routes)
- Add `router.tsx` with public routes (`/signup`, `/login`), a `ProtectedRoute`
  guard, and a catch-all redirect to `/`
- Add `queryClient` (React Query) and `store` (Redux Toolkit, empty reducer for
  now) providers
- Add typed `apiClient` (fetch wrapper with credentials, JSON parsing) and
  frontend `ApiError` class derived from the shared `apiErrorSchema`
- Add Express secure configuration (`helmet`, `cors` with credentials,
  `cookie-parser`) and the `rootRouter` barrel in `app.ts`
- Add tests for `error.middleware`, `not-found.middleware`,
  `request-id.middleware`, `validate.middleware`, `logger`, `routes/index`, and
  `app.ts`
- Add CSS theme variables (light/dark) in `index.css`

### Changed

- Rewrote `App.tsx` to delegate to `AppLayout`/`HealthPanel` instead of holding
  markup directly
- Updated `vite.config.ts` to proxy `/api` to the backend and to read `.env`
  files from the monorepo root
- Renamed `shared/src/types/api.ts` to `api.types.ts`

## [Unreleased] - 2026-09-14

### Added

- Add `AppError` class with factories for common HTTP errors (`notFound`,
  `badRequest`, `unauthorized`, `conflict`, `serviceUnavailable`)
- Add a structured JSON `logger` (`debug`/`info`/`warn`/`error`, filtered by
  `NODE_ENV`)
- Add `error.middleware`, `not-found.middleware`, `request-id.middleware`
  (per-request UUID + `X-Request-Id` header), and `validate.middleware` (Zod
  body/query/params validation)
- Add `apiErrorSchema` in `@repo/shared/schemas` for the
  `{ error: { code, message, details?, requestId } }` envelope

### Changed

- Renamed `shared/src/schemas/env.ts` to `env.schema.ts`

## [Unreleased] - 2026-09-12

### Added

- Add an Express server with default configuration (helmet, CORS, JSON)
- Add `GET /api/health` endpoint to get a per-dependency (PostgreSQL, Redis)
  health state of the backend server
- Add root devDependencies (concurrently + yaml for workflows) + Docker scripts
- Add docker-compose services to build the monorepo
- Add a test `User` model + initial Prisma migration to see if PostgreSQL is
  healthy
- Add README.md with team members, stack, getting started, ...

### Changed

- Updated docs
- `shared/types` and `shared/schemas` moved into `shared/scr` for functional
  build
- Renamed files (e.g. `health.test.ts` -> `health.routes.test.ts`)
- TypeScript is now set to version 6.0.3 for the whole monorepo

### Removed

- Empty backend files (`/service/core.ts`, `/service/utils.ts`,
  `/storage/base.ts`, `/client/llm.ts`, `/client/embedding.ts`,
  `/client/base.ts`)
- Empty Nginx configuration file
- Empty Dockerfile-s in `backend` and `frontend`
- Removed string interpolation in `.env.example` as dotenv does not interpolate
  strings (Docker does!)

### Fixed

- Fixed typos in `.dat` file names

## [Unreleased] - 2026-09-10

### Added

- New documentation (ADRs, README, CONVENTIONS, CHANGELOG, etc.) files for
  easier management
- Bruno collection to test API requests with a development environment
- Simple dataset with 3 example `.dat` files (Game Boy, Nintendo 64, Wii)

### Changed

- Move `envSchema` to `@repo/shared`
- Documented `.editorconfig` for the team's knowledge

## [Unreleased] - 2026-09-09

### Added

- GitHub Actions workflow with configured Pull Request checks
- Pull Request template for GitHub

## [Unreleased] - 2026-09-07

### Added

- Monorepo scaffolding (shared/backend/frontend workspaces)
- Prettier, oxlint, Husky, commitlint setup
- Docker Compose for dev and prod, Nginx reverse proxy
- Prisma + PostgreSQL + Redis backend scaffold
