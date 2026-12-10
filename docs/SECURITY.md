<!-- What has been implemented to reduce vulnerabilities, ensure security and data integrity -->

# Security

ROM RAG runs **locally only**: one machine, a few trusted users, no public
hosting, no TLS (see [CONVENTIONS.md](../CONVENTIONS.md#infrastructure)). The
threats taken into account are the ones that remain in that setting:

- a hostile path or file name reaching the file system;
- a user reading or changing another user's data;
- brute force on the login form;
- a client flooding the slow AI routes;
- data leaking through errors or logs.

## Directory traversal and confinement to `ROM_LIBRARY_ROOT`

Every path a user sends (`/library/browse?path=`, `POST /scans { path }`) is
relative to `ROM_LIBRARY_ROOT` and goes through
`backend/src/storage/filesystem.storage.ts`, the only backend file allowed to
touch `node:fs`.

| Guard                 | Where                                                                  | What it stops                                                                                                              |
| --------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `resolveWithinRoot`   | every function of the module                                           | `..`, `../..`, absolute paths, traversal hidden in a nested path, sibling folders sharing the root's prefix (`/roms-evil`) |
| `realpath` comparison | `isLibraryDirectory` (scan root), `listSubdirectories` (folder picker) | a symlink inside the library that points outside of it                                                                     |
| `lstat`, never `stat` | `walkDirectory`, `listSubdirectories`                                  | following a symlink while scanning, and symlink loops                                                                      |
| Bare file name        | `resolveDatFilePath`, `POST /dat/upload` (`path.basename`)             | a catalog name used to read a file outside `dataset/dat/`                                                                  |

A refused path answers `400 INVALID_PATH` (`PathTraversalError`), never a 500.
`filesystem.storage.test.ts` covers the hostile cases (`..`, `../..`, absolute
paths, `%2e%2e`, symlinks leading outside the root).

## Read-only library

The ROM folder is mounted with `:ro` on `/roms`, in `docker-compose.yml` and in
`docker-compose.prod.yml`. Even a bug or an injection in the backend cannot
modify or delete a ROM of the user: the kernel refuses the write. The scanner
only ever opens files for reading.

## Passwords: Argon2id

`backend/src/service/auth.service.ts` hashes passwords with Argon2id
(`@node-rs/argon2`).

- **Parameters:** OWASP's first recommended profile, 19 MiB of memory, 2 passes,
  1 lane. A hash takes about 10 ms: costly for an offline brute force, fast
  enough for a login form.
- **Salting:** every hash has its own random salt, so two identical passwords
  never share a hash.
- **Minimum length:** 12 characters (`signupSchema`).
- **Login answer:** a wrong email and a wrong password both answer the same
  `401 INVALID_CREDENTIALS`.
- **Login timing:** an unknown email still costs one Argon2 verification,
  against a dummy hash (`verifyPasswordOrDummy`). Otherwise the response time
  (about 1 ms against about 10 ms) would tell which emails have an account.
- **No leak through the API:** `passwordHash` never leaves the backend.
  Responses go through `toPublicUser` / `publicUserSchema`.

## Sessions: opaque tokens in Redis

See [ADR-011](./adr/011-opaque-redis-sessions-with-argon2id.md).

- **The token:** a session is 32 random bytes (`createSessionToken`), stored in
  Redis as `session:<token> -> userId` with a TTL (`SESSION_TTL_SECONDS`). It
  carries no data, so leaking its format reveals nothing.
- **Revocation:** logout deletes the key at once, unlike a JWT that stays valid
  until it expires.
- **Cookie:** `HttpOnly` (unreadable from JavaScript, so out of reach of an XSS)
  and `SameSite=Lax` (not sent by a cross-site POST, so no CSRF on the mutating
  routes).
- **`Secure` is off on purpose:** the app is served over plain HTTP on
  localhost, where a `Secure` cookie would never be sent.
- **Sliding expiration:** `requireAuth` renews the TTL on each authenticated
  request.

## Ownership checks

Every user only sees and changes their own data. The check is done in the
storage layer, with `userId` in the `where` clause. A resource of another user
answers **404**, exactly like a missing one, so its existence is not revealed
either.

| Routes                                                                                                   | Guard                                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET /roms`, `GET /roms/export`, `GET /roms/:id`                                                         | `listRoms` / `listRomsForExport` filter on `userId`; `findRomDetail(id, userId)`                                                   |
| `POST /scans`, `GET /scans`, `GET /scans/:id`, `DELETE /scans/:id`                                       | `createScanJob(userId)`; `findScanJob(id, userId)`; the live progress in Redis carries its `userId` and is compared to the session |
| `POST /ai/roms/:id/identify`, `POST /ai/roms/identify-batch`                                             | `identifyStoredRom` refuses a ROM whose `userId` differs; the batch lists the user's ROMs only                                     |
| `GET /ai/proposals`, `POST /ai/proposals/:id/review`, `POST /ai/proposals/review-batch`                  | filter on `rom.userId`; `reviewProposal` checks `proposal.rom.userId`                                                              |
| `POST /ai/embeddings/backfill`, `GET /ai/embeddings/status`, `GET /metrics` (vector count)               | the user's ROMs only                                                                                                               |
| `GET /collections`, `GET /collections/duplicates`, `GET /collections/proposals`                          | filter on `userId` (on `collection.userId` for the proposals)                                                                      |
| `GET`, `PATCH`, `DELETE /collections/:id`, `POST /collections/:id/merge`, `POST /collections/:id/accept` | `assertOwned` / `getCollectionWithRoms(userId, id)`; a merge checks **both** collections                                           |
| `POST /collections`, `PATCH /collections/:id` (added ROMs)                                               | `assertRomsOwned`: a collection only ever holds its owner's ROMs                                                                   |
| `POST /collections/detect`                                                                               | the user's ungrouped ROMs only; `findNearest` compares a ROM with the ROMs of its own owner                                        |

`getMemberSimilarities` (`embedding.storage.ts`) has **no owner filter of its
own**. Its only caller, `toCollectionDetail`, gives it the members returned by
`getCollectionWithRoms(userId, id)`, which throws `COLLECTION_NOT_FOUND` for a
foreign collection first. The "ownership" block of `collection.routes.test.ts`
checks that it is never called for a foreign collection, on the 4 routes that
reach it.

**Shared data.** The `.dat` catalogs and the platforms are common to every user
(a catalog describes games, not a library). Every route on them requires a
session (`/dat`, `/dat/import`, `/dat/upload`, `/dat/:id`, `/platforms`). There
is no administrator role (see [Accepted limits](#accepted-limits)).

## Rate limiting

A homemade fixed-window limiter, with no dependency
(`middleware/rate-limit.middleware.ts`, `storage/rate-limit.storage.ts`). One
Redis transaction per request: `INCR` on `ratelimit:<limiter>:<subject>`, then
`EXPIRE NX`, so the expiry is set once per window and a client retrying in a
loop cannot extend it. Over the limit, the route answers `429 RATE_LIMITED` with
a `Retry-After` header. Every response also carries `RateLimit-Limit`,
`RateLimit-Remaining` and `RateLimit-Reset`.

| Route                          | Counted per        | Limit       |
| ------------------------------ | ------------------ | ----------- |
| `POST /auth/login`             | IP                 | 20 / 15 min |
| `POST /auth/login`             | email (lowercased) | 10 / 15 min |
| `POST /auth/signup`            | IP                 | 10 / hour   |
| `POST /ai/roms/identify-batch` | user               | 6 / 10 min  |
| `POST /ai/embeddings/backfill` | user               | 6 / 10 min  |
| `POST /collections/detect`     | user               | 6 / 10 min  |

The two login limiters block two different attacks: many passwords tried from
one machine (per IP), and one account attacked from many machines (per email).
The IP limiter runs before validation and counts even malformed bodies; the
email limiter runs after it, so `Bob@x.com` and `bob@x.com` share one counter.

**Concurrency is a separate guard.** `startExclusiveJob` (`lib/job-runner.ts`)
refuses a second identification batch, backfill or detection of the same user
while the first one runs (`409 *_ALREADY_RUNNING`). Without it, two runs would
send the same ROMs to Ollama twice and create duplicate proposals or
collections. The limiter bounds the **cadence**, the guard bounds the
**concurrency**: neither replaces the other.

If Redis is unreachable, the limiter lets the request through and logs a
warning. Losing the limiter must not take the whole API down (sessions need
Redis anyway, so login is unusable in that case).

## Input validation (Zod)

- **Every input is validated.** Body, query and params of every route go through
  `validate({ body, query, params })` with a Zod schema of `shared/src/schemas`.
  The parsed value **replaces** the raw one, so a handler only ever sees
  coerced, typed and bounded data: UUID ids, pagination capped at 100,
  lowercased email, minimum password length.
- **Invalid input:** `400 VALIDATION_ERROR` with the Zod issues.
- **Untrusted data inside the backend:** the LLM output is validated the same
  way (`romIdentificationSchema`, `collectionGroupingSchema`). So are a `.dat`
  file (`datFileSummarySchema`) and the environment at startup (`envSchema`: the
  backend refuses to start on a missing variable).

## Raw SQL

Prisma Client cannot read or write the `RomEmbedding.embedding` column
(`Unsupported("vector(768)")`, see ADR-007), so a few queries are written in
SQL. They all live in `backend/src/storage/embedding.storage.ts`, and nowhere
else.

- Queries are built with `Prisma.sql` / the `$executeRaw` and `$queryRaw` tagged
  templates: every value (ROM id, source text, model name, vector, `k`,
  threshold) is bound as a parameter, never concatenated into the statement.
- `$executeRawUnsafe` and `$queryRawUnsafe` are forbidden: interpolating a value
  into them is an SQL injection.
- A vector is serialized as the text literal `[0.1,0.2,...]` and passed as a
  parameter followed by `::vector`. Before that it is checked for the configured
  dimension and for non-finite values, so a malformed model answer fails instead
  of reaching the database.
- Similarity searches are scoped to the owner of the source ROM, so one user's
  library never surfaces in another's.
- A unit test (`embedding.storage.test.ts`) asserts that a hostile string ends
  up in the bound values and not in the SQL text.

## HTTP hardening: Helmet and CORS

- **Helmet** (`app.ts`) sets:
  - a Content Security Policy (`default-src 'self'`, `object-src 'none'`,
    `frame-ancestors 'self'`);
  - `X-Content-Type-Options: nosniff` and `X-Frame-Options: SAMEORIGIN`;
  - removes `X-Powered-By`.

  `upgrade-insecure-requests` and HSTS are disabled on purpose: on plain HTTP
  they would make the browser look for an HTTPS version of the app that does not
  exist.

- **CORS** only allows `CORS_ORIGIN`, with credentials. Another origin gets no
  `Access-Control-Allow-Origin` matching it, so the browser hides the response.
  In production the frontend is served by the backend itself (same origin), so
  CORS is not even involved.
- **Body size:** `express.json()` keeps its 100 kB limit. Only the authenticated
  `POST /dat/upload` reads a raw body of up to 50 MB.

## No stack trace for the client, everything in the logs

`errorMiddleware` is the last middleware:

- **What the client gets:** only
  `{ error: { code, message, details?, requestId } }`. An unknown error becomes
  `500 INTERNAL_ERROR` with a generic message. Prisma errors are translated
  (`P2002` → 409, `P2025` → 404, `P2003` → 409) **without** their metadata,
  which names tables and columns.
- **What the logs get:** the stack, the Prisma metadata, the route and the
  `requestId`, as one JSON line on stdout or stderr (`lib/logger.ts`). The same
  `requestId` is returned in the `X-Request-Id` header, so a user can quote it
  and the matching log line is found at once.
- **What is never logged:** passwords and session tokens are never logged.

## Secrets

- **Where they live:** `.env` and `.env.prod` are git-ignored. Only
  `.env.example` and `.env.prod.example`, which contain no real secret, are
  versioned.
- **No default value:** no secret has a default in the code. `envSchema` fails
  at startup instead (see [CONTRIBUTING.md](../CONTRIBUTING.md#secrets)).
- **Not in images:** `.dockerignore` keeps `.env*` (except the examples) out of
  every image. Secrets reach a container through its environment only.
- **Production database and cache:** PostgreSQL uses its own password, Redis
  requires one (`requirepass`), and both are bound to `127.0.0.1`. In
  production, Redis is not even published on the host.
- **Import scripts:** `scripts/import-dat.*` send the password through stdin
  (`.sh`) or a request body (`.ps1`), never on the command line where it would
  show in the process list.

## Accepted limits

- **No TLS:** the app is assessed on `localhost`. Exposed on a network, traffic
  and cookies would travel in clear text.
- **One IP for everyone in Docker:** behind Docker's port mapping, every client
  may share the address of the Docker gateway. The per-IP limiters then count
  the whole machine. That is acceptable on a single-user laptop, wrong behind a
  shared NAT. `trust proxy` stays off on purpose: no proxy runs in front of the
  backend, and trusting `X-Forwarded-For` would let a client pick its own IP.
- **Locking out an account:** the per-email limiter lets anyone block an
  account's logins for 15 minutes by failing on purpose. That is the usual price
  of stopping a distributed brute force; the per-IP limiter does not have that
  drawback.
- **No administrator role:** any logged-in user can import or delete a shared
  catalog. A deletion is refused while a scanned ROM still references it
  (`409 FOREIGN_KEY_CONSTRAINT`), but an unused catalog can be removed by
  anyone.
- **In-memory jobs** (ADR-012): the concurrency guards live in the process
  memory, so they only hold for a single backend instance, which is the only
  supported setup.
- **No CSRF token:** `SameSite=Lax` and JSON-only bodies are the protection. An
  old browser that ignores `SameSite` would not be protected.
- **Dev stack:** Swagger (`/api/docs`) is served outside production only, and
  PostgreSQL and Redis use default credentials. Never expose the dev stack on a
  network.
