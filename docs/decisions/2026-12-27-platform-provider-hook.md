# The platform-provider hook: build on it or remove it

- **Status:** accepted: option C, "keep the seam" (owner, 27 Dec 2026, in the coordinating session; sitting-queue row 83)
- **Date:** 2026-12-27
- **Fork point:** upstream `main` at `b373a89` (26 Dec 2026)
- **Plan reference:** *The fork point*, chapter 3, and *New sources and destinations*, chapter 8, of `docs/development-plan.md`

## Question

Upstream's `platform-source` branch merged into `main` on 29 November as #523, "Support specific feed platforms through generic fetch adapter", and was extended on 8 and 9 December. The plan says that if the hook is in upstream `main` on fork day, IceSignal evaluates it against its own adapter contract and either builds on it or removes it.

## What the hook is

**One seam, in `feed-requests` only.** At fetch time, `feed-requests` asks a router whether a feed URL belongs to a "platform". The router is in `services/feed-requests/src/platform-providers/`:

- `findMatchingPlatform(url)` turns a URL into an opaque identity: `{ platform, kind, value, … }`.
- A registry maps `platform → provider name → adapter factory`, with a default provider per platform.
- An adapter has one method, `fetchFeedDocument(identity, { bearerToken })`. It returns an **RSS document as a string**, with the platform's post ID in `<guid>` and the permalink in `<link>`, plus an optional freshness in seconds.
- Adapters get a shared `httpGet` built on the service's own fetch, so they inherit its timeout, redirect, charset and outbound address policy (the SSRF hardening from 24 to 26 December).
- Errors map onto the existing `RequestStatus` values, so backoff, disabling and health status work unchanged.

The RSS that comes back goes through the normal pipeline: `user-feeds-next` parses it with `feedparser`, then dedups, filters, formats and delivers it as usual.

**The registry is never in the repository.** `main.ts` loads it at runtime with `require('@synzen/platform-adapters')`. That package is an `optionalDependency` (0.23.0 at the fork point), isn't on public npm and has no public source. Without it the matcher always returns `null`, so every feed takes the plain HTTP path. ADR-012 (new upstream, "Keep platform-specific knowledge in the private adapters package") makes this the rule: platform names, URL rules and response handling belong in the private package and never in the open-source repository.

**What else rides on it:**

| Part | Where | Purpose |
|---|---|---|
| `usePlatformProvider` flag | `packages/contracts` (`url-fetch-batch`), backend-api schedule handler | Opts a feed into platform routing; tied to premium feeds |
| `isMeteredPlatformFeed` | backend-api feed model, repository, handlers, refresh-rate limits | Counts premium feeds per plan, sets their refresh-rate floor |
| Premium feed policy | `backend-api/src/shared/premium-feed-policy.json`, supporter-subscription routes, pricing pages | Upstream's hosted billing (Paddle) |
| `canonicalPlatformFeedUrl`, `platformDiscoveryHints` | feed-requests HTTP app, client `FeedDiscoverySearch/PlatformHint` | Rewrites a pasted platform URL; shows "supported source" hints from the package |
| Reddit special case | `feed-fetcher.ts` routes `platform === 'reddit'` through the adapter even without the flag | Signed-in Reddit fetching |
| e2e specs | `e2e/tests/feeds/platform-*.spec.ts` | Run only against the private package or a mock of it |

In all, about 36 non-test files and 19 test files in `services/`, `packages/` and `e2e/` reference the layer.

**Reddit, confirmed by reading the code (not run).** backend-api still keeps Reddit logins and attaches the owner's token to Reddit feeds as an `Authorization` header. Only the private `redditofficial` adapter builds the signed-in API URL from it. Without the package, a Reddit feed is a plain fetch of its public RSS URL, with the token header along for the ride. A self-hosted build therefore can't fetch through a Reddit login. IceRSS has no Reddit-login feeds, so the cutover isn't affected, but the plan's first-release Reddit adapter has to supply this itself.

## IceSignal's adapter contract, for comparison

