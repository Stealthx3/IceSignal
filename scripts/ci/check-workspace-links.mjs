#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// Fails if any @icesignal/* package in package-lock.json would come from a
// registry instead of the workspace in this repository.
//
// The @icesignal packages are workspace-only and never published
// (docs/decisions/2026-12-27-workspace-packages.md). If a service's range
// stops matching the package's version, npm resolves it from the registry,
// where anyone could publish @icesignal/contracts. In the lockfile, every
// node_modules/@icesignal/* entry must therefore be a link into the repo.
//
//   node scripts/ci/check-workspace-links.mjs [path/to/package-lock.json]

import { readFileSync } from "node:fs";

const SCOPE = "@icesignal/";
const lockPath = process.argv[2] ?? "package-lock.json";
const lock = JSON.parse(readFileSync(lockPath, "utf8"));
const packages = lock.packages ?? {};

const problems = [];
let links = 0;

for (const [key, entry] of Object.entries(packages)) {
  const at = key.lastIndexOf("node_modules/");
  if (at === -1 || !key.slice(at + "node_modules/".length).startsWith(SCOPE)) {
    continue;
  }
  const resolved = entry.resolved ?? "";
  if (entry.link !== true) {
    problems.push(`${key}: not a workspace link (resolved: ${resolved || "none"})`);
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(resolved)) {
    problems.push(`${key}: links to a URL (${resolved})`);
  } else {
    links += 1;
  }
}

// A workspace's own entry (e.g. "packages/contracts") must not carry a
// registry URL either.
for (const [key, entry] of Object.entries(packages)) {
  if (key.includes("node_modules/") || !entry.name?.startsWith(SCOPE)) continue;
  if (/^[a-z][a-z0-9+.-]*:/i.test(entry.resolved ?? "")) {
    problems.push(`${key} (${entry.name}): has a resolved URL (${entry.resolved})`);
  }
}

if (links === 0 && problems.length === 0) {
  problems.push(`no ${SCOPE}* entries in ${lockPath}: is this the root lockfile?`);
}

if (problems.length > 0) {
  console.error(`${lockPath}: ${SCOPE}* must resolve to workspace links only:`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error(
    "Fix the dependent's range so it matches the workspace package's version, then run npm install.",
  );
  process.exit(1);
}

console.log(`${lockPath}: ${links} ${SCOPE}* entries, all workspace links.`);
