import { UserFeedDisabledCode } from "../../repositories/shared/enums";

// The disable states that still occupy a feed-limit slot, so an already
// over-limit or manually-disabled scope isn't double-counted.
export const DISABLED_CODES_FOR_EXCEEDED_FEED_LIMITS = [
  UserFeedDisabledCode.ExceededFeedLimit,
  UserFeedDisabledCode.Manual,
];
