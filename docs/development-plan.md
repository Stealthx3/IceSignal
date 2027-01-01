---
title: "IceSignal Development Plan"
subtitle: "The IceSuite hard fork of MonitoRSS — second edition"
author: "IceSuite project"
date: "2026-11-28"
lang: en-US
rights: "Working document — IceSuite project"
---

# Summary

IceSignal is the IceSuite fork of MonitoRSS, a service that delivers news feeds to Discord. It will replace the IceRSS deployment. The repository is `Stealthx3/IceSignal`; upstream is `synzen/MonitoRSS`.

IceSignal has four goals:

- A simpler development cycle and production deployment.
- An appropriate GPL license, with credit to upstream whether or not the license requires it.
- IceSuite family branding, with IceSignal replacing the IceRSS name.
- Sources beyond RSS: modern news-fetching and update-watching protocols.

**Decided so far:**

- **Hard fork.** IceSignal stops tracking upstream and restructures freely.
- **Fork point.** The fork is taken from upstream's most recent commit on the day development starts.
- **Name.** IceSignal is the final name; the IceRSS brand kit is renamed.
- **License.** AGPL-3.0-or-later, with upstream's MIT notices kept.
- **First-release sources beyond RSS:** Atom and JSON Feed; YouTube, Reddit and GitHub; Mastodon and Bluesky; web page changes.
- **Delivery.** Discord in the first release; ntfy/Gotify, Matrix and Apprise in a later wave.
- **Production deployment.** The all-in-one app image.
- **Cutover.** IceRSS has no customizations, so there is nothing to carry over.

**Fork readiness.** Nothing has to be written from scratch for the fork to work. At today's candidate fork point, every service and the control panel install and build on their own. Four things the code still gets from upstream need to be brought into the repository or repointed (chapter 4). A fork-audit tool in the repository re-checks all of this on fork day (chapter 3).

## Changes in this edition

- The fork strategy changed from the recommended overlay fork to a hard fork. The upstream-sync branch, weekly sync workflow and seams register are gone.
- New chapters: *The fork point* (chapter 3) and *Fork readiness* (chapter 4).
- The license, name, first-release sources, delivery destinations and deployment target are now decisions rather than options.
- All open questions from the first edition are answered; the only one left is settled on fork day.
- Branding now names the Glacier palette and IceSuite theme style as the parent look.
- New-protocol planning is reorganized around the first-release list, and a section on delivery destinations is added.
- Proofread throughout; personal details removed from the byline.

# What we're working with

MonitoRSS is a TypeScript monorepo of about six services around a RabbitMQ event bus. It uses MongoDB, Postgres and Redis for storage, and the control panel is built with React 19, Chakra UI v3 and Vite.

**Upstream is active and well documented.** It gets about 20 commits a month. Since May 2026 the maintainer has recorded architecture decisions (ADRs) in `docs/adr/`, and those records already plan for multi-platform delivery adapters and new worker services. The pipeline in `user-feeds-next` runs in clear stages (parse, dedup, filter, format, deliver), with all Discord-specific code isolated in `delivery/discord/`.

**Fetching works only on URLs.** The `feed-requests` service "sees URLs, not feeds" (ADR-009), and parsing is hardwired to the `feedparser` library, which reads RSS and Atom. This is where new sources have to plug in.

**Deployment is heavy.** The production compose file runs 13 containers, including two one-shot migration jobs and a schedule emitter, through an `extends:` chain across three root compose files. There is also an e2e compose file, and each service has its own `docker-compose.test.yml`, `Dockerfile.dev` and `Dockerfile.test`. The development entry point is a PowerShell script.

**`.env.example` ships a fixed session secret and salt.** The README says to replace them, but an install that skips that step runs with a publicly known secret. Setup should generate these values.

**Branding is contained.** About 170 "MonitoRSS" strings sit in roughly 120 files, mostly email templates, the legal footer, pages and the Discord message preview. The client uses i18next locale files for most user-facing text.

# The fork point

## The rule

IceSignal forks from upstream's most recent commit on `main` on the day development starts. Until then, `Stealthx3/IceSignal` stays an unmodified mirror apart from planning material on feature branches.

## Upstream today (28 November 2026)

