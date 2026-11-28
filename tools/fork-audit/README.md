# fork-audit

Checks an upstream MonitoRSS commit before IceSignal hard-forks from it. IceSignal's fork point is upstream's most recent commit on the day development starts, so this runs on that day. It can also be re-run any time before then to see what has changed.

## Run it

```sh
node tools/fork-audit/fork-audit.mjs --build
```

It needs `git`, Node 20 or later and `npm`. It has no npm dependencies of its own. It clones upstream into a temporary cache, so it works from any checkout.

| Option | Default | What it does |
|---|---|---|
| `--ref <ref>` | `main` | The candidate fork point: an upstream branch or commit |
| `--baseline <sha>` | `b008573` | The earlier audited commit to compare against |
| `--build` | off | Installs and builds every service from its own folder, the way its Dockerfile does |
| `--out <dir>` | `docs/fork-audit` | Where the report is written |
| `--upstream <url>` | `https://github.com/synzen/MonitoRSS` | The upstream repository |
| `--cache <dir>` | system temp folder | Where the upstream clone is kept between runs |

Each run writes `<date>-<commit>.md` (for people) and `<date>-<commit>.json` (for later comparison). Exit code `0` means no blockers, `1` means at least one blocker, and `2` means the audit itself failed.

## What it checks

- **Upstream-owned packages** (`@monitorss/*`, `@synzen/*`): which services use them, how the lockfiles resolve them, whether npm has them, their licenses, and where their source lives. Packages that exist in `packages/` but are installed from npm are flagged, because image builds won't pick up changes to the in-repo copy.
- **Source for packages that aren't in the repo**: which branches of the package's own repository carry the version IceSignal depends on.
- **Private packages**: anything not on the public npm registry. Required ones are blockers; optional ones are noted.
- **Registry overrides**: `.npmrc` files that send a package scope to a registry other than public npm, usually one that needs upstream's token.
- **Upstream image names** in compose files and workflows.
- **References to upstream's hosted service** (`monitorss.xyz`).
- **Changes since the baseline**: commits, files by area, and files that affect dependencies, images or CI.
- **Settings added or removed** in each service's config, `.env.example` and the compose files.
- **Upstream branches ahead of the fork point**, with their contracts version and any new upstream-owned packages, so you can decide whether to wait for one to merge.
- **Isolated builds** (with `--build`): install and build for each service, plus the control panel client.

## Limits

- Builds use the Node version on your PATH. The Dockerfiles use Node 24; the report shows both.
- It doesn't build container images or start the stack. Do that in a lab VM with `docker compose up` after the audit passes.
- It finds where a package's source lives but doesn't build that source. Building vendored packages is part of the fork work.
