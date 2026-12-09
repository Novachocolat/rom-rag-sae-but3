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
- Logging out clears the React Query cache and the Redux state, so the next
  account on a shared browser never sees the data of the previous one.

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

- Prisma error metadata (model, operation, columns) is never sent to the client.
- Only 5xx errors are logged with their stack; a 4xx is logged as a one-line
  warning, so a flood of failed logins cannot bloat the logs.

## Development stack

`docker-compose.yml` publishes PostgreSQL and Redis on `127.0.0.1` only, and
Redis requires `REDIS_PASSWORD`: on a shared network (school Wi-Fi), no other
machine can read the sessions stored in Redis.
