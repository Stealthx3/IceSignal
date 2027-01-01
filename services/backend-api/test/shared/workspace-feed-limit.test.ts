import { describe, it } from "node:test";
import assert from "node:assert";
import {
  PREMIUM_FEED_ALLOWANCES,
  resolveWorkspacePremiumAllowance,
} from "../../src/shared/utils/billing";

describe("resolveWorkspacePremiumAllowance", () => {
  it("maps the complete premium-feed ladder", () => {
    const cases = [
      [70, 5],
      [140, 10],
      [300, 20],
      [500, 35],
      [1000, 70],
      [2000, 140],
    ] as const;

    for (const [totalFeeds, expected] of cases) {
      assert.strictEqual(resolveWorkspacePremiumAllowance(totalFeeds), expected);
    }
  });

  it("uses the largest configured rung for capacities above the ladder", () => {
    assert.strictEqual(
      resolveWorkspacePremiumAllowance(2500),
      PREMIUM_FEED_ALLOWANCES.workspace[
        PREMIUM_FEED_ALLOWANCES.workspace.length - 1
      ]!.premiumSlots,
    );
  });
});
