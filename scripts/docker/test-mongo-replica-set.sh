#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 IceSignal contributors
#
# Checks what the Compose files do with MongoDB data that is new, comes from a
# file without a replica set, goes back to one, or belongs to a replica set
# whose member has an old container's name. Starts only MongoDB, in projects of
# its own, and removes them. Run it from the repository root.
set -euo pipefail

file=${1:-examples/docker-compose.yml}
work=$(mktemp -d)
project=icesignal-mongo-test
export ICESIGNAL_VERSION=0.0.0
# What the Compose files ran before the replica set.
printf 'services:\n  mongo:\n    command: mongod --port 27017\n' >"$work/old.yml"
# A replica set without a fixed member name.
printf 'services:\n  mongo:\n    command: mongod --replSet dbrs --bind_ip_all --port 27017\n' >"$work/unnamed.yml"

new() { docker compose --project-directory . -p "$project" -f "$file" "$@"; }
old() { new -f "$work/old.yml" "$@"; }
unnamed() { new -f "$work/unnamed.yml" "$@"; }
cleanup() {
  for project in icesignal-mongo-test icesignal-mongo-other; do new down -v >/dev/null 2>&1 || true; done
  rm -rf "$work"
}
trap cleanup EXIT

js() { new exec -T mongo mongosh --quiet "mongodb://127.0.0.1:27017/rss?directConnection=true" --eval "$1"; }
answers() {
  for _ in $(seq 60); do js 'db.adminCommand({ping:1}).ok' >/dev/null 2>&1 && return; sleep 1; done
  echo "MongoDB did not answer" >&2; return 1
}
start_new() { # starts MongoDB and its set-up service, and wants exit code 0
  new up -d mongo-replica-set
  local id code
  id=$(new ps -aq mongo-replica-set)
  code=$(docker wait "$id")
  docker logs "$id"
  [ "$code" = 0 ]
}
expect() { # expect <what> <javascript> <answer>
  local got
  got=$(js "$2")
  if [ "$got" != "$3" ]; then echo "FAIL  $1: got '$got', expected '$3'" >&2; exit 1; fi
  echo "ok    $1"
}
rows='db.rows.find().sort({_id:1}).toArray().map((row) => row._id).join()'
member='rs.conf().members.map((member) => member.host).join()'
writable='String(db.hello().isWritablePrimary && db.hello().setName)'

echo "== data from before the replica set"
old up -d mongo; answers
js 'db.rows.insertOne({_id:"standalone"})' >/dev/null
start_new
expect "the data is there" "$rows" standalone
expect "the replica set takes writes" "$writable" dbrs
expect "the member has the service's name" "$member" mongo:27017
js 'const s = db.getMongo().startSession(); s.startTransaction(); s.getDatabase("rss").rows.insertOne({_id:"transaction"}); s.commitTransaction()' >/dev/null
expect "transactions work" "$rows" standalone,transaction

echo "== a second time"
version=$(js 'rs.conf().version')
start_new
expect "the set is unchanged" 'rs.conf().version' "$version"
new down; start_new
expect "the data is there after down and up" "$rows" standalone,transaction

echo "== back to the older file, and forward again"
new down
old up -d mongo; answers
expect "the older file opens the data" "$rows" standalone,transaction
js 'db.rows.insertOne({_id:"went-back"})' >/dev/null
new down; start_new
expect "nothing is lost" "$rows" standalone,transaction,went-back
new down -v

echo "== a set whose member has an old container's name"
unnamed up -d mongo; answers
js 'rs.initiate()' >/dev/null
for _ in $(seq 30); do [ "$(js "$writable")" = dbrs ] && break; sleep 1; done
js 'db.rows.insertOne({_id:"old-member"})' >/dev/null
new down; start_new
expect "the member is renamed" "$member" mongo:27017
expect "the replica set takes writes" "$writable" dbrs
expect "the data is there" "$rows" old-member
new down -v

echo "== another project name"
project=icesignal-mongo-other
start_new
expect "the member has the same name" "$member" mongo:27017
echo "every check passed"
