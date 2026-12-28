# Build from the repository root (context: .): the service installs against the
# root package-lock.json and uses packages/* as workspaces.
FROM node:24 AS build
WORKDIR /usr/src/app

COPY package.json package-lock.json ./
COPY packages ./packages
COPY services/backend-api/package.json ./services/backend-api/
RUN npm ci --workspace=services/backend-api --no-audit --no-fund

COPY services/backend-api ./services/backend-api

FROM build AS build-prod
WORKDIR /usr/src/app/services/backend-api

RUN npm run build

WORKDIR /usr/src/app
COPY --chmod=755 scripts/docker/runtime-tree.sh /usr/local/bin/runtime-tree
RUN npm prune --omit=dev --workspace=services/backend-api --ignore-scripts --no-audit --no-fund \
  && runtime-tree /out services/backend-api dist

# Alpine will cause the app to mysteriously exit when attempting to register @fastify/secure-session
FROM node:24-slim AS prod

RUN apt-get update && apt-get install -y wget
WORKDIR /usr/src/app

COPY --from=build-prod /out ./
WORKDIR /usr/src/app/services/backend-api

ENV BACKEND_API_PORT=3000