- **`main` hasn't moved since 13 November** (`b008573`, "Improve delivery logging clarity"). If development started today, the fork would be that commit, which is the one the readiness audit covers.
- **A large branch is likely to land first.** `platform-source` is 14 commits ahead of `main`, touches about 190 files and was still getting commits on 28 November. It is the source of `@monitorss/contracts` 0.4.1, already on npm. If it merges before fork day, IceSignal inherits it:
  - **A private package.** It adds `@synzen/platform-adapters` as an optional dependency. The package isn't on public npm and has no public repository. Upstream's code describes it as absent from open-source builds and leaves the feature inert without it. The audit confirmed all five services still build without it.
  - **A private registry setting.** New `.npmrc` files in `backend-api` and `feed-requests` send every `@synzen` package to GitHub Packages using upstream's token. IceSignal would remove them once `discord-rest` is vendored.
  - **A platform-provider hook.** This is a way to fetch some sites through dedicated adapters instead of a plain HTTP fetch. It overlaps with IceSignal's new-sources goal. Decided: if the hook is in upstream `main` on fork day, evaluate it then against IceSignal's adapter contract and either build on it or remove it.
  - **Hosted-service billing.** Premium feeds and a metered rollout for platform feeds. These belong to upstream's paid service and stay switched off when self-hosted.
  - **Four new settings:** `BACKEND_API_MAINTENANCE_INTERVAL_MS`, `BACKEND_API_PLATFORM_FEED_URL_SYNC_ENABLED`, `BACKEND_API_PREMIUM_FEEDS_MIN_REFRESH_RATE_SECONDS` and `FEED_REQUESTS_PLATFORM_RESPONSE_FRESHNESS_SECONDS`.
  - **A possible Reddit regression.** A commit titled "Remove reddit oauth" moves Reddit's signed-in fetching onto the platform layer. Since 28 November, a platform URL with no adapter falls back to normal fetching, so Reddit feeds should keep working, but a self-hosted install may lose fetching through a Reddit login. This hasn't been confirmed. It doesn't affect the cutover, because no IceRSS feed uses a Reddit login, but it matters for IceSignal's own Reddit adapter in the first release.

## The fork-audit tool

`tools/fork-audit/fork-audit.mjs` re-runs the readiness audit against any upstream commit. It needs only git, Node and npm. Each run writes two files to `docs/fork-audit/`: a report to read and a JSON file for later comparison. It checks:

- upstream-owned packages, how they are installed, their licenses and where their source lives;
- private packages, which are blockers if required and noted if optional;
- `.npmrc` files that send packages to a registry other than public npm;
- upstream image names in compose files and workflows;
- references to upstream's hosted service;
- commits, files and settings that changed since a baseline commit;
- upstream branches ahead of the fork point;
- with `--build`, an install and build of every service in isolation, the way its Dockerfile does.

The first report, for `b008573`, is in `docs/fork-audit/2026-11-28-b00857357.md`. It found no blockers, four items needing action and two for information.

## On fork day

1. Run `node tools/fork-audit/fork-audit.mjs --build`. It compares against `b008573` by default.
2. Settle anything new it reports. If `platform-source` has merged, evaluate the platform-provider hook and decide whether to build on it or remove it.
3. Record the fork commit and date in `NOTICE`, the README's upstream credit and IceSignal's first ADR.
4. Rebase the planning branch onto the fork commit. It adds new files and three lines to `.gitignore`, so the rebase is mechanical.

After the fork, the same tool can be pointed at later upstream commits, with `--baseline` set to the fork commit, to see what upstream has changed and pick up individual fixes by hand.

# Fork readiness

## Result

Nothing has to be written from scratch. At `b008573`, all five services and the control panel client install and compile from their own folders, which is how the Dockerfiles build them. All runtime settings are things IceSignal supplies itself: database addresses, its own Discord bot, and internal API keys. Every third-party integration is optional: Paddle billing, Sentry, Freshdesk, Datadog, Reddit sign-in, SMTP and S3 storage. The curated feed list ships inside the repository.

## Needs action before the fork

| Item | Why it matters | Fix |
|---|---|---|
| **Shared packages come from npm in image builds.** `@monitorss/contracts` and `@monitorss/logger` exist in `packages/`, but each Docker build sees only its own service folder and downloads them from npm. | Local development uses the in-repo copies and images use upstream's. Once IceSignal changes contracts, services built as images will disagree with each other, and nothing will flag it. | Build images from the repository root so they use `packages/`. Rename the scope (for example `@icesignal/*`) at the same time, so nothing can resolve to upstream's packages by accident. |
| **The Discord delivery library lives outside the repository.** Both Discord services use `@synzen/discord-rest` 0.7.0-beta.17. | The public repository's default branch (`master`) stopped at 0.6.27 in June 2022. The source of the version in use is on its `dev` branch. | Copy the `dev` branch into `packages/discord-rest`. It is MIT-licensed and about 1,500 lines; its notice joins the others under `LICENSES/`. |
| **Release workflow uses upstream's image names.** `release.yml` hard-codes `synzen/monitorss-*`. | Releases from IceSignal's repository would fail. | Point it at IceSignal's registry. |
| **Compose pulls upstream's images.** `docker-compose.yml` pulls `ghcr.io/synzen/monitorss-*`. | A production install would run upstream's code, not IceSignal's. | Point it at IceSignal's own image (chapter 5). The main image workflow already publishes under the repository's own account. |

