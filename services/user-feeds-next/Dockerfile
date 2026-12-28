# Build from the repository root (context: .): the service installs against the
# root package-lock.json and uses packages/* as workspaces.
FROM node:24 AS build
WORKDIR /usr/src/app
COPY package.json package-lock.json ./
COPY packages ./packages
COPY services/user-feeds-next/package.json ./services/user-feeds-next/
RUN npm ci --workspace=services/user-feeds-next --no-audit --no-fund
COPY services/user-feeds-next ./services/user-feeds-next
WORKDIR /usr/src/app/services/user-feeds-next
RUN npm run build

FROM build AS build-prod
WORKDIR /usr/src/app
COPY --chmod=755 scripts/docker/runtime-tree.sh /usr/local/bin/runtime-tree
RUN npm prune --omit=dev --workspace=services/user-feeds-next --ignore-scripts --no-audit --no-fund \
  && runtime-tree /out services/user-feeds-next dist

FROM node:24-alpine AS prod
WORKDIR /usr/src/app
COPY --from=build-prod /out ./
WORKDIR /usr/src/app/services/user-feeds-next
ENV NODE_ENV=production
CMD [ "node", "./dist/index.js" ]
