# Reddit feeds: what an operator needs to know

IceSignal reads Reddit in two ways (`services/feed-requests/src/source-adapters/reddit/`):

- **With a feed owner's Reddit grant.** A user connects their Reddit account in the control panel. Their feeds then read listings from `oauth.reddit.com` with that user's token, under the operator's registered Reddit app.
- **Without a grant.** IceSignal fetches Reddit's public `.rss` feed for the listing and passes it through unchanged, as upstream's plain fetch path always did.

## Reddit account connections are off by default

`ICESIGNAL_REDDIT_ACCOUNTS` (in the all-in-one image; `BACKEND_API_ENABLE_REDDIT_ACCOUNTS` in the separate-service setup) defaults to `false`. While it's off:

- the control panel offers no Reddit connection, in user or workspace settings;
- adding a Reddit feed needs no connection;
- no stored Reddit grant goes with a feed's requests, and stored grants aren't refreshed;
- Reddit feeds read Reddit's public `.rss` like any other feed, in every scheduler path.

Upstream idled Reddit feeds that had no grant, and its comments say Reddit "serves nothing anonymously anymore". That hasn't been checked here. If Reddit refuses anonymous `.rss` requests from your instance, those feeds fail and, after the backoff's expiry, get disabled like any failing feed.

Set it to `true` only after reading Reddit's terms below, and with your own Reddit app configured. Removing a connection that was made earlier still works while it's off. (Decision: [2026-12-31-reddit-accounts-off-by-default](../decisions/2026-12-31-reddit-accounts-off-by-default.md).)

## Not yet checked against Reddit's current terms

Reddit's own policy pages (`redditinc.com/policies/data-api-terms`, `redditinc.com/policies/developer-terms`, the Data API wiki and the Responsible Builder Policy on `support.reddithelp.com`) couldn't be read when this page was written: the tools used refused or got 403 from those sites. **Before you offer Reddit feeds on an instance, read those pages yourself** and check:

1. **App registration and approval.** Connecting Reddit accounts needs a Reddit OAuth app (`BACKEND_API_REDDIT_CLIENT_ID` and `BACKEND_API_REDDIT_CLIENT_SECRET`). Check whether Reddit now approves new apps by hand, and what it asks of a self-hosted, open-source deployment where each operator registers their own app.
2. **Commercial use.** If your instance charges users, check whether Reddit's terms need a separate agreement for that.
3. **Unauthenticated `.rss`.** Check whether fetching public `.rss` feeds without OAuth is still allowed, and at what rate.
4. **Content rules.** Check the rules on storing and caching posts, removing deleted content, NSFW and quarantined communities, and using data for AI training. IceSignal stores the fetched feed and the delivered articles, and it deletes neither when Reddit removes a post.

If the terms rule out your use, or need an approval you don't have, don't connect Reddit accounts: the plain `.rss` path is all that's left, subject to point 3.

## User-Agent

Reddit asks API clients to identify themselves as

```
<platform>:<app ID>:<version string> (by /u/<Reddit username>)
```

for example `linux:example-icesignal:v0.1.0 (by /u/example_operator)`. Reddit also asks clients never to fake their user-agent. This comes from Reddit's archived API wiki (last edited in 2015); confirm it against the current Data API wiki. Set it with `FEED_REQUESTS_REDDIT_USER_AGENT`, using your own app ID and your own Reddit username. Without it, Reddit requests send the feed user-agent (`FEED_REQUESTS_FEED_REQUEST_DEFAULT_USER_AGENT`).

## Rate limits

The archived wiki gives 60 requests a minute for OAuth clients, reported in `X-Ratelimit-Used`, `X-Ratelimit-Remaining` and `X-Ratelimit-Reset` (seconds until the window resets). Current limits may differ, and it isn't stated whether they apply per app or per user. IceSignal reads those headers: a rate-limited fetch waits until the reset and doesn't mark the feed as failing.

## Behaviour worth knowing

- **Quarantined communities** most likely answer 403 through the API unless the grant's account has opted in. A 403 shows as a refused fetch.
- **NSFW posts aren't filtered.** On feeds read through a grant, a post marked NSFW has the article field `_reddit__over_18` set to `true`; on other posts the field is missing, because the parser drops false values. A connection filter can use it: for example, "`_reddit__over_18` does not contain `true`" leaves NSFW posts out. Feeds read from the public `.rss` have no such field.
- **Deleted posts** stay in any article IceSignal already delivered.
- **Article IDs** are the posts' fullnames (`t3_<id>`), the same IDs Reddit's Atom feed uses, so moving a feed between the two paths doesn't deliver its posts again.
