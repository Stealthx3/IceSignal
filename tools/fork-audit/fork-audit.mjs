#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// fork-audit: checks an upstream MonitoRSS commit before IceSignal hard-forks from it.
//
// It answers three questions about the candidate fork point:
//   1. What does the code depend on that lives outside the repository
//      (upstream-owned npm packages, private packages, upstream image names)?
//   2. What changed since the baseline audit (commits, dependencies, settings)?
//   3. Is there upstream work on other branches that is about to land?
//
// Usage: node tools/fork-audit/fork-audit.mjs [options]
//   --upstream <url>     Upstream repository (default: https://github.com/synzen/MonitoRSS)
//   --ref <ref>          Candidate fork point, branch or SHA (default: main)
//   --baseline <sha>     Earlier audited commit to compare against (default: b008573, the first audit)
//   --out <dir>          Where reports are written (default: docs/fork-audit)
//   --build              Also install and build each service in isolation, the way its Dockerfile does
//   --cache <dir>        Where the upstream clone is kept between runs (default: system temp dir)
//
// Exit codes: 0 = no blockers, 1 = blockers found, 2 = the audit itself failed.
// Requires git, node >= 20 and npm on PATH. No npm dependencies.

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, rmSync, cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";

const DEFAULTS = {
  upstream: "https://github.com/synzen/MonitoRSS",
  ref: "main",
  baseline: "b00857357305fc64455f59c915a26686dea869a2",
  out: "docs/fork-audit",
  ownedScopes: ["@monitorss/", "@synzen/"],
  upstreamHosts: ["monitorss.xyz"],
  upstreamImageOwner: "synzen",
};

// ---------- small helpers ----------

function parseArgs(argv) {
  const opts = { ...DEFAULTS, build: false, cache: join(tmpdir(), "icesignal-fork-audit") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--upstream") opts.upstream = next();
    else if (a === "--ref") opts.ref = next();
    else if (a === "--baseline") opts.baseline = next();
    else if (a === "--out") opts.out = next();
    else if (a === "--cache") opts.cache = next();
    else if (a === "--build") opts.build = true;
    else if (a === "-h" || a === "--help") {
      console.log("Usage: node tools/fork-audit/fork-audit.mjs [--ref main] [--baseline <sha>] [--build] [--out docs/fork-audit]");
      process.exit(0);
    } else throw new Error(`Unknown option ${a}`);
  }
  return opts;
}

function run(cmd, args, { cwd, allowFail = false, input } = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", input, maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0 && !allowFail) {
    throw new Error(`${cmd} ${args.join(" ")} failed (${r.status}):\n${r.stderr || r.stdout}`);
  }
  return { ok: r.status === 0, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}

const git = (repo, ...args) => run("git", ["-C", repo, ...args]).out;
const gitTry = (repo, ...args) => run("git", ["-C", repo, ...args], { allowFail: true });

function showFile(repo, ref, path) {
  const r = gitTry(repo, "show", `${ref}:${path}`);
  return r.ok ? r.out : null;
}

