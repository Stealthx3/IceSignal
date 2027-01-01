import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import dayjs from "dayjs";
import {
  PatronStatus,
} from "../../src/repositories/shared/enums";
import {
  createSupportersHarness,
  TEST_DEFAULTS,
} from "../helpers/supporters.harness";

describe("SupportersService", { concurrency: true }, () => {
  const harness = createSupportersHarness();

  before(() => harness.setup());
  after(() => harness.teardown());

  describe("getBenefitsOfDiscordUser", () => {
    it("gives everyone every feature and the default limits, whatever is stored", async () => {
      const ctx = harness.createContext();
      await ctx.createValidSupporter({ maxGuilds: 10, maxFeeds: 11 });

      const benefits = await ctx.service.getBenefitsOfDiscordUser(
        ctx.discordUserId,
      );

      assert.strictEqual(benefits.isSupporter, true);
      assert.strictEqual(benefits.allowCustomPlaceholders, true);
      assert.strictEqual(benefits.allowExternalProperties, true);
      assert.strictEqual(benefits.maxFeeds, TEST_DEFAULTS.maxFeeds);
      assert.strictEqual(benefits.maxUserFeeds, TEST_DEFAULTS.maxUserFeeds);
      assert.strictEqual(
        benefits.refreshRateSeconds,
        TEST_DEFAULTS.refreshRateSeconds,
      );
      assert.strictEqual(
        benefits.maxDailyArticles,
        TEST_DEFAULTS.maxDailyArticlesDefault,
      );
    });
  });

  describe("getWorkspaceBenefits (self-host, Paddle not configured)", () => {
    it("grants unlimited feeds, webhooks, and no dormancy when no cap is set", async () => {
      const ctx = harness.createContext();

      const benefits = await ctx.service.getWorkspaceBenefits(ctx.generateId());

      assert.strictEqual(benefits.maxFeeds, Number.MAX_SAFE_INTEGER);
      assert.strictEqual(benefits.allowWebhooks, true);
      assert.strictEqual(benefits.dormant, false);
    });

    it("honors an explicit feed cap when the operator sets one", async () => {
      const ctx = harness.createContext({
        config: { BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS: 5 },
      });

      const benefits = await ctx.service.getWorkspaceBenefits(ctx.generateId());

      assert.strictEqual(benefits.maxFeeds, 5);
      assert.strictEqual(benefits.dormant, false);
    });
  });

  describe("resolveFeedBenefits", () => {
    it("uses workspace benefits instead of the creator's personal benefits", async () => {
      const ctx = harness.createContext();
      await ctx.createValidSupporter();

      const benefits = await ctx.service.resolveFeedBenefits({
        scope: "workspace",
        workspaceId: ctx.generateId(),
      });

      assert.strictEqual(
        benefits.refreshRateSeconds,
        TEST_DEFAULTS.refreshRateSeconds,
      );
      assert.strictEqual(
        benefits.maxDailyArticles,
        TEST_DEFAULTS.maxDailyArticlesDefault,
      );
    });

    it("does not inherit capabilities from a dormant workspace creator", async () => {
      const ctx = harness.createContext();
      ctx.service.getBenefitsOfDiscordUser = async () => ({
        isSupporter: true,
        maxFeeds: 5,
        guilds: [],
        maxGuilds: 1,
        refreshRateSeconds: 120,
        maxDailyArticles: 500,
        maxUserFeeds: 1000,
        maxUserFeedsComposition: { base: 1000, legacy: 0 },
        allowCustomPlaceholders: true,
        articleRateLimits: [{ max: 500, timeWindowSeconds: 86400 }],
        allowExternalProperties: true,
      });
      ctx.service.getWorkspaceBenefits = async () => ({
        maxFeeds: 0,
        maxDailyArticles: 50,
        refreshRateSeconds: 600,
        premiumFeedAllowance: 0,
        isSupporter: false,
        allowWebhooks: false,
        dormant: true,
      });

      const benefits = await ctx.service.resolveFeedBenefits({
        scope: "workspace",
        workspaceId: ctx.generateId(),
      });

      assert.strictEqual(benefits.allowCustomPlaceholders, false);
      assert.strictEqual(benefits.allowExternalProperties, false);
      assert.strictEqual(benefits.dormant, true);
    });
  });

  describe("getBenefitsOfServers", () => {
    it("always returns results for every input server id", async () => {
      const ctx = harness.createContext();
      const serverIds = [
        ctx.generateServerId(),
        ctx.generateServerId(),
        ctx.generateServerId(),
      ];

      const result = await ctx.service.getBenefitsOfServers(serverIds);

      assert.strictEqual(result.length, 3);
      assert.strictEqual(result[0]!.hasSupporter, false);
      assert.strictEqual(result[0]!.maxFeeds, TEST_DEFAULTS.maxFeeds);
      assert.strictEqual(result[0]!.serverId, serverIds[0]);
      assert.strictEqual(result[0]!.webhooks, false);
    });

    it("ignores a stored supporter record", async () => {
      const ctx = harness.createContext();
      const serverId = ctx.generateServerId();
      await ctx.createSupporterWithGuild(serverId, {
        expireAt: dayjs().add(1, "month").toDate(),
        maxFeeds: 10,
      });

      const result = await ctx.service.getBenefitsOfServers([serverId]);

      assert.strictEqual(result[0]!.hasSupporter, false);
      assert.strictEqual(result[0]!.maxFeeds, TEST_DEFAULTS.maxFeeds);
    });
  });

  describe("getBenefitsFromSupporter", () => {
    it("returns the correct benefits if it is not a valid supporter", () => {
      const ctx = harness.createContext();
      const supporter = ctx.createSupporterObject({
        expireAt: dayjs().subtract(1, "month").toDate(),
        maxFeeds: 10,
        maxGuilds: 5,
      });

      const result = ctx.service.getBenefitsFromSupporter(supporter);

      assert.strictEqual(result.isSupporter, false);
      assert.strictEqual(result.maxFeeds, TEST_DEFAULTS.maxFeeds);
      assert.strictEqual(result.maxUserFeeds, TEST_DEFAULTS.maxUserFeeds);
      assert.strictEqual(result.maxGuilds, 0);
      assert.strictEqual(result.webhooks, false);
      assert.strictEqual(
        result.refreshRateSeconds,
        TEST_DEFAULTS.refreshRateSeconds,
      );
      assert.strictEqual(result.allowCustomPlaceholders, false);
      assert.strictEqual(
        result.dailyArticleLimit,
        TEST_DEFAULTS.maxDailyArticlesDefault,
      );
    });

    describe("if valid supporter", () => {
      it("returns isSupporter true", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createValidSupporterObject({
          maxFeeds: 10,
          maxGuilds: 5,
        });

        const result = ctx.service.getBenefitsFromSupporter(supporter);

        assert.strictEqual(result.isSupporter, true);
      });

      it("returns webhooks true", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createValidSupporterObject({
          maxFeeds: 10,
          maxGuilds: 5,
        });

        const result = ctx.service.getBenefitsFromSupporter(supporter);

        assert.strictEqual(result.webhooks, true);
      });

      it("returns supporter max feeds when larger than default", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createValidSupporterObject({ maxFeeds: 20 });

        const result = ctx.service.getBenefitsFromSupporter(supporter);

        assert.strictEqual(result.maxFeeds, 20);
      });

      it("returns supporter max guilds when larger than default", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createValidSupporterObject({ maxGuilds: 10 });

        const result = ctx.service.getBenefitsFromSupporter(supporter);

        assert.strictEqual(result.maxGuilds, 10);
      });

      it("returns default max guilds of 1 if supporter max guilds does not exist", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createValidSupporterObject({
          maxGuilds: undefined,
        });

        const result = ctx.service.getBenefitsFromSupporter(supporter);

        assert.strictEqual(result.maxGuilds, 1);
      });

      it("returns 120 refresh rate if supporter has no patrons and is not slow rate", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createValidSupporterObject({
          patrons: [],
          slowRate: false,
        });

        const result = ctx.service.getBenefitsFromSupporter(supporter);

        assert.strictEqual(result.refreshRateSeconds, 120);
      });

      it("returns default refresh rate if supporter is on slow rate", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createSupporterWithPatronObject({
          slowRate: true,
        });

        const result = ctx.service.getBenefitsFromSupporter(supporter);

        assert.strictEqual(
          result.refreshRateSeconds,
          TEST_DEFAULTS.refreshRateSeconds,
        );
      });
    });
  });

  describe("isValidSupporter", () => {
    describe("when there are no patrons", () => {
      it("returns false if there is no expiration date and no patrons", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createSupporterObject({
          patrons: [],
          expireAt: undefined,
        });

        const result = ctx.service.isValidSupporter(supporter);

        assert.strictEqual(result, false);
      });

      it("returns true if supporter is not expired yet", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createSupporterObject({
          patrons: [],
          expireAt: dayjs().add(1, "month").toDate(),
        });

        const result = ctx.service.isValidSupporter(supporter);

        assert.strictEqual(result, true);
      });

      it("returns false if supporter is expired", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createSupporterObject({
          patrons: [],
          expireAt: dayjs().subtract(1, "month").toDate(),
        });

        const result = ctx.service.isValidSupporter(supporter);

        assert.strictEqual(result, false);
      });
    });

    describe("when there are patrons", () => {
      it("returns true if there is one active patron with nonzero pledge", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createSupporterObject({
          patrons: [
            {
              id: ctx.generateId(),
              status: PatronStatus.ACTIVE,
              pledge: 1,
              pledgeLifetime: 100,
            },
          ],
        });

        const result = ctx.service.isValidSupporter(supporter);

        assert.strictEqual(result, true);
      });

      it("returns true when declined but last charge is within the past 4 days", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createSupporterObject({
          patrons: [
            {
              id: ctx.generateId(),
              status: PatronStatus.DECLINED,
              pledge: 100,
              pledgeLifetime: 100,
              lastCharge: dayjs().subtract(2, "day").toDate(),
            },
          ],
        });

        const result = ctx.service.isValidSupporter(supporter);

        assert.strictEqual(result, true);
      });

      it("returns false when they are a former patron", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createSupporterObject({
          patrons: [
            {
              id: ctx.generateId(),
              status: PatronStatus.FORMER,
              pledge: 0,
              pledgeLifetime: 100,
            },
          ],
        });

        const result = ctx.service.isValidSupporter(supporter);

        assert.strictEqual(result, false);
      });

      it("returns false when declined and last charge is >4 days ago", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createSupporterObject({
          patrons: [
            {
              id: ctx.generateId(),
              status: PatronStatus.DECLINED,
              pledge: 0,
              pledgeLifetime: 100,
              lastCharge: dayjs().subtract(5, "day").toDate(),
            },
          ],
        });

        const result = ctx.service.isValidSupporter(supporter);

        assert.strictEqual(result, false);
      });

      it("returns true when there is at least 1 active patron in an array", () => {
        const ctx = harness.createContext();
        const supporter = ctx.createSupporterObject({
          patrons: [
            {
              id: ctx.generateId(),
              status: PatronStatus.FORMER,
              pledge: 0,
              pledgeLifetime: 100,
            },
            {
              id: ctx.generateId(),
              status: PatronStatus.ACTIVE,
              pledge: 1,
              pledgeLifetime: 100,
            },
          ],
        });

        const result = ctx.service.isValidSupporter(supporter);

        assert.strictEqual(result, true);
      });
    });
  });

  describe("setGuilds", () => {
    it("sets the guilds of the supporter", async () => {
      const ctx = harness.createContext();
      const guildIds = [ctx.generateServerId(), ctx.generateServerId()];
      await ctx.createSupporter({
        guilds: ["old-guild-1", "old-guild-2"],
        maxGuilds: 10,
        maxFeeds: 10,
      });

      await ctx.service.setGuilds(ctx.discordUserId, guildIds);

      const found = await ctx.supporterRepository.findById(ctx.discordUserId);
      assert.deepStrictEqual(found?.guilds, guildIds);
    });

    it("returns the supporter with new guilds", async () => {
      const ctx = harness.createContext();
      const guildIds = [ctx.generateServerId(), ctx.generateServerId()];
      await ctx.createSupporter({
        guilds: ["old-guild-1", "old-guild-2"],
        maxGuilds: 10,
        maxFeeds: 10,
      });

      const result = await ctx.service.setGuilds(ctx.discordUserId, guildIds);

      assert.deepStrictEqual(result?.guilds, guildIds);
    });
  });

  describe("syncDiscordSupporterRoles", () => {
    const rolesConfig = {
      BACKEND_API_SUPPORTER_GUILD_ID: "supporter-guild-id",
      BACKEND_API_SUPPORTER_ROLE_ID: "supporter-role-id",
      BACKEND_API_SUPPORTER_SUBROLE_IDS: "tier1-role,tier2-role,tier3-role",
    };

    it("returns early if supporterGuildId is missing", async () => {
      const ctx = harness.createContext({
        config: { BACKEND_API_SUPPORTER_GUILD_ID: undefined },
      });

      await ctx.service.syncDiscordSupporterRoles(ctx.discordUserId);

      assert.strictEqual(
        ctx.discordApiService.getGuildMember.mock.callCount(),
        0,
      );
    });

    it("returns early if supporterRoleId is missing", async () => {
      const ctx = harness.createContext({
        config: {
          BACKEND_API_SUPPORTER_GUILD_ID: "guild-id",
          BACKEND_API_SUPPORTER_ROLE_ID: undefined,
        },
      });

      await ctx.service.syncDiscordSupporterRoles(ctx.discordUserId);

      assert.strictEqual(
        ctx.discordApiService.getGuildMember.mock.callCount(),
        0,
      );
    });

    it("returns early if supporterSubroleIds is empty", async () => {
      const ctx = harness.createContext({
        config: {
          BACKEND_API_SUPPORTER_GUILD_ID: "guild-id",
          BACKEND_API_SUPPORTER_ROLE_ID: "role-id",
          BACKEND_API_SUPPORTER_SUBROLE_IDS: "",
        },
      });

      await ctx.service.syncDiscordSupporterRoles(ctx.discordUserId);

      assert.strictEqual(
        ctx.discordApiService.getGuildMember.mock.callCount(),
        0,
      );
    });

    it("leaves everyone's roles alone", async () => {
      const ctx = harness.createContext({
        config: rolesConfig,
        discordApiService: {
          guildMember: { roles: ["supporter-role-id", "tier1-role"] },
        },
      });

      await ctx.service.syncDiscordSupporterRoles(ctx.discordUserId);

      assert.strictEqual(
        ctx.discordApiService.getGuildMember.mock.callCount(),
        0,
      );
    });
  });

  describe("getBenefitsOfAllDiscordUsers", () => {
    it("returns an empty array, whatever is stored", async () => {
      const ctx = harness.createContext();
      await ctx.createValidSupporter();

      const result = await ctx.service.getBenefitsOfAllDiscordUsers();

      assert.deepStrictEqual(result, []);
    });
  });

  describe("getBenefitsOfAllServers", () => {
    it("returns empty array when no guild subscriptions", async () => {
      const ctx = harness.createContext({
        guildSubscriptionsService: { subscriptions: [] },
      });

      const result = await ctx.service.getBenefitsOfAllServers();

      assert.deepStrictEqual(result, []);
    });

    it("returns benefits for servers with guild subscriptions", async () => {
      const ctx = harness.createContext();
      const guildId = ctx.generateServerId();
      await ctx.createValidSupporter({ guilds: [guildId] });
      const mockCtx = harness.createContext({
        guildSubscriptionsService: {
          subscriptions: [
            {
              guildId,
              maxFeeds: 10,
              refreshRate: 120,
              slowRate: false,
              expireAt: dayjs().add(1, "month").toISOString(),
            },
          ],
        },
      });

      const result = await mockCtx.service.getBenefitsOfAllServers();

      const found = result.find((r) => r.serverId === guildId);
      assert.ok(found);
      assert.strictEqual(found.maxFeeds, 10);
    });
  });
});