## Smaller fixes

- **CI secrets.** The e2e workflow reads upstream's Paddle billing secrets. It probably runs without them; confirm on the first CI run.
- **A dev proxy.** One Vite dev-server proxy setting points at `my.monitorss.xyz`. It affects only the local dev server, not the built site.

## Safe to remove during branding

Upstream's hosted-service code doesn't run on a self-hosted install, because each piece checks for the `monitorss.xyz` hostname or a setting IceSignal doesn't set. That covers the Termly cookie banner, legal notices, the Relayvale LLC footer, Paddle billing, Sentry and Freshdesk. A hard fork can delete it outright. There are no terms or privacy pages on a self-hosted install; IceSignal needs its own only if it serves people beyond the operator's own circle. The retired `user-feeds` placeholder service and the unused gRPC settings can go too.

## Not yet verified

- Container image builds. Docker Hub wasn't reachable from the audit environment.
- Builds on Node 24, which the Dockerfiles use. The audit used Node 22.
- The full stack running together. The first `docker compose up` belongs in a lab VM.
- That the `discord-rest` `dev` branch builds exactly what npm ships. The version numbers match.

# Simplifying development and deployment

## Development

- **Root-context builds.** Images build from the repository root, so the shared and vendored packages in `packages/` are part of every build (chapter 4).
- **One Dockerfile per service.** Each service gets one multi-stage Dockerfile with `dev`, `test` and `prod` targets, replacing the three variants.
- **One root lockfile.** ADR-006 moved the repository to npm workspaces, but per-service lockfiles are still in the tree.
- **A task runner.** A `justfile` (or Taskfile) provides `just dev`, `just test <svc>`, `just e2e` and `just audit`, replacing `dev.ps1` and the per-service `test.sh` scripts.
- **A devcontainer.** A fresh lab VM is one command away from a running development stack.
- **Release hygiene.** Conventional commits, release-please for versioning, and Renovate for dependency updates.

## Deployment

**Decided: production runs the all-in-one app image.** All Node services run in one container under s6-overlay, which leaves about five containers: the app plus MongoDB, Postgres, Redis and RabbitMQ. This is the usual shape for self-hosted apps and the biggest simplicity gain over today's 13 containers.

The image and its compose file include:

- healthchecks for the app and every datastore;
- database migrations run by the app at startup, before its services start, instead of as separate one-shot containers;
- secrets generated on first run instead of shipped in `.env.example`;
- a `.env` cut down to about five required values: bot token, client ID, client secret, domain, and the contact email for the user-agent string;
- publication as `ghcr.io/stealthx3/icesignal`.

**Development keeps separate containers.** The dev compose file still runs each service on its own, so one service can be restarted or debugged without the rest. Both setups build from the same multi-stage Dockerfiles.

**Later, if needed:** Podman Quadlet units or a Helm chart, if IceSuite moves off plain Docker Compose.

# License and credit

**The change is allowed.** The MIT license permits distributing a derivative work under the GPL family, provided the original MIT copyright and permission notice is kept for upstream's code.

**Decided: AGPL-3.0-or-later.** IceSignal is a network service, and the AGPL requires anyone who runs a modified version as a service to offer that version's source to its users. It also matches Nextcloud and RomM elsewhere in the suite. The *or later* form lets future versions of the AGPL apply without a relicense.

## File layout

<!-- REUSE-IgnoreStart -->
- **`LICENSE`:** the AGPL-3.0 text; new files carry `SPDX-License-Identifier: AGPL-3.0-or-later`.
<!-- REUSE-IgnoreEnd -->
- **`LICENSES/`:** upstream's MIT notices, preserved verbatim. The root notice reads "Copyright (c) 2023" with no holder named, and `packages/logger` carries "Copyright (c) 2021 MonitoRSS". The vendored `discord-rest` package adds its own notice.
- **`NOTICE` and a README section:** credit to synzen and the MonitoRSS project, with the fork commit and date.
- **SPDX headers** following the REUSE specification, so tooling can check the mixed licensing.

