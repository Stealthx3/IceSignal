import { after, before, describe, it } from "node:test";
import assert from "node:assert";
import { UserFeedDisabledCode } from "../../src/repositories/shared/enums";
import type { FeedLimitScope } from "../../src/repositories/interfaces/user-feed.types";
import { STANDALONE_MONGODB_URI } from "../helpers/test-constants";
import {
  createUserFeedsHarness,
  type TestContext,
} from "../helpers/user-feeds.harness";

const harness = createUserFeedsHarness(STANDALONE_MONGODB_URI);

// MongoDB only has transactions on a replica set. The separate-services compose
// files start it without one.
describe(
  "Feed limits on a MongoDB without a replica set",
  { skip: !STANDALONE_MONGODB_URI },
  () => {
    before(() => harness.setup());
    after(() => harness.teardown());

    const limitOf = (ctx: TestContext, maxFeeds: number): FeedLimitScope => ({
      scope: "personal",
      discordUserId: ctx.discordUserId,
      maxFeeds,
    });

    const add = (ctx: TestContext, maxFeeds: number) =>
      ctx.userFeedRepository.createWithLimitEnforcement(
        {
          title: "Added",
          url: `https://example.com/${ctx.generateId()}.xml`,
          user: { id: ctx.userId, discordUserId: ctx.discordUserId },
        },
        limitOf(ctx, maxFeeds),
      );

    const isOn = async (ctx: TestContext, id: string) =>
      !(await ctx.findById(id))?.disabledCode;

    it("adds a personal feed", async () => {
      const ctx = await harness.createContext();

      const feed = await add(ctx, 1);

      assert.ok(await ctx.findById(feed.id));
    });

    it("clones a personal feed", async () => {
      const ctx = await harness.createContext();
      const sourceFeed = await ctx.createFeed();

      const clone = await ctx.userFeedRepository.cloneWithLimitEnforcement(
        {
          sourceFeed,
          overrides: { url: "https://example.com/clone.xml" },
        } as never,
        limitOf(ctx, 2),
      );

      assert.ok(await ctx.findById(clone.id));
    });

    it("turns on one feed or several", async () => {
      const ctx = await harness.createContext();
      const single = await ctx.createDisabled(UserFeedDisabledCode.Manual);
      const bulk = await ctx.createDisabled(UserFeedDisabledCode.Manual);

      await ctx.service.updateFeedById(
        { id: single.id },
        { disabledCode: null },
      );
      await ctx.service.bulkEnable([bulk.id], ctx.discordUserId);

      assert.ok(await isOn(ctx, single.id));
      assert.ok(await isOn(ctx, bulk.id));
    });

    it("transfers a feed", async () => {
      const ctx = await harness.createContext();
      const offered = await ctx.createFeedForUser(ctx.generateId());

      await ctx.userFeedRepository.transferFeedOwnership(
        offered.id,
        ctx.discordUserId,
        limitOf(ctx, 1),
      );

      assert.strictEqual(
        (await ctx.findById(offered.id))?.user.discordUserId,
        ctx.discordUserId,
      );
    });

    it("gives the last slot to one of several simultaneous adds", async () => {
      const ctx = await harness.createContext();
      await ctx.createFeed();

      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => add(ctx, 2)),
      );

      assert.strictEqual(
        results.filter((r) => r.status === "fulfilled").length,
        1,
      );
    });

    it("lets a bulk enable or a single enable through, never both, when only one fits", async () => {
      const ctx = await harness.createContext({
        maxUserFeeds: 2,
        defaultMaxUserFeeds: 2,
      });
      const [single, first, second] = await ctx.createMany(3);
      for (const feed of [single!, first!, second!]) {
        await ctx.setDisabledCode(feed.id, UserFeedDisabledCode.Manual);
      }

      const [bulkResult, singleResult] = await Promise.allSettled([
        ctx.service.bulkEnable([first!.id, second!.id], ctx.discordUserId),
        ctx.service.updateFeedById({ id: single!.id }, { disabledCode: null }),
      ]);

      assert.notStrictEqual(bulkResult.status, singleResult.status);
      const bulkIsOn = bulkResult.status === "fulfilled";
      assert.strictEqual(await isOn(ctx, first!.id), bulkIsOn);
      assert.strictEqual(await isOn(ctx, second!.id), bulkIsOn);
      assert.strictEqual(await isOn(ctx, single!.id), !bulkIsOn);
    });

    it("carries on after a refused request", async () => {
      const ctx = await harness.createContext();

      await assert.rejects(add(ctx, 0));

      await add(ctx, 1);
    });
  },
);
