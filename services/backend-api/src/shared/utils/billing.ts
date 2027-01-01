import type { Config } from "../../config";
import premiumFeedPolicy from "../premium-feed-policy.json";
import {
  SubscriptionProductKey,
  UserFeedDisabledCode,
} from "../../repositories/shared/enums";

// The disable states that still occupy a feed-limit slot, so an already
// over-limit or manually-disabled scope isn't double-counted.
export const DISABLED_CODES_FOR_EXCEEDED_FEED_LIMITS = [
  UserFeedDisabledCode.ExceededFeedLimit,
  UserFeedDisabledCode.Manual,
];

// Workspace billing (subscriptions, dormancy, the never-activated creation
// cap) is on only when the supporter program is enabled AND Paddle is
// configured. BACKEND_API_ENABLE_SUPPORTERS is the master switch: turning it
// off yields the self-host posture (fully active workspaces, default benefits)
// even if Paddle credentials are still present. Paddle remains required so the
// billing endpoints never run without a Paddle client behind them.
export function isBillingEnabled(config: Config): boolean {
  return Boolean(
    config.BACKEND_API_ENABLE_SUPPORTERS &&
      config.BACKEND_API_PADDLE_KEY &&
      config.BACKEND_API_PADDLE_URL,
  );
}

// Feed limit each base workspace tier carries.
export const WORKSPACE_TIER_FEED_LIMITS = {
  [SubscriptionProductKey.Tier2]: 70,
  [SubscriptionProductKey.Tier3]: 140,
} as const satisfies Record<string, number>;

// Premium-feed capacity is a plan entitlement, not a percentage of purchased
// ordinary feed slots. The workspace ladder runs on the effective feed count;
// the Tier 2 pin (base rung even when older subscriptions carry add-ons) is
// applied where the subscription is known — see SupportersService.
export const PREMIUM_FEED_ALLOWANCES = {
  freePersonal: premiumFeedPolicy.freePersonal.slots,
  personal: premiumFeedPolicy.personal.slots,
  workspace: premiumFeedPolicy.workspace,
};

export const FREE_PERSONAL_PREMIUM_FEED_REFRESH_RATE_SECONDS =
  premiumFeedPolicy.freePersonal.minimumIntervalSeconds;
export const PERSONAL_PREMIUM_FEED_REFRESH_RATE_SECONDS =
  premiumFeedPolicy.personal.minimumIntervalSeconds;

export function resolveWorkspacePremiumAllowance(totalFeeds: number): number {
  const rung = [...PREMIUM_FEED_ALLOWANCES.workspace].reverse().find(
    (candidate) => totalFeeds >= candidate.totalFeeds,
  );

  return rung?.premiumSlots ?? PREMIUM_FEED_ALLOWANCES.workspace[0]!.premiumSlots;
}

// How long a conversion-in-progress guard suppresses feed-limit enforcement and
// blocks a second concurrent conversion. Comfortably longer than webhook
// latency so a normal conversion is covered, short enough that a dropped
// webhook can't exempt (or block) a workspace for long. Shared by the
// enforcement read model and the conversion command so the two cannot drift.
export const CONVERSION_GUARD_TTL_MS = 5 * 60 * 1000;
