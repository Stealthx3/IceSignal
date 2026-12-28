# Build from the repository root (context: .): the backend installs against the
# root package-lock.json and uses packages/* as workspaces. The control panel
# (client/) is not a workspace and keeps its own lockfile.
FROM node:24 AS backend-build
WORKDIR /usr/src/app

COPY package.json package-lock.json ./
COPY packages ./packages
COPY services/backend-api/package.json ./services/backend-api/
RUN npm ci --workspace=services/backend-api --no-audit --no-fund

WORKDIR /usr/src/app/services/backend-api
COPY services/backend-api/tsconfig.json ./
COPY services/backend-api/src ./src
RUN npm run build:compile

FROM node:24 AS client-build
WORKDIR /usr/src/app

ARG NPM_TOKEN
ARG VITE_FRESHDESK_WIDGET_ID
ARG VITE_PADDLE_PW_AUTH
ARG VITE_SENTRY_DSN
ARG VITE_PADDLE_CLIENT_TOKEN
ARG VITE_PADDLE_ENVIRONMENT=production
ARG MONITORRSS_HOSTED_BUILD=false
ARG SENTRY_ORG
ARG SENTRY_PROJECT
ARG SENTRY_AUTH_TOKEN
ARG SENTRY_RELEASE

COPY services/backend-api/.npmrc ./
COPY services/backend-api/client/package*.json ./client/
RUN cd client && npm install

COPY services/backend-api/client ./client

ENV SKIP_PREFLIGHT_CHECK=true
ENV VITE_SENTRY_DSN=$VITE_SENTRY_DSN
ENV VITE_FRESHDESK_WIDGET_ID=$VITE_FRESHDESK_WIDGET_ID
ENV VITE_PADDLE_PW_AUTH=$VITE_PADDLE_PW_AUTH
ENV VITE_PADDLE_CLIENT_TOKEN=$VITE_PADDLE_CLIENT_TOKEN
ENV VITE_PADDLE_ENVIRONMENT=$VITE_PADDLE_ENVIRONMENT
ENV SENTRY_ORG=$SENTRY_ORG
ENV SENTRY_PROJECT=$SENTRY_PROJECT
ENV SENTRY_RELEASE=$SENTRY_RELEASE

RUN cd client && npm run build:compile
RUN if [ "$MONITORRSS_HOSTED_BUILD" = "true" ]; then cd client && node scripts/verify-hosted-build.cjs; fi

FROM node:24 AS policy-check
WORKDIR /usr/src/app
COPY services/backend-api/scripts/sync-premium-feed-policy.cjs ./scripts/sync-premium-feed-policy.cjs
COPY services/backend-api/src/shared/premium-feed-policy.json ./src/shared/premium-feed-policy.json
COPY services/backend-api/client/src/shared/premium-feed-policy.json ./client/src/shared/premium-feed-policy.json
RUN node scripts/sync-premium-feed-policy.cjs --check && touch /tmp/policy-checked

# Compose builds schedule-emitter from this target under the monolith image tag, so keep all runtime artifacts here.
# app.ts serves the control panel from services/backend-api/client/dist (dist/../../backend-api/client/dist).
FROM backend-build AS build
COPY --from=policy-check /tmp/policy-checked /tmp/policy-checked
COPY --from=client-build /usr/src/app/client/dist ./client/dist

FROM build AS build-prod
WORKDIR /usr/src/app
COPY --chmod=755 scripts/docker/runtime-tree.sh /usr/local/bin/runtime-tree
RUN npm prune --omit=dev --workspace=services/backend-api --ignore-scripts --no-audit --no-fund \
  && runtime-tree /out services/backend-api dist client/dist

# Alpine will cause the app to mysteriously exit when attempting to register @fastify/secure-session
FROM node:24-slim AS prod

RUN apt-get update && apt-get install -y wget
WORKDIR /usr/src/app

COPY --from=build-prod /out ./
WORKDIR /usr/src/app/services/backend-api

ENV BACKEND_API_PORT=3000
