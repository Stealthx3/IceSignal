# ADR-013 — IceSignal's source adapters: in-repo, one contract, JSON Feed as the document format

**Status:** Accepted (staged: see *Rollout*)
**Date:** 2026-12-31
**Supersedes:** [ADR-012](012-platform-adapter-boundary.md)
**Decision record:** [the platform-provider hook, option C](../decisions/2026-12-27-platform-provider-hook.md)

## Context

IceSignal's first release adds sources beyond RSS and Atom: JSON Feed, GitHub, Reddit, YouTube, web page changes, Mastodon and Bluesky ([development plan](../development-plan.md), *New sources and destinations*). Upstream left a fetch-time seam in `feed-requests` (`src/platform-providers/`) for "platform" sources. ADR-012 put all platform knowledge in a private package, `@synzen/platform-adapters`, which IceSignal can't use: it isn't public, and a hard fork wants its adapters in the repository with tests.

The owner chose option C: keep upstream's fetch seam, put an in-repo registry behind it, and drop the private package and the billing that rides on the seam.

## Decision

1. **Adapters live in this repository.** Each source is one folder holding its adapter, its configuration schema and its fixture tests. Fixtures are recorded or synthetic responses, never live accounts or real credentials. Platform names, URL rules and response handling may appear in IceSignal code. ADR-012's rule against them no longer applies.

2. **One contract, two kinds.** Each adapter declares four things:
   - its **source kind** (`jsonfeed`, `github`, `reddit` and so on);
   - a **configuration schema** (Zod);
   - how its items get a **stable ID**;
   - how raw data becomes a **document**.

   **Pull adapters** run in `feed-requests` behind upstream's seam. They reuse its `httpGet` (timeouts, redirects, charset handling and the outbound address policy), its mapping of errors onto `RequestStatus`, and its freshness window. **Push adapters** (Bluesky's Jetstream, Mastodon streaming) live in one new `ingest-gateway` service, which publishes into the same pipeline.

3. **JSON Feed 1.1 is the document format.** An adapter hands back a JSON Feed document, not RSS. `user-feeds-next` reads JSON Feed 1.0 and 1.1 next to RSS and Atom, detecting it from the text. Each item's `id` is its stable ID. Source-specific fields travel as JSON Feed extensions (keys starting with `_`, for example `_github`), and placeholders can use them. RSS stays allowed, so upstream's seam and existing feeds keep working. An adapter may also pass a source's own RSS or Atom feed through unchanged when it has nothing to add: the Reddit adapter does this for feeds without the owner's grant. An adapter that replaces a source's own feed keeps that feed's item IDs, so existing feeds don't deliver old items again.

   JSON Feed carries structured fields, such as authors, tags, attachments and both dates, without XML escaping. It is also a source users subscribe to directly, so the same reader serves both. "Adapters can return Articles" (option C, step 2) means this: the article fields are the JSON Feed item fields, mapped in one place (`src/articles/parser/json-feed.ts`).

4. **Choosing an adapter.** An adapter is chosen by the feed's source kind. For sources fully identified by their URL (a GitHub repository, a subreddit, a YouTube channel), the URL matcher sets the kind when the feed is added. The source-kind and configuration fields on the feed arrive with the first adapter that needs settings, web page changes, which takes a CSS selector.

5. **Not tied to billing.** Routing a feed through an adapter depends only on its source, never on a premium flag. The private package, `usePlatformProvider`, `isMeteredPlatformFeed`, the premium feed policy and the Reddit-only routing branch are removed as the adapters land. Most of that goes with the removal of upstream's hosted-service code.

## Rollout

| Step | Change |
|---|---|
| 1 | `user-feeds-next` reads JSON Feed 1.0 and 1.1, so JSON Feed sources work end to end. This ADR. |
| 2 | An in-repo registry replaces `require('@synzen/platform-adapters')`. Adapter routing no longer depends on `usePlatformProvider`, and the private optional dependency goes. |
| 3 | GitHub (releases and tags) and Reddit as pull adapters that return JSON Feed. |
| 4 | YouTube as a pull adapter on the official Data API, with the operator's own key and off without one. It never falls back to the channel's Atom feed: YouTube's robots.txt disallows that path (corrected 31 Dec 2026). The owner accepted the two open points in YouTube's terms on 31 Dec 2026 ([decision](../decisions/2026-12-31-youtube-data-api.md)). It comes after the billing removal. |
| 5 | Source kind and configuration on the feed, and web page changes. |
| 6 | `ingest-gateway`, then Mastodon and Bluesky. |

## Consequences

- **Easier:** adding a source is one folder and one registry entry, and it is tested with fixtures in CI. The parsing half is shared, so a new adapter never touches dedup, filters, placeholders or delivery.
- **Easier:** feeds published as JSON Feed work with nothing else added.
- **Harder:** IceSignal owns every adapter's upkeep when a platform changes its API. Upstream's private adapters are no longer an option.
- **Changed from the plan:** the plan selects pull adapters by a source-kind field from the start. Here the URL sets the kind until web page changes needs settings, because no earlier source does.
