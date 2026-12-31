import { after, before, describe, it } from "node:test";
import assert from "node:assert";
import {
  FeedConnectionDisabledCode,
  UserFeedDisabledCode,
  UserFeedManagerStatus,
} from "../../src/repositories/shared/enums";
import { FeedLimitReachedException } from "../../src/shared/exceptions/user-feeds.exceptions";
import { createMockDiscordChannelConnection } from "../helpers/mock-factories";
import {
  createUserFeedsHarness,
  type TestContext,
} from "../helpers/user-feeds.harness";

const harness = createUserFeedsHarness();

// A feed limit refuses the next feed. It never turns a feed off, and never
// turns one back on: both are left to a person.
describe("Feed limit behaviour", () => {
  before(() => harness.setup());
  after(() => harness.teardown());

  async function codeOf(ctx: TestContext, id: string) {
    return (await ctx.findById(id))?.disabledCode;
  }

  // The state a lowered limit leaves behind: more feeds on than the limit.
  async function overLimitContext() {
    return harness.createContext({
      maxUserFeeds: 1,
      defaultMaxUserFeeds: 1,
      workspaceMaxFeeds: 1,
    });
  }

  const scopes = [
    {
      name: "personal feeds",
      async feedFactory(ctx: TestContext) {
        return (title: string) => ctx.createFeed({ title });
      },
    },
    {
      name: "workspace feeds",
      async feedFactory(ctx: TestContext) {
        const workspace = await ctx.createWorkspace();
        return (title: string) =>
          ctx.createWorkspaceFeed(workspace.id, { title });
      },
    },
  ];

  for (const { name, feedFactory } of scopes) {
    describe(name, () => {
      it("leaves every feed on when one is deleted while over the limit", async () => {
        const ctx = await overLimitContext();
        const create = await feedFactory(ctx);
        const [a, b, c, d] = [
          await create("A"),
          await create("B"),
          await create("C"),
          await create("D"),
        ];

        await ctx.service.deleteFeedById(d.id);
        await ctx.service.bulkDelete([c.id]);

        assert.strictEqual(await codeOf(ctx, a.id), undefined);
        assert.strictEqual(await codeOf(ctx, b.id), undefined);
      });

      it("leaves every other feed on when one is turned off while over the limit", async () => {
        const ctx = await overLimitContext();
        const create = await feedFactory(ctx);
        const [a, b, c, d] = [
          await create("A"),
          await create("B"),
          await create("C"),
          await create("D"),
        ];

        await ctx.service.updateFeedById(
          { id: d.id },
          { disabledCode: UserFeedDisabledCode.Manual },
        );
        await ctx.service.bulkDisable([c.id]);

        assert.strictEqual(await codeOf(ctx, a.id), undefined);
        assert.strictEqual(await codeOf(ctx, b.id), undefined);
      });

      it("does not turn a limit-disabled feed on when room appears", async () => {
        const ctx = await overLimitContext();
        const create = await feedFactory(ctx);
        const limited = await create("Limited");
        await ctx.setDisabledCode(
          limited.id,
          UserFeedDisabledCode.ExceededFeedLimit,
        );
        const [a, b, c, d] = [
          await create("A"),
          await create("B"),
          await create("C"),
          await create("D"),
        ];

        await ctx.service.deleteFeedById(a.id);
        await ctx.service.bulkDelete([b.id]);
        await ctx.service.bulkDisable([c.id]);
        await ctx.service.updateFeedById(
          { id: d.id },
          { disabledCode: UserFeedDisabledCode.Manual },
        );

        assert.strictEqual(
          await codeOf(ctx, limited.id),
          UserFeedDisabledCode.ExceededFeedLimit,
        );
      });

      it("refuses a whole bulk enable that does not fit and names the feeds", async () => {
        const ctx = await harness.createContext({
          maxUserFeeds: 2,
          defaultMaxUserFeeds: 2,
          workspaceMaxFeeds: 2,
        });
        const create = await feedFactory(ctx);
        const on = await create("Already on");
        const first = await create("First off");
        const second = await create("Second off");
        await ctx.setDisabledCode(first.id, UserFeedDisabledCode.Manual);
        await ctx.setDisabledCode(
          second.id,
          UserFeedDisabledCode.ExceededFeedLimit,
        );

        await assert.rejects(
          ctx.service.bulkEnable(
            [on.id, first.id, second.id],
            ctx.discordUserId,
          ),
          (err: Error) => {
            assert.ok(err instanceof FeedLimitReachedException);
            assert.match(err.message, /limit is 2 feeds/);
            assert.match(err.message, /1 is in use/);
            assert.match(err.message, /First off/);
            assert.match(err.message, /Second off/);
            assert.doesNotMatch(err.message, /Already on/);
            return true;
          },
        );

        assert.strictEqual(await codeOf(ctx, on.id), undefined);
        assert.strictEqual(
          await codeOf(ctx, first.id),
          UserFeedDisabledCode.Manual,
        );
        assert.strictEqual(
          await codeOf(ctx, second.id),
          UserFeedDisabledCode.ExceededFeedLimit,
        );
      });

      it("turns on manual and limit-disabled feeds in one action when they fit", async () => {
        const ctx = await harness.createContext({
          maxUserFeeds: 2,
          defaultMaxUserFeeds: 2,
          workspaceMaxFeeds: 2,
        });
        const create = await feedFactory(ctx);
        const manual = await create("Manual");
        const limited = await create("Limited");
        await ctx.setDisabledCode(manual.id, UserFeedDisabledCode.Manual);
        await ctx.setDisabledCode(
          limited.id,
          UserFeedDisabledCode.ExceededFeedLimit,
        );

        const results = await ctx.service.bulkEnable(
          [manual.id, limited.id],
          ctx.discordUserId,
        );

        assert.deepStrictEqual(results, [
          { id: manual.id, enabled: true },
          { id: limited.id, enabled: true },
        ]);
        assert.strictEqual(await codeOf(ctx, manual.id), undefined);
        assert.strictEqual(await codeOf(ctx, limited.id), undefined);
      });

      it("gives the last slot to one of several simultaneous enables", async () => {
        const ctx = await harness.createContext({
          maxUserFeeds: 1,
          defaultMaxUserFeeds: 1,
          workspaceMaxFeeds: 1,
        });
        const create = await feedFactory(ctx);
        const feeds = [
          await create("A"),
          await create("B"),
          await create("C"),
          await create("D"),
        ];
        for (const feed of feeds) {
          await ctx.setDisabledCode(feed.id, UserFeedDisabledCode.Manual);
        }

        const results = await Promise.allSettled([
          ctx.service.updateFeedById(
            { id: feeds[0]!.id },
            { disabledCode: null },
          ),
          ctx.service.updateFeedById(
            { id: feeds[1]!.id },
            { disabledCode: null },
          ),
          ctx.service.bulkEnable([feeds[2]!.id], ctx.discordUserId),
          ctx.service.bulkEnable([feeds[3]!.id], ctx.discordUserId),
        ]);

        const codes = await Promise.all(feeds.map((f) => codeOf(ctx, f.id)));
        assert.strictEqual(codes.filter((code) => !code).length, 1);
        assert.strictEqual(
          results.filter((r) => r.status === "fulfilled").length,
          1,
        );
        for (const result of results) {
          if (result.status === "rejected") {
            assert.ok(result.reason instanceof FeedLimitReachedException);
          }
        }
      });

      it("keeps a paused webhook connection paused", async () => {
        const ctx = await harness.createContext({
          isSupporter: true,
          workspaceAllowWebhooks: true,
        });
        const create = await feedFactory(ctx);
        const feed = await create("With webhook");
        const other = await create("Other");
        await ctx.setFields(feed.id, {
          "connections.discordChannels": [
            {
              ...createMockDiscordChannelConnection({
                details: { webhook: { id: "1", guildId: "1", token: "1" } },
              }),
              disabledCode: FeedConnectionDisabledCode.NotPaidSubscriber,
            },
          ],
        });

        await ctx.service.deleteFeedById(other.id);

        assert.strictEqual(
          (await ctx.findById(feed.id))?.connections.discordChannels[0]
            ?.disabledCode,
          FeedConnectionDisabledCode.NotPaidSubscriber,
        );
      });
    });
  }

  it("lets a bulk enable or a single enable through, never both, when only one fits", async () => {
    const ctx = await harness.createContext({
      maxUserFeeds: 3,
      defaultMaxUserFeeds: 3,
    });
    await ctx.createFeed({ title: "Already on" });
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
    assert.strictEqual(!(await codeOf(ctx, first!.id)), bulkIsOn);
    assert.strictEqual(!(await codeOf(ctx, second!.id)), bulkIsOn);
    assert.strictEqual(!(await codeOf(ctx, single!.id)), !bulkIsOn);
  });

  it("does not count a feed someone else owns when adding", async () => {
    const ctx = await harness.createContext({
      maxUserFeeds: 1,
      defaultMaxUserFeeds: 1,
      feedHandler: { url: "https://example.com/own.xml" },
    });
    await ctx.createSharedFeed(ctx.generateId());

    await ctx.service.addFeed(
      { discordUserId: ctx.discordUserId, userAccessToken: "token" },
      { url: "https://example.com/own.xml" },
    );

    assert.strictEqual(
      await ctx.userFeedRepository.countByOwnership(ctx.discordUserId),
      1,
    );
  });

  describe("transfers", () => {
    const transfer = (ctx: TestContext, feedId: string, maxFeeds: number) =>
      ctx.userFeedRepository.transferFeedOwnership(feedId, ctx.discordUserId, {
        scope: "personal",
        discordUserId: ctx.discordUserId,
        maxFeeds,
      });

    it("refuses a transfer to a person at their limit", async () => {
      const ctx = await harness.createContext();
      const ownerId = ctx.generateId();
      await ctx.createFeed();
      const offered = await ctx.createFeedForUser(ownerId);

      await assert.rejects(transfer(ctx, offered.id, 1));

      assert.strictEqual(
        (await ctx.findById(offered.id))?.user.discordUserId,
        ownerId,
      );
    });

    it("gives the last slot to one of two simultaneous transfers", async () => {
      const ctx = await harness.createContext();
      const offered = [
        await ctx.createFeedForUser(ctx.generateId()),
        await ctx.createFeedForUser(ctx.generateId()),
      ];

      const results = await Promise.allSettled(
        offered.map((feed) => transfer(ctx, feed.id, 1)),
      );

      assert.deepStrictEqual(results.map((r) => r.status).sort(), [
        "fulfilled",
        "rejected",
      ]);
    });

    it("lets a person take over a feed they already co-manage", async () => {
      const ctx = await harness.createContext();
      const shared = await ctx.createSharedFeed(ctx.generateId());

      await transfer(ctx, shared.id, 1);

      assert.strictEqual(
        (await ctx.findById(shared.id))?.user.discordUserId,
        ctx.discordUserId,
      );
    });
  });

  describe("a feed that changes hands while it is being turned on", () => {
    const changes = [
      {
        name: "moved to a workspace",
        fields: async (ctx: TestContext) => ({
          workspaceId: (await ctx.createWorkspace()).id,
        }),
      },
      {
        name: "transferred to someone else",
        fields: async (ctx: TestContext) => ({
          "user.discordUserId": ctx.generateId(),
        }),
      },
    ];

    for (const { name, fields } of changes) {
      it(`stays off when ${name}`, async (t) => {
        const ctx = await harness.createContext();
        const feed = await ctx.createDisabled(UserFeedDisabledCode.Manual);
        const stale = await ctx.findById(feed.id);
        await ctx.setFields(feed.id, await fields(ctx));
        // The service still sees the feed as it was before the change.
        const findById = t.mock.method(
          ctx.userFeedRepository,
          "findById",
          async () => stale,
        );

        await assert.rejects(
          ctx.service.updateFeedById({ id: feed.id }, { disabledCode: null }),
          (err: Error) => {
            assert.strictEqual(
              err.constructor.name,
              "FeedChangedHandsException",
            );
            return true;
          },
        );

        findById.mock.restore();
        assert.strictEqual(
          await codeOf(ctx, feed.id),
          UserFeedDisabledCode.Manual,
        );
      });
    }
  });

  describe("a failed feed", () => {
    it("can be retried while the person is over their limit", async () => {
      const ctx = await harness.createContext({
        maxUserFeeds: 1,
        defaultMaxUserFeeds: 1,
        feedFetcherApiService: { requestStatus: "SUCCESS" },
      });
      await ctx.createMany(2);
      const failed = await ctx.createDisabled(
        UserFeedDisabledCode.FailedRequests,
      );

      const result = await ctx.service.manuallyRequest(failed);

      assert.strictEqual(result.hasEnabledFeed, true);
      assert.strictEqual(await codeOf(ctx, failed.id), undefined);
    });

    it("stays off when a person turns it off during the retry", async () => {
      const ctx = await harness.createContext({
        feedFetcherApiService: { requestStatus: "SUCCESS" },
      });
      const failed = await ctx.createDisabled(
        UserFeedDisabledCode.FailedRequests,
      );
      await ctx.setDisabledCode(failed.id, UserFeedDisabledCode.Manual);

      const result = await ctx.service.manuallyRequest(failed);

      assert.strictEqual(result.hasEnabledFeed, false);
      assert.strictEqual(
        await codeOf(ctx, failed.id),
        UserFeedDisabledCode.Manual,
      );
    });
  });

  it("keeps the owner's figures from a co-manager", async () => {
    const ctx = await harness.createContext({
      maxUserFeeds: 2,
      defaultMaxUserFeeds: 2,
    });
    await ctx.createMany(2);
    const feed = await ctx.createDisabled(UserFeedDisabledCode.Manual);
    const managerId = ctx.generateId();
    await ctx.setFields(feed.id, {
      shareManageOptions: {
        invites: [
          { discordUserId: managerId, status: UserFeedManagerStatus.Accepted },
        ],
      },
    });
    const withoutFigures = (err: Error) => {
      assert.ok(err instanceof FeedLimitReachedException);
      assert.match(err.message, /owner/);
      assert.doesNotMatch(err.message, /\d/);
      return true;
    };

    await assert.rejects(
      ctx.service.updateFeedById(
        { id: feed.id, user: { discordUserId: managerId } as never },
        { disabledCode: null },
      ),
      withoutFigures,
    );
    await assert.rejects(
      ctx.service.bulkEnable([feed.id], managerId),
      withoutFigures,
    );
  });

  it("gives the last slot to one of several simultaneous personal adds", async () => {
    const ctx = await harness.createContext({
      maxUserFeeds: 2,
      defaultMaxUserFeeds: 2,
    });
    await ctx.createFeed();

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        ctx.userFeedRepository.createWithLimitEnforcement(
          {
            title: `Contender ${i}`,
            url: `https://example.com/contender-${i}.xml`,
            user: { id: ctx.userId, discordUserId: ctx.discordUserId },
          },
          {
            scope: "personal",
            discordUserId: ctx.discordUserId,
            maxFeeds: 2,
          },
        ),
      ),
    );

    assert.strictEqual(
      results.filter((r) => r.status === "fulfilled").length,
      1,
    );
    assert.strictEqual(
      await ctx.userFeedRepository.countByOwnership(ctx.discordUserId),
      2,
    );
  });

  it("tells the person the limit and their count when an add is refused", async () => {
    const ctx = await harness.createContext({
      maxUserFeeds: 2,
      defaultMaxUserFeeds: 2,
      feedHandler: { url: "https://example.com/new.xml" },
    });
    await ctx.createMany(2);

    await assert.rejects(
      ctx.service.addFeed(
        { discordUserId: ctx.discordUserId, userAccessToken: "token" },
        { url: "https://example.com/new.xml" },
      ),
      (err: Error) => {
        assert.ok(err instanceof FeedLimitReachedException);
        assert.match(err.message, /limit is 2 feeds/);
        assert.match(err.message, /already 2/);
        return true;
      },
    );
  });
});
