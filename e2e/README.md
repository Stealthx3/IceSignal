# E2E Testing with Playwright

This directory contains end-to-end tests for the IceSignal system using Playwright. Tests run against a mock Discord API server, so no real Discord authentication is needed.

## Prerequisites

The E2E Docker stack (defined in `docker-compose.e2e.yml`) provides all required services. The TypeScript runner handles prerequisite checks, startup, logs, and teardown automatically on Windows and Linux.

## Running Tests

`npm run e2e` is the canonical entrypoint: it checks prerequisites, brings up the full Docker stack (`up -d --build --wait`), runs Playwright, and tears the stack down on exit. Spec paths after `--` are forwarded to `playwright test`. npm consumes flag-shaped arguments on some platforms, so use a second separator before raw Playwright flags, for example `npm run e2e:web -- -- --grep="feed settings"`. Always use an `npm run e2e*` command rather than starting the stack and Playwright by hand.

Run `npm run e2e:doctor` for a fast check of Docker daemon access, Docker Compose, and the Playwright Chromium installation.

Set `E2E_MONGO_IMAGE` to run the stack with a different MongoDB image, such as `mongo:8.0` or `mongo:9.0`. The default is `mongo:7.0.2`.

The runner writes logs to `e2e/logs/` (gitignored) that outlive the torn-down stack. **If a run fails, read `logs/combined.log` first** — it is the one file containing everything, top to bottom:

- `logs/combined.log` — **read this first after a run ends.** Runner output + Playwright output + every container's logs + all host-side mock servers, concatenated under `===== SECTION =====` headers. Assembled on teardown.
- `logs/runner.log` — Docker startup, failure diagnostics, and teardown output.
- `logs/playwright.log` — the Playwright run output, written live.
- `logs/docker-stack.log` — `docker compose logs --timestamps --follow` for all services, streamed **live** for the whole run. The place to inspect container-side behaviour.
- `logs/mock-rss.log`, `logs/mock-discord.log`, `logs/mock-smtp.log`, `logs/mock-reddit.log` — the host-side mock servers Playwright launches, written live. Look here for things like `[mock-discord] Unmatched: <method> <path>` when a request isn't being mocked.

`combined.log` is assembled on teardown, so it only exists once the run ends. **While a run is still going, read the source logs above — they are all written live.** Runner startup and teardown output is captured in `logs/runner.log`.

Concurrent runs (`E2E_INSTANCE > 0`) suffix every live log file with `-<instance>` (e.g. `combined-1.log`). Every completed run is also archived under `logs/runs/<timestamp>-<instance>/`; `logs/latest-run[-<instance>].txt` identifies the newest archive.

## Disk usage

Every run rebuilds images, so teardown reclaims what would otherwise grow without bound:

- `docker compose down --rmi local` removes the compose-built images for that project (pulled base images such as `mongo`/`postgres` stay).
- `docker builder prune --keep-storage <E2E_BUILD_CACHE_KEEP_STORAGE>` bounds the Docker build cache (default `5GB`).
- Archived runs under `logs/runs/` are pruned to `E2E_RUN_LOGS_TO_KEEP` newest entries (default `20`).

`docker compose down -v` already removes the stack's volumes, but repeated **dev-stack** recreations can leave dangling anonymous `node_modules` volumes. `npm run dev` now prunes dangling anonymous volumes on startup and shutdown, and `npm run e2e:clean` is the catch-up cleanup if Docker's disk usage looks unexpectedly large:

```bash
npm run e2e:clean
```

That prunes old run logs, e2e project images, dangling images, the build cache (keeping 5GB), and unused anonymous volumes.

**Windows gotcha:** Docker Desktop stores everything in `docker_data.vhdx`, which does **not** shrink when images/cache/volumes are deleted. Windows free space only recovers after compacting it with Docker stopped and an elevated shell:

```powershell
docker desktop stop
wsl --shutdown
Optimize-VHD -Path "$env:LOCALAPPDATA\Docker\wsl\disk\docker_data.vhdx" -Mode Full
# then start Docker Desktop again
```

If `Optimize-VHD` is unavailable, use `diskpart` (`select vdisk file=...`, `attach vdisk readonly`, `compact vdisk`, `detach vdisk`).

```bash
# Run all regular tests via Docker stack (defaults to --project=e2e-web)
npm run e2e

# Check prerequisites without starting the stack
npm run e2e:doctor

# Run a single web spec file
npm run e2e -- tests/feeds/bulk-delete-feeds.spec.ts

# Run only regular tests through the managed stack
npm run e2e:web

# Run only scheduler tests (e2e/tests/scheduler/) — they wait on real
# scheduler ticks and wall-clock backoff tiers, so they run in their own
# project and CI job instead of the sharded e2e-web suite
npm run e2e:scheduler

# Run tests with UI
npm run e2e:ui

# Run headed without Playwright's UI mode (PowerShell)
$env:E2E_HEADED=1; npm run e2e -- tests/feeds/bulk-delete-feeds.spec.ts

# View test report
npm run e2e:report
```

> **Which project does my spec belong to?** Anything under `tests/scheduler/` is in `e2e-scheduler`. Everything else is `e2e-web`.

## The stack has no billing

The stack runs with `BACKEND_API_ENABLE_SUPPORTERS` off and no Paddle settings, which is what a self-hosted instance runs. Everyone has every feature, and the only feed limits are the two the stack sets: 6 per person (`BACKEND_API_DEFAULT_MAX_USER_FEEDS`) and 5 per workspace (`BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS`). `workspace-self-host-posture.spec.ts` checks that no billing screen appears.

## Client build: always a `vite build`

`web-client` always serves a built client (`vite build --mode development` + `vite preview`, built at
container start), not the Vite dev server — the dev server's per-request module transforms and
development-mode React made page-heavy specs 25–50% more expensive, which is what pushed them
against their timeouts. `--mode development` keeps `import.meta.env.MODE` as `development` (dev-only
UI).

`VITE_*` values are baked into the bundle at build time. Client source is mounted read-only, and the bundle is built inside the container on startup.

## Project Structure

The single `playwright.config.ts` defines 2 projects:

| Project         | Purpose                                              |
| --------------- | ---------------------------------------------------- |
| `e2e-web`       | Regular tests                                        |
| `e2e-scheduler` | Tests that wait on real scheduler ticks and backoffs |

## For AI Agents

**Assert through the rendered UI, never via API calls.** Verify outcomes by navigating to the relevant page (e.g. a feed's connections view) and asserting on what is displayed (`getByRole`, `toBeVisible`, `toHaveCount(0)`, input values). Do NOT assert outcomes with `page.request.*` — API calls are only for test setup/teardown (creating and deleting fixtures), never for the assertion itself. An API assertion both diverges from real user behavior and can produce misleading results when its endpoint/shape differs from what the UI shows.

After making code changes, validate with:

```bash
# From repo root
npm run e2e

# Or from this directory
npm run e2e
```

To run only regular tests through the managed stack:

```bash
npm run e2e:web
```
