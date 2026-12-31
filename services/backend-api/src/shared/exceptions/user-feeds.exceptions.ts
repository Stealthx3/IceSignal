import { StandardException } from "./standard.exception";

const MAX_LISTED_FEED_TITLES = 10;

export interface FeedLimitReachedDetails {
  // "add" and "accept" count every feed; "enable" counts only feeds in use,
  // since a turned-off feed holds no slot.
  action: "add" | "accept" | "enable";
  maxFeeds: number;
  feedCount: number;
  // The feeds an enable left off.
  feedTitles?: string[];
}

export class FeedLimitReachedException extends StandardException {
  constructor(details: FeedLimitReachedDetails) {
    const message = describeFeedLimitReached(details);
    super(message);
    this.userMessage = message;
  }
}

function describeFeedLimitReached({
  action,
  maxFeeds,
  feedCount,
  feedTitles = [],
}: FeedLimitReachedDetails): string {
  const limit = `The limit is ${maxFeeds} ${maxFeeds === 1 ? "feed" : "feeds"}`;
  const verb = feedCount === 1 ? "is" : "are";

  if (action !== "enable") {
    return `Can't ${action} this feed. ${limit}, and there ${verb} already ${feedCount}, counting any that are turned off.`;
  }

  const usage = `${limit}, and ${feedCount} ${verb} in use.`;

  if (feedTitles.length <= 1) {
    return `Can't turn on ${feedTitles[0] ? `"${feedTitles[0]}"` : "this feed"}. ${usage}`;
  }

  const listed = feedTitles.slice(0, MAX_LISTED_FEED_TITLES).join(", ");
  const unlisted = feedTitles.length - MAX_LISTED_FEED_TITLES;

  return (
    `Can't turn on all ${feedTitles.length} feeds, so none were turned on. ${usage} ` +
    `Still off: ${listed}${unlisted > 0 ? ` and ${unlisted} more` : ""}.`
  );
}
// Adding a feed to a dormant workspace (billing enabled, no benefit-granting
// subscription). Distinct from FeedLimitReachedException so the client can
// show the workspace activation prompt instead of a generic limit error.
export class WorkspaceNotSubscribedException extends StandardException {}
export class BannedFeedException extends StandardException {}
export class SourceFeedNotFoundException extends StandardException {}
export class RefreshRateNotAllowedException extends StandardException {}
export class PremiumFeedsPlanRequiredException extends StandardException {}
export class PremiumFeedsLimitReachedException extends StandardException {}
// Reddit fetches through the feed owner's own OAuth grant (the official API
// meters per user and serves nothing anonymously); without one a reddit feed
// would never fetch.
export class RedditConnectionRequiredException extends StandardException {}
export class ManualRequestTooSoonException extends StandardException {
  secondsUntilNextRequest?: number;

  constructor(
    message?: string,
    options?: { secondsUntilNextRequest?: number },
  ) {
    super(message);
    this.secondsUntilNextRequest = options?.secondsUntilNextRequest;
  }
}
export class FeedFetchTimeoutException extends StandardException {}
export class FeedTooLargeException extends StandardException {}
export class NoFeedOnHtmlPageException extends StandardException {}
export class FeedParseException extends StandardException {}
export class FeedRequestException extends StandardException {}
export class FeedInvalidSslCertException extends StandardException {}
export class FeedTooManyRequestsException extends StandardException {}
export class FeedUnauthorizedException extends StandardException {}
export class FeedForbiddenException extends StandardException {}
export class FeedNotFoundException extends StandardException {}
export class FeedInternalErrorException extends StandardException {}
