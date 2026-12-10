# Production image, run by docker-compose.prod.yml (the dev image is Dockerfile.dev)
# One Node process serves both the API and the built frontend: no Nginx, no TLS
# (CONVENTIONS.md, Infrastructure). Build tools never reach the final image.

# 1. Every dependency, dev ones included, to build the workspaces
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY docs/user/package.json docs/user/
RUN npm ci --ignore-scripts

# 2. Builds shared, the Prisma client, the backend and the frontend. Also the
# target of the `init` service, which runs the seed with tsx from the sources
FROM deps AS build
COPY tsconfig.base.json tsconfig.json ./
COPY shared shared
COPY backend backend
COPY frontend frontend
COPY prompts prompts
# prisma.config.ts reads DATABASE_URL, but generating the client never connects
ARG DATABASE_URL=postgresql://placeholder:placeholder@localhost:5432/placeholder
# The frontend calls the API on its own origin, since the backend serves both
ENV VITE_API_URL=/api
RUN npm run build -w @repo/shared \
 && npm run db:generate -w @repo/backend \
 && npm run build -w @repo/backend \
 && npm run build -w @repo/frontend

# 3. Runtime dependencies of shared and backend only. `npm ci --workspace`
# would still install the dependencies of every workspace (Astro, Vite...), so
# the other workspaces are dropped first; the lockfile still pins the versions.
# The Prisma CLI is a peer dependency of @prisma/client, hence present: its
# schema engine is downloaded now, not at every start of the container
FROM node:24-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
RUN npm pkg set workspaces[0]=shared workspaces[1]=backend \
 && npm pkg delete workspaces[3] workspaces[2] \
 && npm install --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm rebuild @prisma/engines

# 4. Final image: compiled code, its dependencies, the migrations and the prompt files
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/shared/package.json shared/
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/backend/package.json /app/backend/prisma.config.ts backend/
COPY --from=build /app/backend/prisma backend/prisma
COPY --from=build /app/backend/dist backend/dist
COPY --from=build /app/frontend/dist frontend/dist
# Loaded at runtime by prompt-loader.service.ts (backend/dist/service/../../../prompts)
COPY --from=build /app/prompts prompts

# Never run as root: the files above stay owned by root, so read-only for the app
USER node
WORKDIR /app/backend
EXPOSE 3000
# Applies the pending migrations (HNSW index included) before serving: the
# server never starts on a schema older than its code
CMD ["sh", "-c", "npm run db:deploy && exec node dist/server.js"]
