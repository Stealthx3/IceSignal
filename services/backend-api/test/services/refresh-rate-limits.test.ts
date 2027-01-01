import { describe, it } from "node:test";
import assert from "node:assert";
import {
  MAX_REFRESH_RATE_SECONDS,
  resolveRefreshRateLimits,
} from "../../src/services/user-feeds/refresh-rate-limits";

describe("resolveRefreshRateLimits", () => {
  it("uses the plan minimum when no platform floor applies", () => {
    const limits = resolveRefreshRateLimits({ planMinimumSeconds: 600 });

    assert.deepStrictEqual(limits, {
      minimumSeconds: 600,
      maximumSeconds: MAX_REFRESH_RATE_SECONDS,
      limitedBy: "plan",
    });
  });

  it("keeps the plan minimum when the platform floor is faster", () => {
    const limits = resolveRefreshRateLimits({
      planMinimumSeconds: 600,
      premiumFloorSeconds: 300,
    });

    assert.strictEqual(limits.minimumSeconds, 600);
    assert.strictEqual(limits.limitedBy, "plan");
  });

  it("raises the minimum to the platform floor and reports the platform bound", () => {
    const limits = resolveRefreshRateLimits({
      planMinimumSeconds: 600,
      premiumFloorSeconds: 7200,
    });

    assert.strictEqual(limits.minimumSeconds, 7200);
    assert.strictEqual(limits.limitedBy, "platform");
  });

  it("marks the platform as the bound when it equals the plan minimum", () => {
    const limits = resolveRefreshRateLimits({
      planMinimumSeconds: 600,
      premiumFloorSeconds: 600,
    });

    assert.strictEqual(limits.minimumSeconds, 600);
    assert.strictEqual(limits.limitedBy, "platform");
  });
});