Separately running services under licenses the AGPL can't absorb, such as MongoDB, doesn't create a conflict. Still, run a dependency license audit before the switch.

## Sharing work with upstream

AGPL code can't flow back to MIT-licensed upstream on its own. The IceSignal maintainer owns the copyright on their own code, though, and can offer a generic fix to upstream under MIT as a separate patch. A hard fork makes this occasional rather than routine.

*This is the standard reading of MIT-to-GPL relicensing, not legal advice. Have it checked if anything commercial depends on it.*

# Branding: IceRSS → IceSignal

**The parent look.** The Glacier palette and the IceSuite (tuxedo) theme style: cyan glow on dark backgrounds, charcoal glow on white. The wordmark follows the suite's wordmark rules, inherited from IceBreaker, whose own assets are a reference only and aren't modified.

**Direct edits.** A hard fork doesn't need an overlay layer, so branding changes the files themselves:

- the mark, wordmark and favicons, from the renamed IceRSS brand kit;
- the Chakra UI v3 theme tokens;
- the i18next locale strings and the remaining hard-coded "MonitoRSS" text;
- the email templates (`backend-api/email-preview` has 12 occurrences);
- removal of upstream's hosted-service code (chapter 4).

**Internal identifiers.** A hard fork can rename anything, but keep the `rss` database name and the RabbitMQ queue names. That makes the IceRSS cutover an image swap rather than a data migration. Package scopes can change freely once the shared packages are built from the repository.

**Suite integration options:**

- a "Part of IceSuite" footer link;
- Keycloak OIDC as an optional control-panel login (Discord sign-in has to stay, because it grants the Discord server permissions);
- a bot presence and user-agent string of `IceSignal/x.y`.

**Cutover.** IceRSS runs MonitoRSS with no customizations, and none of its feeds use a Reddit login, so nothing has to be carried over. Run IceSignal against a copy of the IceRSS databases in a lab VM, compare deliveries, then switch over.

# New sources and destinations

## The architecture change

Add a *source adapter* contract to the shared contracts package. Each adapter declares:

- which kind of source it is;
- a schema for its configuration;
- how its items get a stable ID;
- how it turns raw data into a standard Article.

Everything after that (dedup, filters, placeholders and Discord delivery) works unchanged.

There are two kinds of adapter:

- **Pull adapters** extend `feed-requests` (fetching) and `user-feeds-next` (parsing), selected by a source-kind field on the feed.
- **Push adapters** live in one new **`ingest-gateway`** service. It holds the long-lived connections and publishes items into the existing pipeline. ADR-001 already describes this shape for new capabilities.

If upstream's platform-provider hook is in the fork, decide on fork day whether pull adapters plug into it or replace it (chapter 3).

## First release

| Source | Adapter | Notes |
|---|---|---|
| **Atom** | Existing parser | `feedparser` already reads Atom. The work is tests and making Atom visible as a source type in the control panel. |
| **JSON Feed 1.1** | Pull | Small; proves the adapter contract. |
| **YouTube** | Pull | The official Data API, with each operator's own key; off without one. No fallback to the channel's Atom feed, which YouTube's robots.txt disallows. WebSub may come later as a trigger. Everyone on an instance with YouTube on agrees to its terms at sign-in. Comes after the billing removal ([decision](decisions/2026-12-31-youtube-data-api.md)). |
| **Reddit** | Pull | IceSignal's own adapter, independent of upstream's private platform package (see the Reddit note in chapter 3). |
| **GitHub** | Pull | Releases and tags through the GitHub API, using conditional requests to stay within rate limits. |
| **Mastodon** | Push or pull | An account's public posts through the Mastodon API or streaming. A full ActivityPub follower can come later. |
| **Bluesky** | Push | Posts from chosen accounts, filtered out of the Jetstream firehose. |
| **Web page changes** | Pull | A CSS or XPath selector on a page, with a diff against the last capture. |

**Suggested order:** JSON Feed first, to prove the contract. Then GitHub, Reddit and YouTube (pull), web page changes, and finally Mastodon and Bluesky (the first push sources, proving `ingest-gateway`).

## Later waves

