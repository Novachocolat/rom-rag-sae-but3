<div align="center">

# 🕹️ ROM RAG (Retrieval-Augmented Generation)

[![CI](https://github.com/Novachocolat/rom-rag-sae-but3/actions/workflows/docs-deploy.yml/badge.svg)](https://github.com/Novachocolat/rom-rag-sae-but3/actions/workflows/docs-deploy.yml)
[![CI](https://github.com/Novachocolat/rom-rag-sae-but3/actions/workflows/pr-checks.yml/badge.svg)](https://github.com/Novachocolat/rom-rag-sae-but3/actions/workflows/pr-checks.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A **video game ROM (Read-Only Memory) library manager 🕹️**: it searches through
a local directory, identifies ROM files (Game Boy `.gb`, Game Boy Color `.gbc`,
Game Boy Advance `.gba`, NES `.nes`, SNES `.sfc/.smc`, Mega Drive
`.md/.bin/.gen`) against
**[No-Intro Datomatic](https://datomatic.no-intro.org/index.php?page=download&s=64)**
databases, and enriches **unidentified ROMs** and **groups a game's variants**
together using **AI pre-trained models (from Ollama)**.

> **See [docs/CHANGELOG.md](./docs/CHANGELOG.md) to be up-to-date.**

</div>

## Table of contents

- [Team](#team)
- [Stack](#stack)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Repository structure](#repository-structure)
- [Dataset](#dataset)
- [Quality and CI](#quality-and-ci)
- [Documentation](#documentation)
- [License](#license)
- [Versioning](#versioning)

## Team

| Member                      | GitHub                                           | Main role                                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **David MELOCCO**           | [@ThFoxY](https://github.com/ThFoxY)             | ![Leader](https://img.shields.io/badge/role-leader-ffffff) ![Frontend](https://img.shields.io/badge/role-frontend-3b82f6) ![Docs%2FCI](https://img.shields.io/badge/role-docs/CI-d6172b)           |
| **Neda Khelifi**            | [@Nedakh1307](https://github.com/Nedakh1307)     | ![Backend](https://img.shields.io/badge/role-backend-16a34a) ![Data%2FInfra](https://img.shields.io/badge/role-data%2Finfra-f59e0b) ![Docs%2FCI](https://img.shields.io/badge/role-docs/CI-d6172b) |
| **Lysandre PACE--BOULNOIS** | [@Novachocolat](https://github.com/Novachocolat) | ![Backend](https://img.shields.io/badge/role-backend-16a34a) ![AI](https://img.shields.io/badge/role-AI-8b5cf6) ![Docs%2FCI](https://img.shields.io/badge/role-docs/CI-d6172b)                     |

### RACI matrix

**R** = Responsible (does the work)

**A** = Accountable (final owner, exactly one per row)

**C** = Consulted

**I** = Informed

| Activity                             | David | Neda | Lysandre |
| ------------------------------------ | ----- | ---- | -------- |
| **Overall architecture & ADRs**      | A     | C    | C        |
| **React UI & design system**         | A/R   | I    | I        |
| **Client state & API integration**   | A/R   | C    | I        |
| **Express REST API**                 | C     | A/R  | R        |
| **Ollama adapter & prompts**         | I     | C    | A/R      |
| **DAT file parsing**                 | I     | A/R  | C        |
| **Directory scan & hashing**         | I     | A/R  | C        |
| **PostgreSQL/pgvector schema**       | R     | A/R  | C        |
| **Redis cache & job queue**          | A/R   | C    | R        |
| **Unit tests**                       | R     | R    | R        |
| **Integration/Bruno tests**          | A/R   | R    | R        |
| **Docker & Compose**                 | C     | I    | A/R      |
| **GitHub Actions**                   | C     | C    | A/R      |
| **Documentation & CHANGELOG**        | A/R   | R    | R        |
| **Notion backlog & sprint tracking** | A/R   | C    | C        |

## Stack

| Layer         | Technologies                                                               |
| ------------- | -------------------------------------------------------------------------- |
| **Frontend**  | React 19, TanStack Query, Redux Toolkit, TailwindCSS 4, shadcn/ui          |
| **Backend**   | Node.js, Express 5, Zod, Helmet, CORS                                      |
| **Databases** | PostgreSQL 17 + pgvector, Redis 8 (ioredis), Prisma 7                      |
| **AI models** | Ollama with a LLM (`gemma4:26b`) and an embedding model (`embeddinggemma`) |
| **User docs** | Astro Starlight (`docs/user`)                                              |
| **Quality**   | TypeScript strict, Oxlint, Prettier, Vitest, Husky, commitlint             |
| **Tooling**   | npm workspaces, Docker / Docker Compose, GitHub Actions                    |

> The TypeScript/React stack (instead of a Python/Gradio stack) was approved by
> @rzct, the supervisor of the project.

## Getting started

**Prerequisites:** [Node.js](https://nodejs.org/) >= 22,
[Docker](https://docs.docker.com/get-docker/) with
[Compose v2](https://docs.docker.com/compose/), and [Git](https://git-scm.com/).

```bash
git clone https://github.com/Novachocolat/rom-rag-sae-but3.git
cd rom-rag-sae-but3

cp .env.example .env  # Fill in local values (DB, Redis, Ollama, ports...)
npm ci                # Installs the 4 workspaces (shared, backend, frontend, docs/user)
```

### With Docker

No local install of **PostgreSQL**, **Redis**, or even `npm install` is required
beyond the `npm ci` above.

```bash
npm run docker:dev        # full stack (Postgres, Redis, backend, frontend, docs), dev mode
npm run docker:dev:down   # stop the stack
npm run docker:dev:reset  # wipe volumes then restart
```

**Once started:** frontend on <http://localhost:5173>, backend on
<http://localhost:3000>, health check on <http://localhost:3000/api/health>,
user documentation on <http://localhost:4321>.

An `init` service runs once before `backend`, `frontend` and `docs`: it builds
`shared/dist`, generates the Prisma client, applies migrations, and seeds the
database. All four Node services share the same image (`Dockerfile.dev`).
`./dataset/roms` is mounted **read-only** on `/roms` (`ROM_LIBRARY_ROOT`), so
the application can never modify or delete a ROM.

**Your own ROM folder.** Set `ROM_HOST_DIR` in `.env` to the folder of your
machine to scan (e.g. `ROM_HOST_DIR=D:/Games/ROMs`, forward slashes on Windows
too), then run `docker compose up -d backend` to recreate the container. Keep
`ROM_LIBRARY_ROOT=/roms`: it is the path inside the container.

### Production stack

A local production build, with no **Nginx/reverse-proxy layer** and no TLS,
since this project is never hosted publicly (see
[CONVENTIONS.md](./CONVENTIONS.md#infrastructure) and
[ADR-014](./docs/adr/014-single-production-image-served-by-express.md)):

```bash
cp .env.prod.example .env.prod   # then replace every CHANGE_ME
npm run docker:prod              # build and start in the background
npm run docker:prod:logs         # follow the logs
npm run docker:prod:down         # stop it
```

**Once started:** the app (API and frontend) on <http://localhost:3000>, health
check on <http://localhost:3000/api/health>.

- **One container serves everything:** the root `Dockerfile` (multi-stage,
  `node:24-alpine`) builds one image in which the backend serves the built
  frontend.
- **Migrations:** the container runs `prisma migrate deploy` before starting the
  server. A missing pgvector HNSW index then stops it.
- **Seed:** a one-shot `init` service seeds the database once the app is
  healthy.
- **Network:** the app is published on `127.0.0.1` only. PostgreSQL and Redis
  are not published, and both require the passwords of `.env.prod`.
- **Swagger:** `/api/docs` is not served in production.

### Import the DAT catalogs

The database starts empty: ROMs can only be identified once the No-Intro
catalogs of `dataset/dat/` are imported. With the Docker stack running, run
**one** of these scripts from the repository root:

```bash
./scripts/import-dat.sh                                      # Linux, macOS, Git Bash
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\import-dat.ps1   # Windows
```

The script checks that Docker is running and that the backend answers, then
imports every `.dat` file not imported yet (safe to replay). On Windows, you can
also right-click `scripts/import-dat.ps1` > **Run with PowerShell**.

**From the interface.** **Settings** > **DAT catalogs** imports one `.dat` file
picked from your disk (any folder, 50 MB at most), without copying it into
`dataset/dat/`.

**Replacing a catalog.** By default, a `.dat` file whose name is already
imported is skipped, and so is a file whose content is already imported under
another name. To replace the catalogs already imported under the same file name
(for example an updated version of a `.dat`), add `-F` / `--force` (`-F` /
`-Force` for the PowerShell script):

```bash
./scripts/import-dat.sh --force
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\import-dat.ps1 -Force
```

Each existing catalog is deleted with its entries, then the file is imported
again. Two limits to know:

- A catalog that scanned ROMs are already matched against cannot be deleted
  (HTTP 409): the script reports it and leaves it untouched.
- If the import fails after the deletion, the previous catalog is gone: fix the
  file, then run the script again (without the option) to import it.

**Another backend.** To import into a backend that does not run in this Docker
stack (remote, or `npm run dev` with only PostgreSQL in Docker), set `API_URL`
to its API, for example
`API_URL=http://localhost:3000/api ./scripts/import-dat.sh` (PowerShell:
`-ApiUrl` or `$env:API_URL`). The Docker checks are then skipped, only the
backend `/health` answer is required.

## Scripts

| Command                                              | Effect                                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`                                        | Runs `shared`, `backend`, `frontend` and `docs` in parallel.                  |
| `npm run build`                                      | Builds every workspace.                                                       |
| `npm run build:shared`                               | Builds `shared/` only.                                                        |
| `npm test`                                           | Runs Vitest across all workspaces.                                            |
| `npm run lint` / `lint:fix`                          | Oxlint, with or without autofix.                                              |
| `npm run format` / `format:check`                    | Prettier, write or check-only.                                                |
| `npm run ts:check`                                   | Type-checks the three `tsconfig` projects.                                    |
| `npm run db:generate`                                | Generates the Prisma client.                                                  |
| `npm run db:migrate`                                 | Creates/applies Prisma migrations (dev).                                      |
| `npm run db:seed`                                    | Seeds the database (safe to replay).                                          |
| `npm run db:studio`                                  | Opens Prisma Studio.                                                          |
| `npm run docker:dev` / `:down` / `:reset`            | Starts/stops/resets the dev stack.                                            |
| `npm run docker:prod` / `:logs` / `:down`            | Starts/follows/stops the production stack (reads `.env.prod`).                |
| `./scripts/import-dat.sh` / `scripts\import-dat.ps1` | Imports the `dataset/dat/` catalogs not imported yet (`-F` forces replacing). |

## Repository structure

```
shared/                   Zod schemas and types shared by frontend/backend
  src/schemas/              Validated data shapes (env, user, dat, scan...)
  src/types/                Types inferred from the schemas (z.infer)
backend/
  prisma/                   Schema, migrations and seed
  src/
    client/                 Ollama adapters (LLM, embedding)
    service/                Pure business logic
    storage/                Prisma, pgvector queries, Redis, node:fs
    routes/                 Express route handlers
    middleware/             Request ID, auth, validation, errors
    lib/                    Wrappers around external clients (Prisma, Redis...)
frontend/
  src/
    app/components/ui/      shadcn-generated components (regenerated, not hand-edited)
    app/components/pages/   Pages (login, signup, settings...)
    app/hooks/              React Query hooks, one folder per feature
docs/
  adr/                      Architecture Decision Records
  monitoring/               Sprints and User Stories (DoR/DoD)
  user/                     User documentation site (Astro Starlight)
dataset/
  dat/                      No-Intro .dat catalogs (versioned)
  roms/                     (legally) acquired ROMs for testing directory scans
scripts/                    One-click helpers (import-dat.sh / import-dat.ps1)
prompts/                    Versioned prompts consumed by the backend
```

## Dataset

`dataset/dat/` holds seven real **No-Intro `.dat` catalogs (Logiqx XML)** (Game
Boy, Game Boy Color, Game Boy Advance, NES headered and headerless, SNES, Mega
Drive) used to identify ROMs by **SHA-1, MD5 or normalized name**. Import them
with `scripts/import-dat.sh` or `scripts/import-dat.ps1` (see
[Getting started](#import-the-dat-catalogs)). Follow the
[DAT-o-MATIC configuration](./CONTRIBUTING.md#dat-o-matic-configuration) before
adding or replacing one (a replacement needs the `--force` option of the
scripts).

`dataset/roms/` holds **real ROMs**, one folder per platform, for exercising the
directory scanner; `broken/` and `duplicates/` sub-folders hold the empty,
truncated and duplicated files the scanner tests must pass.

## Quality and CI

Every change goes through a **Pull Request** into `dev`, approved by a
**codeowner**. [GitHub Actions](https://github.com/features/actions)
(`.github/workflows/pr-checks.yml`) runs on every pull request:

- **quality** — `format:check`, `lint`, `db:generate`, `ts:check`, `test`, then
  the user docs build.
- **tests & comments** — checks that any backend file added/modified under
  `backend/src/` has a co-located test and is commented.
- **docker build** — validates `docker-compose.yml` and builds `Dockerfile.dev`
  and the production `Dockerfile`.
- **assign reviewer** — automatically requests a review.

_Tests need neither PostgreSQL nor Redis: both are mocked._

A separate workflow (`.github/workflows/docs-deploy.yml`) publishes the user
documentation to GitHub Pages on every push to `main` (or `docs/deploy`)
touching `docs/user/`.

## Documentation

| Document                                       | Content                                                                     |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| [CONTRIBUTING.md](./CONTRIBUTING.md)           | Git workflow, issue lifecycle, commits, migrations, secrets, pull requests. |
| [CONVENTIONS.md](./CONVENTIONS.md)             | Code/naming conventions                                                     |
| [docs/CHANGELOG.md](./docs/CHANGELOG.md)       | Version history.                                                            |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Layers and data flow.                                                       |
| [docs/DATA_MODEL.md](./docs/DATA_MODEL.md)     | Relational and vector schema.                                               |
| [docs/AI.md](./docs/AI.md)                     | Models, prompts, output schemas, robustness, metrics (`GET /api/metrics`).  |
| [docs/SECURITY.md](./docs/SECURITY.md)         | Security and data-integrity measures.                                       |
| [docs/adr/](./docs/adr/)                       | Architecture Decision Records.                                              |
| [docs/monitoring/](./docs/monitoring/)         | Sprints and User Stories.                                                   |
| [docs/user/](./docs/user/)                     | User documentation site (Astro Starlight, ADR-013).                         |

> **All documentation was supervised and reviewed by Claude to ensure team's
> productivity and comprehension.**

## License

The source code and documentation written for this project are released under
the [MIT License](./LICENSE). This license does **not** cover:

- **ROMs:** this license grants no rights over any game. Only use dumps you are
  legally allowed to hold.
- **No-Intro `.dat` catalogs** (`dataset/dat/`): they come from the
  [No-Intro](https://datomatic.no-intro.org/) project and keep its terms.
- **AI models** (`gemma4:26b`, `embeddinggemma`): they are not part of this
  repository. Ollama serves them through its HTTP API, from a separate server,
  and each model keeps its own license.
- **Third-party dependencies:** each package keeps its own license.

**Nintendo**, **Sega** and all game titles are trademarks of their respective
owners. **This is a student project, not affiliated with or endorsed by them.**

> **This public repository will be made private once the evaluation is done.**

## Versioning

**See [docs/CHANGELOG.md](./docs/CHANGELOG.md) to be up-to-date.**
