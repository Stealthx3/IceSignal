import type { Config } from "../../config";
import logger from "../../infra/logger";
import type { IPaddleCustomer } from "../../repositories/interfaces/supporter.types";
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

// Billing and supporter plans are off for everyone, whatever the settings say:
// nobody can subscribe, cancel or be told about a payment any more. Everyone
// gets what an instance without these settings always gave.
export function isBillingEnabled(_config: Config): boolean {
  return false;
}

// Paddle keeps charging people after an update, so an instance that still has
// its settings is told once at startup.
export function warnAboutPaddleSettings(config: Config): void {
  if (
    config.BACKEND_API_PADDLE_KEY ||
    config.BACKEND_API_PADDLE_URL ||
    config.BACKEND_API_PADDLE_WEBHOOK_SECRET
  ) {
    logger.warn(
      "The BACKEND_API_PADDLE_* settings do nothing any more. Paddle keeps charging for active subscriptions until they are cancelled there: see \"Before you update\" in CHANGELOG.md.",
    );
  }
}

// Paddle keeps charging after a workspace or an account is deleted. These IDs
// are what an operator needs to find the subscription there. Never log a name
// or an address with them.
export function logPaddleIdsBeforeDeletion(
  deleted: "workspace" | "account",
  paddleCustomer: IPaddleCustomer | null | undefined,
): void {
  if (!paddleCustomer) {
    return;
  }

  logger.warn(
    `Deleting a record with Paddle IDs (${deleted}). Check in Paddle that the subscription is cancelled.`,
    {
      paddleCustomerId: paddleCustomer.customerId,
      paddleSubscriptionId: paddleCustomer.subscription?.id,
    },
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
