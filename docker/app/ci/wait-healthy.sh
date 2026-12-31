#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 IceSignal contributors
#
# Waits up to WAIT_SECONDS (default 420) for the compose app service to report
# healthy. Run from the repository root with COMPOSE_FILE set.
set -euo pipefail
deadline=$((SECONDS + ${WAIT_SECONDS:-420}))
while :; do
  id=$(docker compose ps -q app)
  status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo missing)
  echo "app: $status"
  case "$status" in
    healthy) exit 0 ;;
    exited|dead|missing) docker compose logs --no-color --tail=200 app; exit 1 ;;
  esac
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "app did not turn healthy in time" >&2
    docker compose logs --no-color --tail=200 app
    exit 1
  fi
  sleep 10
done