| Group | Sources |
|---|---|
| **Feeds** | Podcasting 2.0 namespace plus Podping; generic WebSub for any hub-enabled feed |
| **Social** | Native ActivityPub (Lemmy, PeerTube and other fediverse software); Nostr relays |
| **Update watchers** | GitLab and Forgejo releases; new tags in OCI container registries; npm, PyPI and crates.io; Flathub/AppStream and F-Droid releases |
| **Generic watchers** | JSON APIs with JSONPath; iCal events |
| **Bridges** | Inbound email to feed (newsletters); a generic incoming webhook endpoint |
| **IceSuite-native** | New items in IceFin, IceRom and IceTome |

## Delivery destinations

**Decided:** the first release delivers to Discord only. A later wave adds three destinations:

| Destination | What it reaches |
|---|---|
| **ntfy / Gotify** | Self-hosted push notifications to phones and desktops |
| **Matrix** | Rooms on a Matrix homeserver |
| **Apprise** | One adapter covering dozens of services, including email, Telegram and Slack |

Upstream already isolates Discord in `delivery/discord/`, which is the branching point ADR-008 set up for other platforms. Each new destination becomes a sibling folder with its own payload builder, sending and error handling. Templates and filters stay shared, and each connection on a feed picks its destination. Message formatting currently assumes Discord embeds, so the first non-Discord destination includes a plain-text and Markdown rendering of each article.

# Building features

**Adapters are the main extension point.** Adding a source means adding one folder with a config schema, an adapter and test fixtures. A contract test harness runs every adapter in CI, with no pipeline edits.

**Testing.** IceSignal sits with the suite's server plug-ins and services. That means API contract tests against hermetic servers (recorded fixtures for each source), soak tests, canaries, and one end-to-end pass through the control panel.

**Decisions are written down.** IceSignal keeps its own ADRs in `docs/adr/`, numbered after upstream's, beside the decision and action log the IceSuite standards require. The README carries the goals, features, upstream credit with the fork commit, divergences from upstream, and a link to the progress page.

**Packaging.** Container images are the deliverable. The IceSuite test repository can run a test deployment of each release candidate.

**Upstream after the fork.** The fork-audit tool, pointed at a later upstream commit with the fork commit as its baseline, shows what upstream has changed. Useful fixes can be picked up by hand. Generic IceSignal fixes can be offered back as MIT patches when that's worthwhile.

# Decision log

| Date | Decision |
|---|---|
| 2026-11-27 | IceSignal is a hard fork of MonitoRSS, not an overlay fork that tracks upstream. |
| 2026-11-28 | The fork point is upstream's most recent commit on the day development starts. |
| 2026-11-28 | IceSignal is the final name; the IceRSS brand kit is renamed. |
| 2026-11-28 | The license is AGPL-3.0-or-later, with upstream's MIT notices kept. |
| 2026-11-28 | First-release sources beyond RSS: Atom and JSON Feed; YouTube, Reddit and GitHub; Mastodon and Bluesky; web page changes. |
| 2026-11-28 | IceRSS has no customizations and no feeds that use a Reddit login; nothing is carried over at cutover. |
| 2026-11-28 | The first release delivers to Discord only; ntfy/Gotify, Matrix and Apprise follow in a later wave. |
| 2026-11-28 | Production runs the all-in-one app image. |
| 2026-11-28 | If upstream's platform-provider hook is in `main` on fork day, it is evaluated then, and IceSignal either builds on it or removes it. |
| 2026-12-31 | YouTube goes through the official Data API with each operator's own key, not through WebSub with the channel's Atom feed as fallback. |
| 2026-12-31 | YouTube is built and released, with two open points in its terms accepted. Everyone who uses an instance with YouTube on agrees to its terms and privacy policy at sign-in, and the old channel addresses are no longer fetched from the same release on ([decision](decisions/2026-12-31-youtube-data-api.md)). |

# Open items

No planning questions are open. One decision is made on fork day:

- **The platform-provider hook,** if `platform-source` has merged into upstream `main`: build IceSignal's adapters on it, or remove it (chapter 3).

# Sources

- IceSignal repository: <https://github.com/Stealthx3/IceSignal>
- MonitoRSS repository: <https://github.com/synzen/MonitoRSS>, including its `platform-source` branch and its architecture decision records (ADR-001 through ADR-011) in `docs/adr/`
- discord-rest source: <https://github.com/synzen/discord-rest>, `dev` branch
- npm registry entries for `@monitorss/contracts`, `@monitorss/logger` and `@synzen/discord-rest`
- Fork audit of `b008573`: `docs/fork-audit/2026-11-28-b00857357.md` in the IceSignal repository
