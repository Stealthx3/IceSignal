# IceSignal's version line and image references

- **Status:** accepted by the coordinating session (28 Dec 2026). The owner can still veto it.
- **Date:** 2026-12-28
- **Applies to:** `release.yml`, `docker-compose.yml`, `examples/docker-compose.yml`, `.env.example`, `README.md`

## Decision

1. **IceSignal starts its own version line.** It doesn't continue upstream MonitoRSS's 8.x.
   - Pre-releases are `v0.y.z`, optionally `-alpha.N` or `-beta.N`.
   - The first real release is `v1.0.0`.
   - Tags are created only by the owner, and `release.yml` runs only on a `v*` tag.
2. **Images are IceSignal's.** Releases publish `ghcr.io/stealthx3/icesignal-<name>` (#10). Both Compose files reference those images: user-feeds, feed-requests, monolith, bot-presence and discord-rest-listener.
3. **The version variable is `ICESIGNAL_VERSION`.**
   - It's required: the Compose files use `${ICESIGNAL_VERSION:?…}`, so Compose stops with a message when it's unset or empty.
   - There is no `latest` tag and no silent fallback. `.env.example` leaves it blank on purpose.
   - Upstream users rename `MONITORSS_VERSION` to `ICESIGNAL_VERSION`. The README's update steps, `.env.example` and `docker-compose.yml` all say so.
4. **Every release attaches the example Compose file and env file, pinned to that release.**
   - `release.yml` rewrites the required variable in the copy of `examples/docker-compose.yml` it attaches to `${ICESIGNAL_VERSION:-<version>}`, and sets `ICESIGNAL_VERSION=<version>` in the attached `example.env`.
   - A downloaded example therefore runs the images it shipped with. The step fails if either file doesn't come out with the version written in.
   - Upstream's `major >= 8` gate on these assets is removed.

## Why

- **The version line:** continuing at 8.x would suggest IceSignal releases are upstream releases. Starting at 0.x says the fork isn't stable yet.
- **No default version:** a default like upstream's `:-7`/`:-8` silently runs whatever that tag points to. A required variable makes every deployment choose its version.
- **The variable name:** renaming it keeps a leftover upstream `.env` from silently selecting a version.

## Notes

- **Tags `docker/metadata-action` makes:** for 0.x it creates `{{version}}` and `{{major}}.{{minor}}` but not `{{major}}`. For a pre-release it creates only `{{version}}`. Pin the exact version.
- **Left for the brand rename:** the Compose project name (`monitorss-prod`), the network names and the other `MONITORSS` references.