function showJson(repo, ref, path) {
  const text = showFile(repo, ref, path);
  if (text == null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function listFiles(repo, ref) {
  return git(repo, "ls-tree", "-r", "--name-only", ref).split("\n").filter(Boolean);
}

const short = (sha) => sha.slice(0, 9);
const isOwned = (name) => DEFAULTS.ownedScopes.some((s) => name.startsWith(s));

// ---------- upstream clone ----------

function prepareClone(opts) {
  const dir = join(opts.cache, "upstream");
  if (!existsSync(join(dir, ".git"))) {
    mkdirSync(opts.cache, { recursive: true });
    run("git", ["clone", "--quiet", "--no-checkout", opts.upstream, dir]);
  } else {
    git(dir, "remote", "set-url", "origin", opts.upstream);
  }
  git(dir, "fetch", "--quiet", "--prune", "origin", "+refs/heads/*:refs/remotes/origin/*");
  return dir;
}

function resolveRef(repo, ref) {
  for (const candidate of [`origin/${ref}`, ref]) {
    const r = gitTry(repo, "rev-parse", "--verify", `${candidate}^{commit}`);
    if (r.ok) return r.out;
  }
  throw new Error(`Cannot resolve ${ref} in upstream`);
}

// ---------- checks ----------

function commitInfo(repo, sha) {
  const [date, subject] = git(repo, "log", "-1", "--format=%cI%x00%s", sha).split("\0");
  return { sha, short: short(sha), date, subject };
}

function changesSinceBaseline(repo, baseline, target) {
  const known = gitTry(repo, "cat-file", "-e", `${baseline}^{commit}`).ok;
  if (!known) return { known: false };
  const count = Number(git(repo, "rev-list", "--count", `${baseline}..${target}`));
  const log = count
    ? git(repo, "log", "--format=%h %cs %s", "-n", "60", `${baseline}..${target}`).split("\n")
    : [];
  const files = count ? git(repo, "diff", "--name-only", baseline, target).split("\n").filter(Boolean) : [];
  const byArea = {};
  for (const f of files) {
    const area = f.split("/").slice(0, f.startsWith("services/") || f.startsWith("packages/") ? 2 : 1).join("/");
    byArea[area] = (byArea[area] || 0) + 1;
  }
  const watched = files.filter((f) =>
    /(^|\/)package\.json$|^docker-compose[^/]*\.ya?ml$|^\.github\/workflows\/|^packages\/|Dockerfile|\.env\.example$/.test(f),
  );
  return { known: true, count, log, filesChanged: files.length, byArea, watched };
}

function manifests(repo, ref) {
  return listFiles(repo, ref).filter(
    (f) => f.endsWith("package.json") && !f.includes("node_modules/") && !f.startsWith("scripts/"),
  );
}

function workspacePackages(repo, ref) {
  const map = {};
  for (const f of manifests(repo, ref).filter((p) => p.startsWith("packages/"))) {
    const pkg = showJson(repo, ref, f);
    if (pkg?.name) map[pkg.name] = { path: dirname(f), version: pkg.version };
  }
  return map;
}

function lockEntry(repo, ref, manifestPath, name) {
  const lock = showJson(repo, ref, join(dirname(manifestPath), "package-lock.json"));
  const e = lock?.packages?.[`node_modules/${name}`];
  if (!e) return null;
  return { version: e.version ?? null, resolved: e.resolved ?? null, link: Boolean(e.link) };
}

function ownedDependencies(repo, ref) {
  const found = [];
  for (const f of manifests(repo, ref)) {
    const pkg = showJson(repo, ref, f);
    if (!pkg) continue;
    for (const kind of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
      for (const [name, range] of Object.entries(pkg[kind] || {})) {
        const nonRegistry = /^(file:|link:|git|github:|https?:)/.test(range);
        if (isOwned(name) || nonRegistry) {
          found.push({ manifest: f, name, range, kind, lock: lockEntry(repo, ref, f, name) });
        }
      }
    }
  }
  return found;
}

const npmCache = new Map();
function npmInfo(name) {
  if (npmCache.has(name)) return npmCache.get(name);
  const r = run("npm", ["view", name, "name", "version", "license", "repository.url", "dist-tags", "--json"], {
    allowFail: true,
  });
  let info;
  if (!r.ok) {
    info = { published: false, reason: /E404|404/.test(r.err + r.out) ? "not on the public npm registry" : r.err.split("\n")[0] };
  } else {
    const d = JSON.parse(r.out || "{}");
    info = {
      published: true,
      latest: d["dist-tags"]?.latest ?? d.version,
      license: d.license ?? "unknown",
      repository: (d["repository.url"] || "").replace(/^git\+/, "").replace(/\.git$/, ""),
    };
  }
  npmCache.set(name, info);
  return info;
}

// Which branches of a package's source repository carry the version we depend on.
function sourceBranchesFor(opts, repoUrl, version) {
  if (!repoUrl || !/^https:\/\/github\.com\//.test(repoUrl)) return { checked: false, reason: "no GitHub repository listed" };
  const dir = join(opts.cache, "src-" + repoUrl.replace(/[^a-z0-9]+/gi, "_"));
  if (!existsSync(join(dir, ".git"))) {
    const r = run("git", ["clone", "--quiet", "--no-checkout", repoUrl, dir], { allowFail: true });
    if (!r.ok) return { checked: false, reason: "source repository not publicly reachable" };
  }
  gitTry(dir, "fetch", "--quiet", "--prune", "origin", "+refs/heads/*:refs/remotes/origin/*");
  const refs = git(dir, "for-each-ref", "--format=%(refname:short) %(committerdate:short)", "refs/remotes/origin")
    .split("\n")
    .filter((l) => l && !l.startsWith("origin/HEAD") && l !== "origin");
  const branches = refs.map((l) => {
    const [ref, date] = l.split(" ");
    const v = showJson(dir, ref, "package.json")?.version ?? null;
    return { branch: ref.replace(/^origin\//, ""), date, version: v };
  });
  const head = gitTry(dir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD").out.replace(/^origin\//, "");
  return { checked: true, defaultBranch: head || null, branches, matching: branches.filter((b) => b.version === version) };
}

function imageReferences(repo, ref, owner) {
  const r = gitTry(repo, "grep", "-n", "-I", "-E", `(ghcr\\.io/)?${owner}/monitorss-[a-z-]+`, ref, "--",
    "docker-compose*.yml", "*.yml", "*.yaml", "*Dockerfile*", "*.md");
  return r.ok ? r.out.split("\n").map((l) => l.replace(`${ref}:`, "")).filter((l) => !l.includes("/docs/adr/")) : [];
}

// .npmrc files that send a scope to a registry other than public npm (often one that needs a token).
function registryOverrides(repo, ref) {
  const found = [];
  for (const f of listFiles(repo, ref).filter((p) => /(^|\/)\.npmrc$/.test(p))) {
    for (const line of (showFile(repo, ref, f) || "").split("\n")) {
      const m = line.match(/^\s*(@[^:\s]+):registry\s*=\s*(\S+)/);
      if (m && !m[2].includes("registry.npmjs.org")) found.push({ file: f, scope: m[1], registry: m[2] });
    }
  }
  return found;
}

function hostReferences(repo, ref, hosts) {
  const out = {};
  for (const host of hosts) {
    const r = gitTry(repo, "grep", "-c", "-I", "-F", host, ref, "--", "services", "packages",
      ":(exclude)*test*", ":(exclude)*mocks*", ":(exclude)*package-lock.json");
    const files = r.ok ? r.out.split("\n").filter(Boolean) : [];
    out[host] = {
      files: files.length,
      occurrences: files.reduce((n, l) => n + Number(l.split(":").pop()), 0),
    };
  }
  return out;
}

function settingNames(repo, ref) {
  const paths = listFiles(repo, ref).filter((f) =>
    /^services\/[^/]+\/src\/(utils\/)?config\.ts$/.test(f) || f === ".env.example" || /^docker-compose[^/]*\.yml$/.test(f),
  );
  const names = new Set();
  for (const p of paths) {
    const text = showFile(repo, ref, p) || "";
    for (const m of text.matchAll(/\b(?:BACKEND_API|FEED_REQUESTS|USER_FEEDS|DISCORD_REST_LISTENER|BOT_PRESENCE|VITE)_[A-Z0-9_]+\b/g)) {
      names.add(m[0]);
    }
  }
  return names;
}

function settingChanges(repo, baseline, target) {
  if (!gitTry(repo, "cat-file", "-e", `${baseline}^{commit}`).ok) return null;
  const before = settingNames(repo, baseline);
  const after = settingNames(repo, target);
  return {
    added: [...after].filter((n) => !before.has(n)).sort(),
    removed: [...before].filter((n) => !after.has(n)).sort(),
  };
}

function branchesAhead(repo, target, targetDate) {
  const lines = git(repo, "for-each-ref", "--format=%(refname:short) %(committerdate:iso-strict)", "refs/remotes/origin")
    .split("\n")
    .filter((l) => l && !l.startsWith("origin/HEAD") && !l.startsWith("origin/main ") && !/^origin /.test(l));
  const result = [];
  for (const l of lines) {
    const [ref, date] = l.split(" ");
    if (new Date(date) <= new Date(targetDate)) continue;
    const ahead = Number(git(repo, "rev-list", "--count", `${target}..${ref}`));
    if (!ahead) continue;
    const before = new Set(ownedDependencies(repo, target).map((d) => d.name));
    const newOwned = [...new Set(ownedDependencies(repo, ref).map((d) => d.name))].filter((n) => !before.has(n));
    const contracts = showJson(repo, ref, "packages/contracts/package.json")?.version ?? null;
    const files = git(repo, "diff", "--name-only", `${target}...${ref}`).split("\n").filter(Boolean).length;
    result.push({ branch: ref.replace(/^origin\//, ""), date: date.slice(0, 10), ahead, files, contracts, newOwned });
  }
  return result.sort((a, b) => b.date.localeCompare(a.date));
}

function buildCheck(repo, target, cache) {
  const work = mkdtempSync(join(cache, "build-"));
  const tree = join(work, "tree");
  mkdirSync(tree);
  // Export the target tree without touching the clone's state.
  const tarball = execFileSync("git", ["-C", repo, "archive", "--format=tar", target], { maxBuffer: 1024 * 1024 * 1024 });
  execFileSync("tar", ["-x", "-C", tree], { input: tarball, maxBuffer: 64 * 1024 * 1024 });
  const nodeVersion = process.version;
  const results = [];
  // A service's production Dockerfile is services/<svc>/Dockerfile or services/<svc>/dockerfiles/**/<name>.Dockerfile.
  const prodDockerfiles = {};
  for (const f of listFiles(repo, target)) {
    const m = f.match(/^services\/([^/]+)\/(Dockerfile|dockerfiles\/.+\.Dockerfile)$/);
    if (m && !prodDockerfiles[m[1]]) prodDockerfiles[m[1]] = f;
    else if (m && /mixed\.Dockerfile$/.test(f)) prodDockerfiles[m[1]] = f; // the image that serves the client
  }
  for (const [svc, dockerfilePath] of Object.entries(prodDockerfiles)) {
    const pkg = join(tree, "services", svc, "package.json");
    if (!existsSync(pkg)) continue; // stub services
    const dockerfile = showFile(repo, target, dockerfilePath) || "";
    const dockerNode = (dockerfile.match(/FROM node:(\d+)/) || [])[1] || null;
    const dir = join(work, svc);
    cpSync(join(tree, "services", svc), dir, { recursive: true });
    const steps = [["install", ["install", "--no-audit", "--no-fund"]], ["build", ["run", "build"]]];
    if (existsSync(join(dir, "client", "package.json"))) {
      steps.push(["client install", ["--prefix", "client", "install", "--no-audit", "--no-fund"]]);
      steps.push(["client build", ["--prefix", "client", "run", "build"]]);
    }
    const res = { service: svc, dockerNode, steps: [] };
    for (const [label, args] of steps) {
      const r = run("npm", args, { cwd: dir, allowFail: true });
      res.steps.push({ label, ok: r.ok, tail: r.ok ? "" : (r.err || r.out).split("\n").slice(-8).join("\n") });
      if (!r.ok) break;
    }
    results.push(res);
  }
  rmSync(work, { recursive: true, force: true });
  return { nodeVersion, results };
}

// ---------- findings ----------

function classify(audit) {
  const findings = [];
  const add = (level, text) => findings.push({ level, text });

  const byName = {};
  for (const d of audit.dependencies) (byName[d.name] ||= []).push(d);

  for (const [name, uses] of Object.entries(byName)) {
    const info = audit.npm[name];
    const ws = audit.workspaces[name];
    const required = uses.filter((u) => u.kind !== "optionalDependencies" && u.kind !== "devDependencies");
    const where = [...new Set(uses.map((u) => dirname(u.manifest)))].join(", ");

    if (info && !info.published) {
      if (ws) continue; // private workspace-only package, built from the tree
      if (required.length) add("BLOCKER", `\`${name}\` is required by ${where} but is ${info.reason}. The fork cannot install it.`);
      else add("INFO", `\`${name}\` (${uses[0].kind}, in ${where}) is ${info.reason}. It is optional, so installs skip it; confirm the code treats it as absent.`);
      continue;
    }
    if (ws) {
      const fromRegistry = uses.filter((u) => u.lock?.resolved?.includes("registry.npmjs.org"));
      if (fromRegistry.length) {
        add("ACTION", `\`${name}\` is in the repo at \`${ws.path}\` (version ${ws.version}), but ${[...new Set(fromRegistry.map((u) => dirname(u.manifest)))].join(", ")} install it from npm (${fromRegistry[0].lock.version}). Image builds will not see changes made in \`${ws.path}\`.`);
      }
      if (info?.published && info.latest !== ws.version) {
        add("INFO", `\`${name}\`: npm latest is ${info.latest}, the repo has ${ws.version}. Upstream has published from another branch.`);
      }
      continue;
    }
    // Upstream-owned package with no source in this repository.
    const src = audit.sources[name];
    const version = uses.find((u) => u.lock?.version)?.lock.version || uses[0].range.replace(/^[\^~]/, "");
    if (src?.checked) {
      if (src.matching.length) {
        const onDefault = src.matching.some((m) => m.branch === src.defaultBranch);
        add("ACTION", `\`${name}\` ${version} has no source in this repo. It is ${info?.license ?? "?"}-licensed; its source is on branch ${src.matching.map((m) => `\`${m.branch}\``).join(", ")} of ${info.repository}${onDefault ? "" : ` (not the default branch \`${src.defaultBranch}\`)`}. Vendor it into \`packages/\`.`);
      } else {
        add("BLOCKER", `\`${name}\` ${version} has no source in this repo, and no branch of ${info.repository} carries that version.`);
      }
    } else {
      add("ACTION", `\`${name}\` ${version} has no source in this repo (${src?.reason ?? "source not checked"}).`);
    }
  }

  for (const o of audit.registries) {
    add("ACTION", `\`${o.file}\` sends \`${o.scope}\` packages to ${o.registry}, which IceSignal can't use without upstream's token. Remove the override once those packages are vendored or dropped.`);
  }
  if (audit.images.length) {
    add("ACTION", `${audit.images.length} line(s) reference upstream images under \`${DEFAULTS.upstreamImageOwner}/\`; repoint them to the IceSignal registry.`);
  }
  for (const b of audit.branches) {
    const extra = b.newOwned.length ? ` It adds ${b.newOwned.map((n) => `\`${n}\``).join(", ")}.` : "";
    add("INFO", `Upstream branch \`${b.branch}\` (${b.date}) is ${b.ahead} commit(s) ahead of the fork point, touching ${b.files} files.${extra} Decide whether to wait for it.`);
  }
  if (audit.build) {
    for (const r of audit.build.results) {
      const failed = r.steps.find((s) => !s.ok);
      if (failed) add("BLOCKER", `\`${r.service}\` failed at "${failed.label}" in an isolated build.`);
    }
  }
  return findings;
}

// ---------- report ----------

function renderReport(a) {
  const L = [];
  const p = (s = "") => L.push(s);
  p(`# Fork audit: ${a.target.short}`);
  p();
  p(`- **Upstream:** ${a.upstream}`);
  p(`- **Candidate fork point:** \`${a.target.sha}\` (${a.target.date})`);
  p(`  ${a.target.subject}`);
  p(`- **Compared with:** \`${short(a.baseline)}\``);
  p(`- **Run:** ${a.ranAt} with Node ${process.version}`);
  p();

  const levels = ["BLOCKER", "ACTION", "INFO"];
  p("## Findings");
  p();
  if (!a.findings.length) p("No findings.");
  for (const lvl of levels) {
    const items = a.findings.filter((f) => f.level === lvl);
    if (!items.length) continue;
    p(`### ${lvl === "BLOCKER" ? "Blockers" : lvl === "ACTION" ? "Needs action before the fork" : "For information"}`);
    p();
    for (const f of items) p(`- ${f.text}`);
    p();
  }

  p("## Changes since the compared commit");
  p();
  if (!a.changes.known) p(`The compared commit \`${short(a.baseline)}\` is not in the upstream history.`);
  else if (!a.changes.count) p("None. The candidate fork point is the compared commit.");
  else {
    p(`${a.changes.count} commit(s), ${a.changes.filesChanged} file(s) changed.`);
    p();
    p("| Area | Files |");
    p("|---|---|");
    for (const [area, n] of Object.entries(a.changes.byArea).sort((x, y) => y[1] - x[1])) p(`| \`${area}\` | ${n} |`);
    p();
    if (a.changes.watched.length) {
      p("Files that affect dependencies, images or CI:");
      p();
      for (const f of a.changes.watched) p(`- \`${f}\``);
      p();
    }
    p("<details><summary>Commits</summary>");
    p();
    for (const l of a.changes.log) p(`- ${l}`);
    p();
    p("</details>");
  }
  p();

  if (a.settings) {
    p("## Settings");
    p();
    if (!a.settings.added.length && !a.settings.removed.length) p("No settings were added or removed.");
    if (a.settings.added.length) p(`**Added:** ${a.settings.added.map((s) => `\`${s}\``).join(", ")}`);
    if (a.settings.removed.length) {
      p();
      p(`**Removed:** ${a.settings.removed.map((s) => `\`${s}\``).join(", ")}`);
    }
    p();
  }

  p("## Upstream-owned packages");
  p();
  p("| Package | Used by | Kind | Range | Lockfile | npm | License | Source |");
  p("|---|---|---|---|---|---|---|---|");
  for (const d of a.dependencies) {
    const info = a.npm[d.name] || {};
    const ws = a.workspaces[d.name];
    const lock = d.lock ? (d.lock.link ? "workspace link" : `${d.lock.version} (${d.lock.resolved?.includes("registry.npmjs.org") ? "npm" : "other"})`) : "—";
    const npm = info.published ? info.latest : "not published";
    const src = ws ? `\`${ws.path}\`` : a.sources[d.name]?.matching?.length ? a.sources[d.name].matching.map((m) => m.branch).join(", ") : "—";
    p(`| \`${d.name}\` | \`${dirname(d.manifest)}\` | ${d.kind.replace("Dependencies", "")} | \`${d.range}\` | ${lock} | ${npm} | ${info.license ?? "—"} | ${src} |`);
  }
  p();

  p("## Upstream image names");
  p();
  if (!a.images.length) p("None.");
  for (const l of a.images) p(`- \`${l}\``);
  p();

  p("## Registry overrides");
  p();
  if (!a.registries.length) p("None. Every package comes from the public npm registry.");
  for (const o of a.registries) p(`- \`${o.file}\`: \`${o.scope}\` → ${o.registry}`);
  p();

  p("## Upstream hosted-service references");
  p();
  for (const [host, c] of Object.entries(a.hosts)) p(`- \`${host}\`: ${c.occurrences} occurrence(s) in ${c.files} non-test file(s).`);
  p();

  p("## Upstream branches ahead of the fork point");
  p();
  if (!a.branches.length) p("None.");
  else {
    p("| Branch | Last commit | Commits ahead | Files | contracts | New upstream-owned packages |");
    p("|---|---|---|---|---|---|");
    for (const b of a.branches) p(`| \`${b.branch}\` | ${b.date} | ${b.ahead} | ${b.files} | ${b.contracts ?? "—"} | ${b.newOwned.join(", ") || "—"} |`);
  }
  p();

  if (a.build) {
    p("## Isolated builds");
    p();
    p(`Built with Node ${a.build.nodeVersion}. Each service was installed and built from its own folder, as its Dockerfile does.`);
    p();
    p("| Service | Dockerfile Node | Result |");
    p("|---|---|---|");
    for (const r of a.build.results) {
      const failed = r.steps.find((s) => !s.ok);
      p(`| \`${r.service}\` | ${r.dockerNode ?? "—"} | ${failed ? `failed at ${failed.label}` : r.steps.map((s) => s.label).join(", ") + " passed"} |`);
    }
    p();
    for (const r of a.build.results) {
      const failed = r.steps.find((s) => !s.ok);
      if (failed) {
        p(`<details><summary>${r.service}: ${failed.label}</summary>`);
        p();
        p("```");
        p(failed.tail);
        p("```");
        p();
        p("</details>");
      }
    }
  } else {
    p("_Isolated builds were not run. Add `--build` to include them._");
  }
  p();
  return L.join("\n");
}

// ---------- main ----------

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repo = prepareClone(opts);
  const targetSha = resolveRef(repo, opts.ref);
  const baselineSha = gitTry(repo, "rev-parse", "--verify", `${opts.baseline}^{commit}`).out || opts.baseline;
  const target = commitInfo(repo, targetSha);

  const dependencies = ownedDependencies(repo, targetSha);
  const workspaces = workspacePackages(repo, targetSha);
  const npm = {};
  for (const name of new Set(dependencies.map((d) => d.name))) if (isOwned(name)) npm[name] = npmInfo(name);
  const sources = {};
  for (const name of Object.keys(npm)) {
    if (workspaces[name] || !npm[name].published) continue;
    const dep = dependencies.find((d) => d.name === name && d.lock?.version) || dependencies.find((d) => d.name === name);
    const version = dep.lock?.version || dep.range.replace(/^[\^~]/, "");
    sources[name] = sourceBranchesFor(opts, npm[name].repository, version);
  }

  const audit = {
    upstream: opts.upstream,
    ranAt: new Date().toISOString(),
    target,
    baseline: baselineSha,
    changes: changesSinceBaseline(repo, baselineSha, targetSha),
    settings: settingChanges(repo, baselineSha, targetSha),
    dependencies,
    workspaces,
    npm,
    sources,
    images: imageReferences(repo, targetSha, DEFAULTS.upstreamImageOwner),
    registries: registryOverrides(repo, targetSha),
    hosts: hostReferences(repo, targetSha, DEFAULTS.upstreamHosts),
    branches: branchesAhead(repo, targetSha, target.date),
    build: opts.build ? buildCheck(repo, targetSha, opts.cache) : null,
  };
  audit.findings = classify(audit);

  const outDir = resolve(opts.out);
  mkdirSync(outDir, { recursive: true });
  const stem = `${audit.ranAt.slice(0, 10)}-${target.short}`;
  writeFileSync(join(outDir, `${stem}.md`), renderReport(audit));
  writeFileSync(join(outDir, `${stem}.json`), JSON.stringify(audit, null, 2) + "\n");

  const counts = Object.fromEntries(["BLOCKER", "ACTION", "INFO"].map((l) => [l, audit.findings.filter((f) => f.level === l).length]));
  console.log(`Fork audit of ${target.short} (${target.date})`);
  console.log(`  blockers: ${counts.BLOCKER}, needs action: ${counts.ACTION}, info: ${counts.INFO}`);
  console.log(`  report: ${join(opts.out, stem + ".md")}`);
  process.exit(counts.BLOCKER ? 1 : 0);
}

try {
  main();
} catch (err) {
  console.error(`fork-audit: ${err.message}`);
  process.exit(2);
}
