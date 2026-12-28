# Build from the repository root (context: .): the service installs against the
# root package-lock.json and uses packages/* as workspaces.
FROM node:24 AS build

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
COPY packages ./packages
COPY services/bot-presence/package.json ./services/bot-presence/

RUN npm ci --workspace=services/bot-presence --no-audit --no-fund

COPY services/bot-presence ./services/bot-presence

WORKDIR /usr/src/app/services/bot-presence

# docker-compose.base.yml runs this target directly, so it must contain dist/main.js.
RUN npm run build

FROM build AS build-prod

WORKDIR /usr/src/app
COPY --chmod=755 scripts/docker/runtime-tree.sh /usr/local/bin/runtime-tree
RUN npm prune --omit=dev --workspace=services/bot-presence --ignore-scripts --no-audit --no-fund \
  && runtime-tree /out services/bot-presence dist

FROM node:24-alpine AS prod

WORKDIR /usr/src/app
COPY --from=build-prod /out ./
WORKDIR /usr/src/app/services/bot-presence

CMD [ "node", "./dist/main" ]
