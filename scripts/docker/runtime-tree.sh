#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 IceSignal contributors
#
# Copies what one service needs at run time out of a pruned workspace install
# into OUT, keeping the repository layout so the workspace links in
# node_modules (for example node_modules/@icesignal/contracts ->
# ../../packages/contracts) still resolve.
#
#   runtime-tree.sh OUT SERVICE_DIR ARTIFACT...
#   runtime-tree.sh /out services/bot-presence dist
#
# Run it from the repository root inside the image, after
# `npm prune --omit=dev --workspace=SERVICE_DIR`.
set -eu
out="$1"; svc="$2"; shift 2

copy_if_present() { [ ! -e "$1" ] || { mkdir -p "$out/$(dirname "$1")" && cp -a "$1" "$out/$1"; }; }

mkdir -p "$out"
cp -a package.json node_modules "$out/"
for pkg in packages/*; do
  copy_if_present "$pkg/package.json"
  copy_if_present "$pkg/build"
  copy_if_present "$pkg/node_modules"
done
copy_if_present "$svc/package.json"
copy_if_present "$svc/node_modules"
for artifact in "$@"; do
  [ -e "$svc/$artifact" ] || { echo "runtime-tree: $svc/$artifact is missing" >&2; exit 1; }
  copy_if_present "$svc/$artifact"
done
