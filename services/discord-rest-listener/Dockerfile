# Build from the repository root (context: .): the service installs against the
# root package-lock.json and uses packages/* as workspaces.
FROM node:24 AS build

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
COPY packages ./packages
COPY services/discord-rest-listener/package.json ./services/discord-rest-listener/

RUN npm ci --workspace=services/discord-rest-listener --no-audit --no-fund

COPY services/discord-rest-listener ./services/discord-rest-listener

WORKDIR /usr/src/app/services/discord-rest-listener

# docker-compose.base.yml runs this target directly, so it must contain build/app.js.
RUN npm run build

FROM build AS build-prod

WORKDIR /usr/src/app
COPY --chmod=755 scripts/docker/runtime-tree.sh /usr/local/bin/runtime-tree
RUN npm prune --omit=dev --workspace=services/discord-rest-listener --ignore-scripts --no-audit --no-fund \
  && runtime-tree /out services/discord-rest-listener build

FROM node:24-alpine AS prod

WORKDIR /usr/src/app
COPY --from=build-prod /out ./
WORKDIR /usr/src/app/services/discord-rest-listener

CMD [ "node", "./build/app" ]
