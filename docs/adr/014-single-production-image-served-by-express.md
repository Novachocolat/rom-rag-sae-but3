# ADR-014: Single production image, the backend serves the frontend

**Date:** 2026-12-08

**Status:** Proposed

**Reviewer(s):** @ThFoxY, @Novachocolat

## Context

**Why is this decision necessary?**

- `docker-compose.prod.yml` and `.env.prod` were empty, and no production
  `Dockerfile` existed (US 6.3).
- In development the frontend is served by Vite (port 5173), which proxies
  `/api` to the backend. In production a built frontend (`frontend/dist`) needs
  a server too.
- [CONVENTIONS.md](../../CONVENTIONS.md#infrastructure) forbids Nginx, a reverse
  proxy or TLS: the project is assessed locally, never hosted. A static server
  must stay "as simple as the dev setup".
- The schema must be migrated before the backend serves requests, and the
  pgvector HNSW index comes from a hand-written migration that a careless
  `prisma migrate dev` drops (see CONTRIBUTING.md, Database migrations).

## Decision

**What has been decided**

- **One multi-stage image** (`Dockerfile`, `node:24-alpine`):
  - `deps` installs every dependency;
  - `build` builds `shared`, the Prisma client, the backend and the frontend;
  - `prod-deps` installs the runtime dependencies of `shared` and `backend`
    only;
  - `runtime` keeps the compiled code, the migrations and the prompts. It runs
    as the `node` user with `NODE_ENV=production`.
- **Express serves the frontend** (`routes/frontend.routes.ts`, production
  only):
  - the hashed assets with a long cache;
  - `index.html` (uncached) for every other page, so React Router resolves the
    path.

  API and pages share one origin, so the session cookie needs no CORS. An
  unknown `/api/*` route or a missing asset still answers the JSON 404.

- **Migrations at startup:** the container runs `prisma migrate deploy` before
  `node dist/server.js`. The Prisma CLI is a peer dependency of
  `@prisma/client`, so it is in the runtime image anyway. Its schema engine is
  downloaded at build time (`npm rebuild @prisma/engines`), never at startup.
- **The seed** (platforms, demo user, catalogs) runs in a one-shot `init`
  service, started from the `build` stage (it needs `tsx` and the sources) once
  the app is healthy.
- **A missing HNSW index is fatal in production** (`checkHnswIndex`). The index
  is part of the deployed migrations, so its absence means the database is not
  in the state they define. In development it is only logged.
- **Only the app is published, on `127.0.0.1:${PORT}`.** PostgreSQL and Redis
  have their own passwords and are not published.

## Consequences

**Assets and risks (if any)**

- Asset(s):
  - one image and one port;
  - no Nginx or static-server configuration to maintain;
  - no CORS in production;
  - the server can never run on a schema older than its code.
- Risk(s):
  - the backend also spends time serving static files. That is negligible for
    one local user, but would be a reason to add a static server if the app were
    ever hosted;
  - the image is bigger than strictly needed, because the Prisma CLI and its
    engine ship with it;
  - on the very first start, the app answers a few seconds before the `init`
    seed has created the platforms.
