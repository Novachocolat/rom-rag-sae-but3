# Security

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

## Authentication

- Every route except `/health`, `/auth/signup`, `/auth/login` and `/auth/logout`
  goes through `requireAuth`, including the shared `.dat` catalogs (`/dat*`,
  `/platforms`). On `POST /dat/upload`, `requireAuth` runs before the raw body
  parser, so an anonymous client never gets 50 MB parsed.
- An unknown email at login still verifies a dummy Argon2id hash (computed once
  at startup): the error is the same as for a wrong password, and so is the
  response time, so the login does not reveal which emails have an account.
- Logging out empties the session query (so the protected routes redirect to
  `/login`), drops every other React Query entry and resets the Redux state: the
  next account on a shared browser never sees the data of the previous one.

## Rate limiting

Fixed-window counters in Redis (`INCR` + `EXPIRE NX`,
`backend/src/middleware/rate-limit.middleware.ts`), answering `429 RATE_LIMITED`
with a `Retry-After` header:

| Counter                      | Limit                                                 |
| ---------------------------- | ----------------------------------------------------- |
| Login, per address           | 50 attempts / 15 min                                  |
| Login, per address and email | 5 attempts / 15 min, cleared by a success             |
| Signup, per address          | 20 / hour                                             |
| AI work, per user            | 10 requests / min (identify, batch, backfill, detect) |

Behind the Vite proxy, every user of the UI reaches the backend from the same
address: the per-address limits are loose on purpose (a demo creates several
accounts from one machine), and the per-account counter is the real guard
against password guessing.

The background AI jobs (batch identification, embedding backfill, collection
detection) also run at most once per user at a time: a second request answers
`409` instead of sending the same work to Ollama twice.

## ROM library

User paths are resolved against `ROM_LIBRARY_ROOT` and rejected when they escape
it (`../`). Browsing a folder and choosing a scan root also compare **real**
paths, so a symlink inside the library that leads outside of it is refused.

## Errors and logs

- Prisma error metadata (model, operation, columns) is never sent to the client;
  it stays in the server log (`prismaMeta`) for debugging.
- Only 5xx errors are logged with their stack; a 4xx is logged as a one-line
  warning, so a flood of failed logins cannot bloat the logs.

## Development stack

`docker-compose.yml` publishes PostgreSQL and Redis on `127.0.0.1` only, and
Redis requires `REDIS_PASSWORD`: on a shared network (school Wi-Fi), no other
machine can read the sessions stored in Redis.

The backend, frontend and docs are published on `BIND_ADDRESS` (`127.0.0.1` by
default). Setting `BIND_ADDRESS=0.0.0.0` opens them to the network for a demo
from another machine; PostgreSQL and Redis stay local either way.

The Redis password is passed on the `redis-server` command line, so
`docker inspect` shows it. Moving it to an environment variable would not hide
it (`docker inspect` lists those too, `REDISCLI_AUTH` included), and reading
either requires access to the Docker daemon of the machine. A Docker secret
would be the fix for a production stack.

## Data ownership (US-6.2)

Every ROM, scan, collection, proposal and embedding belongs to one user. Each
authenticated route reads the user from the session (`res.locals.userId`, never
from the request) and passes it to a query that filters on it. Another user's
resource answers `404`, the same as an unknown one, so its existence is not
revealed either.

| Route                                     | Scoped by                                                            | Proven by                                                      |
| ----------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------- |
| `GET /roms`, `GET /roms/export`           | `romWhere` (`userId`), also with `collectionId`                      | `rom.storage.test.ts`, `rom.storage.search.test.ts`            |
| `GET /roms/:id`                           | `findRomDetail(id, userId)`                                          | `rom.routes.test.ts` (foreign ROM → 404)                       |
| `POST /scans`, `GET /scans`               | `createScanJob` / `listScanJobs` (`userId`)                          | `scan-job.storage.test.ts`                                     |
| `GET /scans/:id`, `DELETE /scans/:id`     | `findScanJob(id, userId)`, live progress checks its owner            | `scan.routes.test.ts` (scan of someone else → 404)             |
| `POST /ai/roms/:id/identify`              | `identifyStoredRom` checks the ROM owner                             | `ai-identification.service.test.ts` (foreign ROM → 404)        |
| `POST /ai/roms/identify-batch`            | `listUnidentifiedRomIds(userId)`                                     | `rom.storage.test.ts`                                          |
| `GET /ai/proposals`                       | `listProposals` (`rom: { userId }`)                                  | `ai-proposal.storage.test.ts`                                  |
| `POST /ai/proposals/:id/review`           | `reviewProposal` checks the ROM owner                                | `ai-identification.service.test.ts` (foreign proposal → 404)   |
| `POST /ai/proposals/review-batch`         | `listPendingProposalIds(userId)`, then `reviewProposal`              | `ai-proposal.storage.test.ts`                                  |
| `POST /ai/embeddings/backfill`, `/status` | `findRomsWithoutEmbedding` / `countEmbeddings` (`userId`)            | `embedding.storage.test.ts`                                    |
| `POST /collections/detect`                | `listRomsForGrouping(userId)`, neighbours of the same owner only     | `embedding.storage.integration.test.ts`                        |
| `GET /collections/duplicates`             | `listRomsForGrouping(userId)`                                        | `collection.storage.test.ts`                                   |
| `GET /collections`, `/proposals`          | `listCollections` / `listPendingGroupingProposals` (`userId`)        | `collection.storage.test.ts`                                   |
| `GET /collections/:id`                    | `getCollectionWithRoms(userId, id)`                                  | `collection.storage.test.ts` (collection of someone else)      |
| `POST /collections`, `PATCH /:id`         | `assertOwned` on the collection, `assertRomsOwned` on each added ROM | `collection.storage.test.ts`, `.integration.test.ts`           |
| `POST /:id/merge`, `/accept`, `DELETE`    | `assertOwned` on every collection involved, before any write         | `collection.storage.test.ts` (nothing written for a foreigner) |
| `GET /metrics`                            | Vector count per user; the inference counters are global aggregates  | `embedding.storage.test.ts`                                    |

Shared on purpose: the `.dat` catalogs and platforms (`/dat*`, `/platforms`),
and the ROM library folder (`/library/browse`), which is one mount for every
user; the ROM rows created by a scan still belong to the user who ran it.
