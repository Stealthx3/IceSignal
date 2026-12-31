# Reddit account connections are off by default

- **Status:** accepted (the coordinating session's decision, 31 Dec 2026; the owner can still veto it)
- **Date:** 2026-12-31
- **Change:** the Reddit source adapter PR (#24)

## Question

The Reddit adapter reads a feed through Reddit's API when the feed's owner has connected a Reddit account, using the operator's registered Reddit app. Upstream required a connection for every Reddit feed. Reddit's current API and developer terms couldn't be read while the adapter was written: Reddit's sites refused the tools used. So it isn't known whether new apps need Reddit's approval, whether commercial or self-hosted use needs an agreement, or what the content rules are.

## Decision

Connecting Reddit accounts stays **off by default**, behind one explicit setting: `ICESIGNAL_REDDIT_ACCOUNTS=true` in the all-in-one image, `BACKEND_API_ENABLE_REDDIT_ACCOUNTS=true` in the separate-service setup. It stays off until the owner, or an instance's operator, has read Reddit's current terms.

While it's off:

- the control panel doesn't offer the connection;
- adding a Reddit feed needs no connection;
- no stored grant goes with a request, and grants aren't refreshed;
- Reddit feeds keep using Reddit's public `.rss`, as they do today.

The reason is written next to the setting in `docker/app/example.env` and `.env.example`, with a link to `docs/sources/reddit.md`.

## Consequences

- A new instance can add Reddit feeds with no Reddit app at all. (Upstream refused them without a connection.)
- An operator who has read the terms turns on Reddit's API path with one setting, plus their own app's credentials.
- When the owner has read the terms, this record and `docs/sources/reddit.md` get updated, and the default may change.
