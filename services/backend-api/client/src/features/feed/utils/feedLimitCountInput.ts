import type { GetUserFeedsInput } from "../api";

/**
 * Query whose `total` is the number of feeds that use up the current feed limit. A co-managed feed
 * uses its owner's place, so in personal scope only the person's own feeds count.
 */
export const feedLimitCountInput = (workspaceId?: string): GetUserFeedsInput => ({
  limit: 1,
  offset: 0,
  ...(workspaceId ? {} : { filters: { ownedByUser: true } }),
});