The plan (chapter 8) defines a source adapter by four things: its source kind, a configuration schema, how items get a stable ID, and how raw data becomes a standard Article. Pull adapters extend `feed-requests` (fetching) and `user-feeds-next` (parsing), chosen by a source-kind field on the feed. Push adapters live in a new `ingest-gateway` service.

| | Upstream hook | IceSignal contract |
|---|---|---|
| How an adapter is chosen | Matching the feed URL | A source-kind field on the feed |
| Configuration | None; the URL is the only input | A schema per adapter |
| Stable ID | `<guid>` inside the RSS it returns | Declared by the adapter |
| Output | An RSS string, re-parsed by `feedparser` | A standard Article |
| Where adapters live | A private package, loaded at runtime | In the repository, with fixture tests |
| Push sources | Not covered | `ingest-gateway` |
| Tied to billing | Yes: premium flag, metering, refresh floors | No |

**What fits.** The fetch-time seam is in the right place, and its mechanics are good: the shared `httpGet` that keeps the outbound policy, the mapping of adapter errors onto `RequestStatus`, the freshness window, and URL canonicalization so dedup sees one URL. JSON Feed, GitHub, Reddit and the YouTube fallback can all be written to return a document through it.

**What doesn't.** Choosing by URL can't express a web-page-change source (any URL, plus a selector) or anything that needs settings. Returning RSS forces every source through `feedparser`, which loses fields an Article could carry. ADR-012's rule that adapters live out of the repository is the opposite of what a hard fork with in-repo adapters wants. And most of the layer's footprint is upstream's hosted billing, which IceSignal doesn't run.

## Options

**A. Build on it as it is.** Write IceSignal's adapters as an in-repo package shaped like `@synzen/platform-adapters`, keyed by URL, returning RSS. Least change now. It keeps the billing coupling, the Reddit special case and ADR-012's out-of-repo premise, and it can't host web-page-change or settings-driven sources without bending the contract.

**B. Remove it entirely.** Delete the router, the optional dependency, the flags, the premium/metered policy and the platform e2e specs, then build the plan's contract from nothing. Cleanest result, but throws away good fetch-side mechanics that would be rewritten almost line for line.

**C. Keep the fetch seam, remove the rest (recommended).** In practice this is "build on it", narrowed to the part that matches the plan:

1. Keep `platform-providers/` as the fetch half of IceSignal's pull adapters: the router shape, `httpGet`, error mapping and freshness. Replace the runtime `require` of the private package with an in-repo registry under `packages/`, and choose adapters by the feed's source kind, using URL matching only as a convenience when a feed is added.
2. Widen the adapter's return type so an adapter can hand back Articles directly (RSS stays allowed, so the existing path keeps working). That's the parsing half the plan puts in `user-feeds-next`.
3. Remove `@synzen/platform-adapters`, `usePlatformProvider`, `isMeteredPlatformFeed`, the premium feed policy and its routes and pricing copy, the Reddit-only routing branch, and the platform e2e specs. Most of this goes with the hosted-service removal the plan already schedules for branding.
4. Supersede ADR-012 with IceSignal's first ADR on the adapter contract.

Why: it keeps the work upstream did on the safe, well-tested part (fetch policy, failure taxonomy, freshness) and drops what only serves upstream's paid service or a private package. It changes none of the plan's decisions, and it gives the first JSON Feed adapter a working path on day one.

## What waits on this

- The all-in-one image unit, which the brief schedules after this decision.
- IceSignal's first ADR (adapter contract) and the JSON Feed adapter.
- Nothing in the fork-readiness items: root-context builds, vendoring `discord-rest`, and repointing the release workflow and Compose file don't depend on it. The private package stays optional, and all five services build without it (fork-day audit).

## Decision

**Option C** (owner, 27 Dec 2026). Keep the fetch seam behind an in-repo registry chosen by source kind, widen the adapter's return type to Articles, and remove the private package, the billing flags, the Reddit-only branch and ADR-012's out-of-repo rule.

The work belongs to the plan's adapter chapter and comes after the four fork-readiness items. IceSignal's first ADR records the adapter contract and supersedes ADR-012. Until then, the hook stays inert, as upstream ships it without the package.
