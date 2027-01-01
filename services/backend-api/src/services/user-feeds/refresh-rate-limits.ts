export const MAX_REFRESH_RATE_SECONDS = 24 * 60 * 60;

// "plan" is the instance's own minimum. The name is part of the API.
export type RefreshRateLimitSource = "plan" | "platform";

export interface RefreshRateLimits {
  // Smallest interval the server accepts for this feed, after both the
  // instance's minimum and any platform-provider cost floor.
  minimumSeconds: number;
  maximumSeconds: number;
  // Which bound sets the minimum: the instance or the platform provider.
  limitedBy: RefreshRateLimitSource;
}

export function resolveRefreshRateLimits(input: {
  // Fastest interval this instance allows, before floors.
  instanceMinimumSeconds: number;
  // Per-fetch cost floor of the feed's platform provider; 0 when none applies.
  premiumFloorSeconds?: number;
}): RefreshRateLimits {
  const premiumFloorSeconds = input.premiumFloorSeconds ?? 0;

  return {
    minimumSeconds: Math.max(input.instanceMinimumSeconds, premiumFloorSeconds),
    maximumSeconds: MAX_REFRESH_RATE_SECONDS,
    limitedBy:
      premiumFloorSeconds >= input.instanceMinimumSeconds ? "platform" : "plan",
  };
}
