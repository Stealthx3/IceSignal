# Shared packages: the `@icesignal` scope, workspace-only

- **Status:** proposed, in the readiness PR that renames the scope
- **Date:** 2026-12-27
- **Supersedes:** ADR-006 point 4 ("Internal packages stay publishable") and the publishing workflow in ADR-007
- **Plan reference:** the *Shared packages come from npm in image builds* row of the readiness table in `docs/development-plan.md`

## Decision

1. **The shared packages are `@icesignal/contracts` and `@icesignal/logger`.** The e2e workspace is `@icesignal/e2e` and the control panel is `@icesignal/control-panel`. Upstream's `@monitorss/*` packages stay on npm under upstream's control; nothing in IceSignal depends on them, so an install can't resolve to upstream's copy by accident.
2. **They are workspace-only.** Both `packages/*/package.json` files are `"private": true` with no `publishConfig`. Every service and every image (built from the repository root since the root-context PR) links them from `packages/`, so a change to a package reaches every service in the same commit. There is no publish step and no SemVer bump to make before an image build sees a change.
3. **One lockfile for the workspaces.** The root `package-lock.json` is the only lockfile for the root workspaces. The per-service lockfiles (`services/{backend-api,bot-presence,discord-rest-listener,feed-requests,user-feeds-next}/package-lock.json`) and `packages/logger/package-lock.json` are deleted; nothing read them once images were built from the root. The control panel (`services/backend-api/client`) isn't a workspace and keeps its own lockfile, as does `scripts/generate-curated-feeds`.

## Why

ADR-006 kept the packages published because upstream's Docker builds used per-service contexts and had to pull them from npm. IceSignal builds from the root, so that constraint is gone. Publishing a scope IceSignal doesn't own was never an option, and publishing under `@icesignal` would add a release step with nothing to gain. Marking the packages private also stops an accidental `npm publish`.

## What stays

- The ranges in each service's `package.json` (`^0.5.0`, `^2.0.0`) still have to match the package versions, or npm will try the registry. Bump them together.
  Two guards catch a mismatch. `scripts/ci/check-workspace-links.mjs`, run in User Feeds Tests, fails if any `@icesignal/*` entry in `package-lock.json` isn't a workspace link. The root `.npmrc` points the `@icesignal` scope at `registry.invalid`, so an install that falls back to a registry fails instead of fetching.
- The upstream ADRs (006, 007, 009) and the fork-audit reports keep the `@monitorss` names: they record upstream's design and the state at the fork point.
- `tools/fork-audit` still watches the `@monitorss/` and `@synzen/` scopes, so a reference that comes back through an upstream merge is flagged.
- The brand names (the root package `monitorss`, `monitorss-feed-requests-service`, the `monitorss.xyz` addresses) are left for the brand rename.
