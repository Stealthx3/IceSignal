# YouTube through the official Data API, with each operator's own key

- **Status:** accepted (the owner's decision, 31 Dec 2026). Not built yet: it comes after the removal of upstream's hosted-service billing.
- **Date:** 2026-12-31
- **Sources read, 31 Dec 2026:** YouTube's API terms, developer policies and their guide, and the branding, quota and audit pages. This is a reading of those texts, not legal advice. Section numbers are from the developer policies.

## Question

IceSignal reads YouTube channels today through `youtube.com/feeds/videos.xml`, a path that YouTube's robots.txt disallows. The official Data API is the supported way. Its rules ask more of an app than any other source does. Two points stay open after reading them:

1. **One Google project per app (III.D.1).** IceSignal is one program that many people run, each with a project of their own. We read each instance as an app of its own: its operator runs it, uses only their own key and gains no extra quota. The text doesn't say so.
2. **Messages already sent to Discord.** Data from the API may be stored for 30 days at most (III.E.4). The rules don't say whether a message that was sent counts as stored data.

## Decision

The owner decided: **build and release it, accepting both open points.** With it:

- **Everyone who uses an instance with YouTube switched on agrees to its terms and privacy policy when signing in.**
- **The old channel addresses are no longer fetched, from the same release on.** This holds for every instance, with or without a key.
- Each operator uses their own Google key. IceSignal ships none, and supplies templates for the operator's short terms and privacy policy.
- If YouTube answers either open point differently, the switch is the key: without one, no request goes to YouTube.

## Switching it on

YouTube is off until the operator has set all of these:

| Setting | What it is |
|---|---|
| The API key | From the operator's own Google project. It goes to Google in a request header, never in an address, a log or the browser. |
| The address of the terms | They say that users of the instance agree to YouTube's Terms of Service, with a link. |
| The address of the privacy policy | It says that the instance uses YouTube API Services, links Google's privacy policy, and says what is stored, for how long and how to have it deleted. |
| The version of both texts | A date that the operator raises when either text changes. |

If one is missing, YouTube stays off and the start-up log says which. The setting names come with the code.

The templates are two short Markdown files, next to the operator documentation. They already describe what IceSignal stores. The operator fills in their name and a contact address and publishes them.

## The agreement

- **Who:** everyone who signs in to an instance with YouTube on, whether or not they follow a YouTube channel. Instances without YouTube don't ask.
- **When:** after signing in and before the control panel opens. Someone who was already signed in sees it on their next action, because the server checks it, not only the page.
- **What is recorded:** the date and time, and the version of the texts. Nothing else, such as an IP address. The record is part of the account and is deleted with it.
- **When the text changes:** the operator raises the version, and everyone is asked again. Until then the earlier agreement counts for the feeds that are already running.
- **Without agreeing**, a person can still read both texts, sign out, and **delete their account**. Nobody is locked out of that, and deleting doesn't need the agreement first.
- **Feeds of someone who hasn't agreed:** their YouTube feeds are paused. Their other feeds keep delivering as before. In a workspace, the workspace's owner is the one whose agreement counts for its feeds.

## Existing channel subscriptions

In the release that stops the old addresses, a subscription is never deleted, and neither are its connections, filters or message settings. What a person sees depends on the instance:

| Situation | What happens | Message on the feed |
|---|---|---|
| YouTube is on and the feed's owner has agreed | The feed goes on through the API. The channel ID is already in the old address. | None |
| YouTube is on, no agreement yet | Paused until the owner agrees, then it goes on by itself. | "Paused: YouTube feeds need your agreement to this instance's terms." with a link to the texts |
| YouTube is off | Paused until the operator switches YouTube on. | "Paused: YouTube isn't set up on this instance. Ask the person who runs it." |
| The address can't be matched to a channel or playlist | Paused. | "Paused: this YouTube address can't be read any more. Add the channel again by its @handle." |

- **Paused isn't failing.** No failure is counted, no backoff runs, and the feed is never turned off because of it.
- The feeds page shows one notice with the number of paused YouTube feeds, so nobody has to find them one by one. People who receive email about turned-off feeds get one email that lists theirs.
- **No old videos again.** Videos keep the IDs they have in today's feeds (`yt:video:<id>`), so a feed that moves to the API doesn't post them a second time.
- **After a pause**, videos that were published meanwhile are delivered if the pause was shorter than 30 days. After a longer one, the records of earlier videos are gone (see below). The first check then only notes what is there and posts nothing.
- **Operators are told before they update.** The release notes start with it, the start-up log gives the number of paused YouTube feeds, and the install page says how to get a key.

The old path is refused in the fetch service itself, also when another address redirects to it. So no other part of IceSignal can still reach it. Channel pages on `youtube.com` aren't read either: channels are found through the API.

## Stored data: 30 days

| Data | Today, for any feed | For YouTube |
|---|---|---|
| Fetched responses | Short-lived cache | The same |
| Channel name and IDs | For as long as the feed exists | Refreshed within 30 days; a channel that can't be refreshed loses its stored name |
| Which videos were seen (hashes) | 12 months | Deleted 30 days after the video was last in a response |
| Delivery records | 2 months, with the article's title | Kept without the title or other data from YouTube |
| Sent Discord messages | Not stored by IceSignal | Accepted open point 2 |

The address or ID that a person typed in is theirs and stays with the feed. A daily job does the deleting, and a test covers each row.

## Deleting on request

- **By a person:** deleting a YouTube feed deletes what is stored from YouTube for it, unless another feed on the instance follows the same channel. Deleting the account does this for all of the person's own feeds. Both happen at once, well within the 7 days the rules allow.
- **By request to the operator:** the privacy policy names a contact. One command deletes the YouTube data of one person or one channel.
- **When an operator stops:** the same command deletes all YouTube data on the instance. Removing the key pauses the feeds at once, and the 30-day job deletes the rest.
- Messages in Discord belong to the server they were sent to. IceSignal doesn't delete them; the privacy policy template says so.

## How it works

- **Adapter:** one folder next to GitHub and Reddit, returning JSON Feed ([ADR-013](../adr/013-source-adapter-contract.md)).
- **Adding a channel:** by its address, `@handle` or channel ID, or by a playlist address. Old `/c/…` addresses can't be looked up without the API's search, which has a limit of its own, so the control panel asks for the `@handle`.
- **Message by default:** the link to the video and nothing else from the API. Discord makes its own preview. Title, description and thumbnail are available as placeholders and are passed on unchanged.
- **Attribution:** YouTube's icon, unaltered and linking to YouTube, on YouTube feeds in the control panel.
- **No video or audio is copied,** and nothing guesses whether a video is a Short.
- **No fallback** to the old address or to reading web pages.

**Quota.** A project gets 10,000 units a day by default. Checking a channel costs 1 unit, for up to 50 videos. Feeds that follow the same channel share one request. With 1,000 units kept for lookups, 9,000 remain:

| Check every | Channels |
|---|---|
| 10 minutes | 62 |
| 30 minutes | 187 |
| 60 minutes | 375 |

With more channels than fit, all YouTube feeds slow down evenly, and the control panel shows the real interval. If the quota still runs out: "YouTube's daily limit is reached. Checks resume at <time>." Neither that nor a refused key counts as a failure of the feed. The operator sees a refused key in the log, without the key itself.

**For operators, in the documentation:** access to YouTube data can't be sold without YouTube's written approval. More quota needs an audit by YouTube, and YouTube may ask any project for one.

**Not in the first version:** push notifications (WebSub). They need a public address and a review of their own.

## Order of work

After the billing removal, in about three pull requests. None is released without the others:

1. **The agreement:** settings, templates, the record, the screen, and account deletion without agreeing.
2. **The adapter:** the API, quota, the 30-day rules, the deletion command, and the end of the old addresses with the paused state.
3. **The control panel:** adding channels, the notices, attribution, and the operator documentation.

## Consequences

- An operator who does nothing loses YouTube delivery when updating, and is told so beforehand. That is the price of no longer fetching a path that robots.txt disallows.
- On an instance with YouTube on, every person has one more step at sign-in.
- Each instance depends on a Google project that its operator keeps in good standing.
- IceSignal's project itself doesn't contact Google or YouTube about this.
