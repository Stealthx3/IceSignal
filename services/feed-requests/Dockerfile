# syntax=docker/dockerfile:1
# Build from the repository root (context: .): the service installs against the
# root package-lock.json and uses packages/* as workspaces.
FROM node:24 AS build

# Node.js uses its own CA bundle; add system certs for sites like apps.usfa.fema.gov
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt

WORKDIR /usr/src/app

ARG NPM_TOKEN

# The service's .npmrc points the optional @synzen scope at GitHub Packages.
# Without NPM_TOKEN that optional package is skipped and the build goes on.
COPY package.json package-lock.json ./
COPY services/feed-requests/.npmrc ./.npmrc
COPY packages ./packages
COPY services/feed-requests/package.json ./services/feed-requests/

RUN npm ci --workspace=services/feed-requests --no-audit --no-fund

COPY services/feed-requests ./services/feed-requests

WORKDIR /usr/src/app/services/feed-requests

RUN npm run build

FROM build AS build-prod

WORKDIR /usr/src/app
COPY --chmod=755 scripts/docker/runtime-tree.sh /usr/local/bin/runtime-tree
RUN npm prune --omit=dev --workspace=services/feed-requests --ignore-scripts --no-audit --no-fund \
  && runtime-tree /out services/feed-requests dist

FROM node:24-slim AS prod

# Slim image doesn't include CA certs; install them for sites like apps.usfa.fema.gov
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt

WORKDIR /usr/src/app
COPY --from=build-prod /out ./
WORKDIR /usr/src/app/services/feed-requests

CMD [ "node", "./dist/main" ]
