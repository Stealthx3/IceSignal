#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 IceSignal contributors
#
# Checks that examples/docker-compose.yml is what example-compose.py writes, and
# that Compose sets up the same services from it as from docker-compose.yml.
# Run it from the repository root, without a .env file.
set -euo pipefail

python3 scripts/docker/example-compose.py --check

resolved() {
  # The repository's files can also build the images; the example only pulls.
  # Top-level x- keys are notes for Compose files, not settings.
  ICESIGNAL_VERSION=0.0.0 docker compose --project-directory . -f "$1" config --format json \
    | jq -S 'del(.services[].build) | with_entries(select(.key | startswith("x-") | not))'
}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
resolved docker-compose.yml >"$work/repository"
resolved examples/docker-compose.yml >"$work/example"

if ! diff -u --label docker-compose.yml "$work/repository" \
  --label examples/docker-compose.yml "$work/example"; then
  echo "Compose reads the two files differently: fix scripts/docker/example-compose.py." >&2
  exit 1
fi
echo "examples/docker-compose.yml matches docker-compose.yml"
