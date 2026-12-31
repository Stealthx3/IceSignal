# syntax=docker/dockerfile:1
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 IceSignal contributors
#
# The all-in-one app image, ghcr.io/stealthx3/icesignal: every Node service of
# IceSignal in one container under s6-overlay. MongoDB, Postgres, Redis and
# RabbitMQ stay in their own containers (see docker/app/compose.yml).
#
# Build from the repository root:
#   docker build -f docker/app/Dockerfile -t icesignal .
#
# The per-service Dockerfiles stay as they are for development and for the
# separate-service images.

ARG NODE_IMAGE=node:24@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f
ARG NODE_RUNTIME_IMAGE=node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

# --- Node services: one install against the root lockfile ---------------------
FROM ${NODE_IMAGE} AS services-build
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
WORKDIR /usr/src/app

# feed-requests' .npmrc points the optional @synzen scope at GitHub Packages;
# with no NPM_TOKEN that optional package is skipped, as in its own Dockerfile.
COPY package.json package-lock.json ./
COPY services/feed-requests/.npmrc ./.npmrc
COPY packages ./packages
COPY services/backend-api/package.json ./services/backend-api/
COPY services/bot-presence/package.json ./services/bot-presence/
COPY services/discord-rest-listener/package.json ./services/discord-rest-listener/
COPY services/feed-requests/package.json ./services/feed-requests/
COPY services/user-feeds-next/package.json ./services/user-feeds-next/
RUN npm ci --no-audit --no-fund \
    --workspace=services/backend-api \
    --workspace=services/bot-presence \
    --workspace=services/discord-rest-listener \
    --workspace=services/feed-requests \
    --workspace=services/user-feeds-next

COPY services/backend-api/tsconfig.json ./services/backend-api/
COPY services/backend-api/src ./services/backend-api/src
COPY services/bot-presence ./services/bot-presence
COPY services/discord-rest-listener ./services/discord-rest-listener
COPY services/feed-requests ./services/feed-requests
COPY services/user-feeds-next ./services/user-feeds-next
RUN cd services/backend-api && npm run build:compile \
  && cd ../bot-presence && npm run build \
  && cd ../discord-rest-listener && npm run build \
  && cd ../feed-requests && npm run build \
  && cd ../user-feeds-next && npm run build

# Keep only what runs: production dependencies and each service's build output.
COPY --chmod=755 scripts/docker/runtime-tree.sh /usr/local/bin/runtime-tree
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
    --workspace=services/backend-api \
    --workspace=services/bot-presence \
    --workspace=services/discord-rest-listener \
    --workspace=services/feed-requests \
    --workspace=services/user-feeds-next \
  && runtime-tree /out services/backend-api dist \
  && runtime-tree /out services/bot-presence dist \
  && runtime-tree /out services/discord-rest-listener build \
  && runtime-tree /out services/feed-requests dist \
  && runtime-tree /out services/user-feeds-next dist

# --- Control panel: not a workspace, keeps its own lockfile --------------------
FROM ${NODE_IMAGE} AS client-build
WORKDIR /usr/src/app
COPY services/backend-api/.npmrc ./
COPY services/backend-api/client/package*.json ./client/
RUN cd client && npm ci --no-audit --no-fund
COPY services/backend-api/client ./client
ENV SKIP_PREFLIGHT_CHECK=true
RUN cd client && npm run build:compile

# --- s6-overlay, checked against pinned digests ----------------------------------
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS s6
ARG TARGETARCH
ARG S6_OVERLAY_TAG=v3.2.3.2
ARG S6_NOARCH_SHA256=5379750ed30a84bbd2e2dd74847ba6b5bd29cd0b2e3ea2ec58049b57eb2eda12
ARG S6_X86_64_SHA256=e6befcc96a437a3831386ecfc51808c5d3e939dc5fe3c02ae9284599e8aa2408
ARG S6_AARCH64_SHA256=b17f17a82e7a515c682a91edaf2ffdabb73f891981b6c1fd712115693a2f8b4c
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates wget xz-utils \
  && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
  case "$TARGETARCH" in \
    amd64) arch=x86_64; sum="$S6_X86_64_SHA256" ;; \
    arm64) arch=aarch64; sum="$S6_AARCH64_SHA256" ;; \
    *) echo "unsupported TARGETARCH: $TARGETARCH" >&2; exit 1 ;; \
  esac; \
  base="https://github.com/just-containers/s6-overlay/releases/download/${S6_OVERLAY_TAG}"; \
  wget -q -O /tmp/noarch.tar.xz "$base/s6-overlay-noarch.tar.xz"; \
  wget -q -O /tmp/arch.tar.xz "$base/s6-overlay-${arch}.tar.xz"; \
  echo "$S6_NOARCH_SHA256  /tmp/noarch.tar.xz" | sha256sum -c -; \
  echo "$sum  /tmp/arch.tar.xz" | sha256sum -c -; \
  mkdir /s6; \
  tar -C /s6 -Jxpf /tmp/noarch.tar.xz; \
  tar -C /s6 -Jxpf /tmp/arch.tar.xz

# --- The app image ------------------------------------------------------------
FROM ${NODE_RUNTIME_IMAGE} AS prod

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates wget \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt

COPY --from=s6 /s6/ /
WORKDIR /usr/src/app
COPY --from=services-build /out ./
# app.ts serves the control panel from services/backend-api/client/dist.
COPY --from=client-build /usr/src/app/client/dist ./services/backend-api/client/dist
COPY --chmod=755 docker/app/rootfs/ /
# The release build passes the tag's version; it goes into the user-agent string.
ARG ICESIGNAL_VERSION=dev
RUN printf '%s\n' "$ICESIGNAL_VERSION" > /etc/icesignal/version

ENV NODE_ENV=production \
    S6_BEHAVIOUR_IF_STAGE2_FAILS=2 \
    S6_CMD_WAIT_FOR_SERVICES_MAXTIME=0 \
    S6_KILL_GRACETIME=10000 \
    ICESIGNAL_DATA_DIR=/data

VOLUME ["/data"]
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=120s --retries=4 \
  CMD ["/usr/local/bin/icesignal-healthcheck"]

ENTRYPOINT ["/init"]
