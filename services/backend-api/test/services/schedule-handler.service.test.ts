import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import {
  createScheduleHandlerHarness,
  generateEncryptionKey,
} from "../helpers/schedule-handler.harness";
import {
  UserFeedDisabledCode,
  UserFeedHealthStatus,
} from "../../src/repositories/shared/enums";
import {
  calculateSlotOffsetMs,
  fnv1aHash,
} from "../../src/shared/utils/fnv1a-hash";
import {
  SCHEDULED_BATCH_RATE_SECONDS,
  SCHEDULED_JITTER_SLOTS,
  SCHEDULER_WINDOW_SIZE_MS,
} from "../../src/shared/constants/scheduler.constants";
import { urlWithSlot } from "../helpers/schedule-slots";

const DEFAULT_REFRESH_RATE_SECONDS = 600;
const DEFAULT_MAX_DAILY_ARTICLES = 100;
const FAST_REFRESH_RATE = 120;

describe("ScheduleHandlerService", { concurrency: false }, () => {
  const harness = createScheduleHandlerHarness();

  before(() => harness.setup());
  after(() => harness.teardown());

  describe("emitUrlRequestBatchEvent", () => {
    it("calls messageBrokerService.publishUrlFetchBatch with correct data", async () => {
      const ctx = harness.createContext();

      const data = {
        rateSeconds: 600,
        data: [
          { url: "https://example.com/feed1.xml" },
          { url: "https://example.com/feed2.xml" },
        ],
      };

      await ctx.service.emitUrlRequestBatchEvent(data);

      assert.strictEqual(
        ctx.messageBrokerService.publishUrlFetchBatch.mock.callCount(),
        1,
      );
      const callArgs =
        ctx.messageBrokerService.publishUrlFetchBatch.mock.calls[0]?.arguments;
      assert.ok(callArgs);
      assert.deepStrictEqual(callArgs[0], data);
    });
  });

  describe("handleRefreshRate", () => {
    it("does not return duplicate URLs", async () => {
      const ctx = harness.createContext();
      const sharedUrl = `https://example.com/${ctx.generateId()}.xml`;

      await ctx.createFeedWithConnection({
        url: sharedUrl,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });
      await ctx.createFeedWithConnection({
        url: sharedUrl,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });

      const collectedUrls: string[] = [];

      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedUrls.push(item.url);
          }
        },
      });

      const uniqueUrls = [...new Set(collectedUrls)];
      assert.strictEqual(
        collectedUrls.length,
        uniqueUrls.length,
        "URLs should be unique",
      );
      assert.ok(collectedUrls.includes(sharedUrl));
    });

    it("calls the handlers in batches of 25 items", async () => {
      const ctx = harness.createContext();

      for (let i = 0; i < 30; i++) {
        await ctx.createFeedWithConnection({
          url: `https://example.com/feed-${ctx.generateId()}.xml`,
          refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        });
      }

      const batchSizes: number[] = [];

      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          batchSizes.push(batch.length);
        },
      });

      assert.ok(batchSizes.length >= 2, "Should have multiple batches");
      for (let i = 0; i < batchSizes.length - 1; i++) {
        assert.strictEqual(
          batchSizes[i],
          25,
          `Batch ${i} should have 25 items`,
        );
      }
    });

    it("excludes feeds with lookup keys from batched URL query", async () => {
      const ctx = harness.createContext();

      const feedWithoutLookupKey = await ctx.createFeedWithConnection({
        url: `https://example.com/regular-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });

      const feedWithLookupKey = await ctx.createFeedWithConnection({
        url: `https://example.com/lookup-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        feedRequestLookupKey: "some-lookup-key",
      });

      const collectedItems: Array<{ url: string; lookupKey?: string }> = [];

      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          collectedItems.push(...batch);
        },
      });

      assert.ok(
        collectedItems.some((item) => item.url === feedWithoutLookupKey.url),
        "Should include feed without lookup key",
      );
      assert.ok(
        collectedItems.every(
          (item) =>
            item.url !== feedWithLookupKey.url ||
            item.lookupKey === "some-lookup-key",
        ),
        "Lookup-key feeds are fetched only through their lookup-key item, never the plain batched query",
      );
    });

    it("skips keyless reddit feeds in the plain URL path instead of fetching them raw", async () => {
      const ctx = harness.createContext();

      const redditFeed = await ctx.createFeedWithConnection({
        url: `https://www.reddit.com/r/plain-${ctx.generateId()}`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });

      const collectedItems: Array<{ url: string }> = [];

      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          collectedItems.push(...batch);
        },
      });

      assert.ok(
        collectedItems.every((item) => item.url !== redditFeed.url),
        "A reddit feed without a usable grant idles — reddit serves nothing anonymously",
      );
    });

    it("attaches the owner's Reddit token to credentialed lookup-key feeds", async () => {
      const encryptionKey = generateEncryptionKey();
      const uniqueRefreshRate = 7200;
      const ctx = harness.createContext({ encryptionKey });
      const lookupKey = `lookup-${ctx.generateId()}`;
      const redditUrl = `https://reddit.com/r/test/${ctx.generateId()}.rss`;

      await ctx.createUserWithRedditCredentials(
        ctx.discordUserId,
        "test-access-token",
      );

      const feed = await ctx.createFeedWithConnection({
        url: redditUrl,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        userRefreshRateSeconds: uniqueRefreshRate,
        feedRequestLookupKey: lookupKey,
      });

      const slotWindow = {
        windowStartMs: 0,
        windowEndMs: uniqueRefreshRate * 1000,
        wrapsAroundInterval: false,
        refreshRateMs: uniqueRefreshRate * 1000,
      };

      const repoResults: Array<{
        url: string;
        feedRequestLookupKey?: string;
        users: Array<{
          externalCredentials?: Array<{ type: string; data?: unknown }>;
        }>;
      }> = [];
      for await (const item of ctx.userFeedRepository.iterateFeedsWithLookupKeysForRefreshRate(
        uniqueRefreshRate,
        slotWindow,
      )) {
        repoResults.push(item);
      }

      const repoMatch = repoResults.find((r) => r.url === feed.url);
      assert.ok(
        repoMatch,
        `Repository should find feed. Found ${repoResults.length} results.`,
      );
      assert.ok(
        repoMatch.users.length > 0,
        `User should be joined. Users: ${JSON.stringify(repoMatch.users)}`,
      );
      const creds = repoMatch.users[0]?.externalCredentials;
      assert.ok(
        creds?.length,
        `User should have credentials. Creds: ${JSON.stringify(creds)}`,
      );
      const redditCred = creds?.find(
        (c: { type: string }) => c.type === "reddit",
      );
      assert.ok(
        redditCred,
        `Should have reddit credential. Found types: ${creds?.map((c: { type: string }) => c.type).join(", ")}`,
      );
      const credData = redditCred as { type: string; data?: unknown };
      assert.ok(
        credData.data,
        `Credential should have data. Got: ${JSON.stringify(credData)}`,
      );
      const dataObj = credData.data as Record<string, string>;
      assert.ok(
        dataObj.accessToken,
        `Data should have accessToken. Got: ${JSON.stringify(dataObj)}`,
      );

      const collectedItems: Array<{
        url: string;
        lookupKey?: string;
        headers?: Record<string, string>;
      }> = [];

      await ctx.service.handleRefreshRate(uniqueRefreshRate, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedItems.push(item);
          }
        },
      });

      const matchingItem = collectedItems.find(
        (item) => item.lookupKey === lookupKey,
      );
      assert.ok(matchingItem, "Should find feed with lookup key in results");
      assert.strictEqual(
        matchingItem.url,
        redditUrl,
        "The fetch stays on the plain feed URL; the provider adapter builds the oauth URL from it",
      );
      assert.deepStrictEqual(
        matchingItem.headers,
        { Authorization: "Bearer test-access-token" },
        "The owner's grant rides the item as the fetch Authorization header",
      );
    });

    it("skips reddit lookup-key feeds without Reddit credentials", async () => {
      const encryptionKey = generateEncryptionKey();
      const uniqueRefreshRate = 7800;
      const ctx = harness.createContext({ encryptionKey });
      const lookupKey = `lookup-${ctx.generateId()}`;
      const redditUrl = `https://reddit.com/r/test/${ctx.generateId()}.rss`;

      await ctx.createFeedWithConnection({
        url: redditUrl,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        userRefreshRateSeconds: uniqueRefreshRate,
        feedRequestLookupKey: lookupKey,
      });

      const collectedItems: Array<{
        url: string;
        lookupKey?: string;
        headers?: Record<string, string>;
      }> = [];

      await ctx.service.handleRefreshRate(uniqueRefreshRate, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedItems.push(item);
          }
        },
      });

      const matchingItem = collectedItems.find(
        (item) => item.lookupKey === lookupKey,
      );
      assert.strictEqual(
        matchingItem,
        undefined,
        "Reddit feeds without a usable grant are not fetched at all — the feed idles until its owner connects",
      );
    });

    describe("with Reddit connections off", () => {
      type Item = {
        url: string;
        lookupKey?: string;
        headers?: Record<string, string>;
      };
      const collect = async (
        ctx: ReturnType<typeof harness.createContext>,
        refreshRate: number,
      ) => {
        const items: Item[] = [];

        await ctx.service.handleRefreshRate(refreshRate, {
          urlsHandler: async (batch) => {
            items.push(...batch);
          },
        });

        return items;
      };

      it("fetches a credentialed lookup-key feed without its grant, and with it once turned back on", async () => {
        const encryptionKey = generateEncryptionKey();
        const uniqueRefreshRate = 7210;
        const ctx = harness.createContext({
          encryptionKey,
          redditAccounts: false,
        });
        const lookupKey = `lookup-${ctx.generateId()}`;
        const redditUrl = `https://reddit.com/r/test/${ctx.generateId()}.rss`;

        await ctx.createUserWithRedditCredentials(
          ctx.discordUserId,
          "test-access-token",
        );
        await ctx.createFeedWithConnection({
          url: redditUrl,
          refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
          userRefreshRateSeconds: uniqueRefreshRate,
          feedRequestLookupKey: lookupKey,
        });

        const off = (await collect(ctx, uniqueRefreshRate)).find(
          (item) => item.lookupKey === lookupKey,
        );
        assert.ok(off, "The feed is still fetched");
        assert.strictEqual(off.url, redditUrl);
        assert.strictEqual(
          off.headers,
          undefined,
          "No stored grant is decrypted or sent",
        );

        const onCtx = harness.createContext({
          encryptionKey,
          redditAccounts: true,
        });
        const on = (await collect(onCtx, uniqueRefreshRate)).find(
          (item) => item.lookupKey === lookupKey,
        );
        assert.deepStrictEqual(on?.headers, {
          Authorization: "Bearer test-access-token",
        });
      });

      it("fetches a lookup-key feed whose grant was removed", async () => {
        const encryptionKey = generateEncryptionKey();
        const uniqueRefreshRate = 7810;
        const ctx = harness.createContext({
          encryptionKey,
          redditAccounts: false,
        });
        const lookupKey = `lookup-${ctx.generateId()}`;
        const redditUrl = `https://reddit.com/r/test/${ctx.generateId()}.rss`;

        await ctx.createFeedWithConnection({
          url: redditUrl,
          refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
          userRefreshRateSeconds: uniqueRefreshRate,
          feedRequestLookupKey: lookupKey,
        });

        const item = (await collect(ctx, uniqueRefreshRate)).find(
          (entry) => entry.lookupKey === lookupKey,
        );
        assert.ok(item, "The feed is fetched as a plain .rss feed");
        assert.strictEqual(item.headers, undefined);
      });

      it("fetches a keyless reddit feed on the plain URL path", async () => {
        const ctx = harness.createContext({ redditAccounts: false });
        const redditFeed = await ctx.createFeedWithConnection({
          url: `https://www.reddit.com/r/plain-off-${ctx.generateId()}`,
          refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        });

        const items = await collect(ctx, DEFAULT_REFRESH_RATE_SECONDS);

        assert.ok(items.some((item) => item.url === redditFeed.url));
      });
    });

    it("fetches workspace lookup-key feeds with their raw URL", async () => {
      const encryptionKey = generateEncryptionKey();
      const uniqueRefreshRate = 7300;
      const ctx = harness.createContext({ encryptionKey });
      const lookupKey = `lookup-${ctx.generateId()}`;
      const redditUrl = `https://reddit.com/r/test/${ctx.generateId()}.rss`;

      const workspaceId = await ctx.createWorkspace();
      await ctx.setWorkspaceRedditCredentials(
        workspaceId,
        "workspace-access-token",
      );

      await ctx.createFeedWithConnection({
        workspaceId,
        url: redditUrl,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        userRefreshRateSeconds: uniqueRefreshRate,
        feedRequestLookupKey: lookupKey,
      });

      const collectedItems: Array<{
        url: string;
        lookupKey?: string;
        headers?: Record<string, string>;
      }> = [];

      await ctx.service.handleRefreshRate(uniqueRefreshRate, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedItems.push(item);
          }
        },
      });

      const matchingItem = collectedItems.find(
        (item) => item.lookupKey === lookupKey,
      );
      assert.ok(
        matchingItem,
        "Should find workspace feed with lookup key in results",
      );
      assert.strictEqual(
        matchingItem.url,
        redditUrl,
        "Workspace lookup-key feeds fetch their raw URL",
      );
      assert.deepStrictEqual(
        matchingItem.headers,
        { Authorization: "Bearer workspace-access-token" },
        "Workspace feeds fetch with the workspace connection's grant",
      );
    });

    it("skips workspace reddit feeds without a workspace connection even when the creator has one", async () => {
      const encryptionKey = generateEncryptionKey();
      const uniqueRefreshRate = 7400;
      const ctx = harness.createContext({ encryptionKey });
      const lookupKey = `lookup-${ctx.generateId()}`;
      const redditUrl = `https://reddit.com/r/test/${ctx.generateId()}.rss`;
      const creatorDiscordUserId = ctx.generateId();

      await ctx.createUserWithRedditCredentials(
        creatorDiscordUserId,
        "creator-access-token",
      );

      const workspaceId = await ctx.createWorkspace();

      await ctx.createFeedWithConnection({
        discordUserId: creatorDiscordUserId,
        workspaceId,
        url: redditUrl,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        userRefreshRateSeconds: uniqueRefreshRate,
        feedRequestLookupKey: lookupKey,
      });

      const collectedItems: Array<{
        url: string;
        lookupKey?: string;
        headers?: Record<string, string>;
      }> = [];

      await ctx.service.handleRefreshRate(uniqueRefreshRate, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedItems.push(item);
          }
        },
      });

      const matchingItem = collectedItems.find(
        (item) => item.lookupKey === lookupKey,
      );
      assert.strictEqual(
        matchingItem,
        undefined,
        "Workspace feeds resolve only the workspace connection — never a fallback to the creator's grant",
      );
    });

    it("filters lookup key feeds by refresh rate", async () => {
      const encryptionKey = generateEncryptionKey();
      const uniqueRefreshRate = 8400;
      const ctx = harness.createContext({ encryptionKey });
      const lookupKey1 = `lookup-1-${ctx.generateId()}`;
      const lookupKey2 = `lookup-2-${ctx.generateId()}`;

      await ctx.createUserWithRedditCredentials(
        ctx.discordUserId,
        "test-access-token",
      );

      await ctx.createFeedWithConnection({
        url: `https://reddit.com/r/test1/${ctx.generateId()}.rss`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        userRefreshRateSeconds: uniqueRefreshRate,
        feedRequestLookupKey: lookupKey1,
      });

      await ctx.createFeedWithConnection({
        url: `https://reddit.com/r/test2/${ctx.generateId()}.rss`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        userRefreshRateSeconds: uniqueRefreshRate * 2,
        feedRequestLookupKey: lookupKey2,
      });

      const collectedItems: Array<{
        url: string;
        lookupKey?: string;
      }> = [];

      await ctx.service.handleRefreshRate(uniqueRefreshRate, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedItems.push(item);
          }
        },
      });

      const matchingItem = collectedItems.find(
        (item) => item.lookupKey === lookupKey1,
      );
      assert.ok(matchingItem, "Should find feed matching refresh rate");

      const nonMatchingItem = collectedItems.find(
        (item) => item.lookupKey === lookupKey2,
      );
      assert.ok(
        !nonMatchingItem,
        "Should not find feed with different refresh rate",
      );
    });

    it("includes feeds matching the refresh rate", async () => {
      const ctx = harness.createContext();

      const matchingFeed = await ctx.createFeedWithConnection({
        url: `https://example.com/matching-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });

      await ctx.createFeedWithConnection({
        url: `https://example.com/non-matching-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS * 2,
      });

      const collectedUrls: string[] = [];

      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedUrls.push(item.url);
          }
        },
      });

      assert.ok(
        collectedUrls.includes(matchingFeed.url),
        "Should include matching feed",
      );
    });

    it("uses userRefreshRateSeconds when set instead of refreshRateSeconds", async () => {
      const ctx = harness.createContext();

      const feedWithUserRate = await ctx.createFeedWithConnection({
        url: `https://example.com/user-rate-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        userRefreshRateSeconds: FAST_REFRESH_RATE,
      });

      const collectedUrlsForDefault: string[] = [];
      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedUrlsForDefault.push(item.url);
          }
        },
      });

      assert.ok(
        !collectedUrlsForDefault.includes(feedWithUserRate.url),
        "Should not include feed in default rate query when userRefreshRateSeconds is set",
      );

      const collectedUrlsForChosenRate: string[] = [];
      await ctx.service.handleRefreshRate(FAST_REFRESH_RATE, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedUrlsForChosenRate.push(item.url);
          }
        },
      });

      assert.ok(
        collectedUrlsForChosenRate.includes(feedWithUserRate.url),
        "Should include feed in the query for its chosen rate",
      );
    });

    it("excludes disabled feeds", async () => {
      const ctx = harness.createContext();

      const enabledFeed = await ctx.createFeedWithConnection({
        url: `https://example.com/enabled-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });

      const disabledFeed = await ctx.createFeedWithConnection({
        url: `https://example.com/disabled-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });
      await ctx.setFields(disabledFeed.id, { disabledCode: "manual" });

      const collectedUrls: string[] = [];
      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedUrls.push(item.url);
          }
        },
      });

      assert.ok(
        collectedUrls.includes(enabledFeed.url),
        "Should include enabled feed",
      );
      assert.ok(
        !collectedUrls.includes(disabledFeed.url),
        "Should exclude disabled feed",
      );
    });

    it("schedules legacy recovery feeds without a recovery marker (ADR-011)", async () => {
      const ctx = harness.createContext();
      const feed = await ctx.createFeedWithConnection({
        url: `https://example.com/recovery-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });
      await ctx.setFields(feed.id, {
        disabledCode: UserFeedDisabledCode.FailedRequests,
        healthStatus: UserFeedHealthStatus.Failing,
        recoveryStartedAt: new Date(Date.now() - 1_000),
      });

      const scheduled: Array<{
        url: string;
        recovery?: { startedAt: number };
        force?: boolean;
      }> = [];
      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          scheduled.push(...batch);
        },
      });

      const item = scheduled.find((batchItem) => batchItem.url === feed.url);

      assert.ok(item);
      assert.strictEqual(item.recovery, undefined);
      assert.strictEqual(item.force, undefined);
    });

    it("excludes feeds without connections", async () => {
      const ctx = harness.createContext();

      const feedWithConnection = await ctx.createFeedWithConnection({
        url: `https://example.com/with-conn-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });

      const feedWithoutConnection = await ctx.createFeed({
        url: `https://example.com/no-conn-${ctx.generateId()}.xml`,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });

      const collectedUrls: string[] = [];
      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedUrls.push(item.url);
          }
        },
      });

      assert.ok(
        collectedUrls.includes(feedWithConnection.url),
        "Should include feed with connection",
      );
      assert.ok(
        !collectedUrls.includes(feedWithoutConnection.url),
        "Should exclude feed without connection",
      );
    });
  });

  describe("runMaintenanceOperations", { concurrency: false }, () => {
    const NEW_LIMITS = {
      refreshRateSeconds: 120,
      maxDailyArticles: 500,
    };

    it("gives every feed the instance's refresh rate, a workspace's too", async () => {
      const ctx = harness.createContext({ limits: NEW_LIMITS });
      const workspaceId = await ctx.createWorkspace();
      const slower = await ctx.createFeedWithConnection({
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });
      const faster = await ctx.createFeedWithConnection({
        refreshRateSeconds: 60,
      });
      const inWorkspace = await ctx.createFeedWithConnection({
        workspaceId,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
      });

      await ctx.service.runMaintenanceOperations();

      for (const { id } of [slower, faster, inWorkspace]) {
        assert.strictEqual((await ctx.findById(id))?.refreshRateSeconds, 120);
      }
    });

    it("gives every feed the instance's daily article limit, a workspace's too", async () => {
      const ctx = harness.createContext({ limits: NEW_LIMITS });
      const workspaceId = await ctx.createWorkspace();
      const personal = await ctx.createFeedWithConnection();
      const inWorkspace = await ctx.createFeedWithConnection({ workspaceId });
      const unset = await ctx.createFeedWithConnection();
      await ctx.setFields(personal.id, {
        maxDailyArticles: DEFAULT_MAX_DAILY_ARTICLES,
      });
      await ctx.setFields(inWorkspace.id, { maxDailyArticles: 1000 });

      await ctx.service.runMaintenanceOperations();

      for (const { id } of [personal, inWorkspace, unset]) {
        assert.strictEqual((await ctx.findById(id))?.maxDailyArticles, 500);
      }
    });

    it("keeps a rate someone chose for a feed", async () => {
      const ctx = harness.createContext({ limits: NEW_LIMITS });
      const feed = await ctx.createFeedWithConnection({
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        userRefreshRateSeconds: 60,
      });

      await ctx.service.runMaintenanceOperations();

      const updated = await ctx.findById(feed.id);
      assert.strictEqual(updated?.refreshRateSeconds, 120);
      assert.strictEqual(updated?.userRefreshRateSeconds, 60);
    });

    it("keeps metered platform feeds at the platform's floor", async () => {
      const ctx = harness.createContext({ limits: NEW_LIMITS });
      const workspaceId = await ctx.createWorkspace();
      const belowFloor = await ctx.createFeed({
        refreshRateSeconds: 300,
        userRefreshRateSeconds: 300,
        isMeteredPlatformFeed: true,
      });
      const aboveFloor = await ctx.createFeed({
        refreshRateSeconds: 7200,
        userRefreshRateSeconds: 10800,
        isMeteredPlatformFeed: true,
      });
      const inWorkspace = await ctx.createFeedWithConnection({
        workspaceId,
        refreshRateSeconds: 300,
      });
      await ctx.setFields(inWorkspace.id, { isMeteredPlatformFeed: true });
      // Reddit is not metered, so it follows the instance's rate.
      const reddit = await ctx.createFeed({
        refreshRateSeconds: 300,
        url: "https://www.reddit.com/r/gaming",
      });

      await ctx.service.runMaintenanceOperations();

      const updatedBelow = await ctx.findById(belowFloor.id);
      const updatedAbove = await ctx.findById(aboveFloor.id);
      assert.strictEqual(updatedBelow?.refreshRateSeconds, 3600);
      assert.strictEqual(updatedBelow?.userRefreshRateSeconds, 3600);
      assert.strictEqual(updatedAbove?.refreshRateSeconds, 3600);
      assert.strictEqual(updatedAbove?.userRefreshRateSeconds, 10800);
      assert.strictEqual(
        (await ctx.findById(inWorkspace.id))?.refreshRateSeconds,
        3600,
      );
      assert.strictEqual(
        (await ctx.findById(reddit.id))?.refreshRateSeconds,
        120,
      );
    });

    it("calls usersService.syncLookupKeys", async () => {
      const ctx = harness.createContext();

      await ctx.service.runMaintenanceOperations();

      assert.strictEqual(ctx.usersService.syncLookupKeys.mock.callCount(), 1);
    });

    it("recalculates the slot offset of the feeds whose rate changes, and no others", async () => {
      const ctx = harness.createContext({ limits: NEW_LIMITS });
      const workspaceId = await ctx.createWorkspace();
      const changed = await ctx.createFeedWithConnection({
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        slotOffsetMs: 999_999,
      });
      const withChosenRate = await ctx.createFeedWithConnection({
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        userRefreshRateSeconds: 60,
        slotOffsetMs: 999_999,
      });
      const inWorkspace = await ctx.createFeedWithConnection({
        workspaceId,
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        slotOffsetMs: 999_999,
      });
      const unchanged = await ctx.createFeedWithConnection({
        refreshRateSeconds: 120,
        slotOffsetMs: 999_999,
      });

      await ctx.service.runMaintenanceOperations();

      const offsetOf = async (id: string) =>
        (await ctx.findById(id))?.slotOffsetMs;
      assert.strictEqual(
        await offsetOf(changed.id),
        calculateSlotOffsetMs(changed.url, 120),
      );
      assert.strictEqual(
        await offsetOf(withChosenRate.id),
        calculateSlotOffsetMs(withChosenRate.url, 60),
      );
      assert.strictEqual(
        await offsetOf(inWorkspace.id),
        calculateSlotOffsetMs(inWorkspace.url, 120),
      );
      assert.strictEqual(await offsetOf(unchanged.id), 999_999);
    });
  });

  describe("handleScheduledFeeds", () => {
    // The clock branch fires on wall-clock minutes, so the tests pin `now` to
    // a fixed UTC occurrence and pick URLs whose jitter slot matches the tick
    // being simulated (slot = hash(url) % SCHEDULED_JITTER_SLOTS).
    const OCCURRENCE = Date.parse("2026-09-26T21:00:00Z");
    const TICK_MS = SCHEDULER_WINDOW_SIZE_MS;

    async function createScheduledFeed(
      ctx: ReturnType<ReturnType<typeof createScheduleHandlerHarness>["createContext"]>,
      input: {
        url?: string;
        times?: string[];
        timezone?: string;
        feedRequestLookupKey?: string;
        disabledCode?: string;
        lastScheduledFiredAt?: Date;
      },
    ) {
      const feed = await ctx.createFeedWithConnection({
        url: input.url,
        feedRequestLookupKey: input.feedRequestLookupKey,
      });
      const fields: Record<string, unknown> = {
        scheduleMode: "scheduled",
        schedule: {
          times: input.times ?? ["21:00"],
          timezone: input.timezone ?? "UTC",
        },
      };

      if (input.disabledCode) {
        fields.disabledCode = input.disabledCode;
      }

      if (input.lastScheduledFiredAt) {
        fields.lastScheduledFiredAt = input.lastScheduledFiredAt;
      }

      await ctx.setFields(feed.id, fields);

      return feed;
    }

    interface PublishedBatch {
      rateSeconds: number;
      data: Array<{
        url: string;
        lookupKey?: string;
        trigger?: { kind: string; occurredAt: number };
      }>;
    }

    function collectedBatches(ctx: {
      messageBrokerService: {
        publishUrlFetchBatch: {
          mock: { calls: Array<{ arguments: unknown[] }> };
        };
      };
    }): PublishedBatch[] {
      return ctx.messageBrokerService.publishUrlFetchBatch.mock.calls.map(
        (call) => call.arguments[0] as PublishedBatch,
      );
    }

    // Suites run concurrently against one shared database, and the clock
    // branch selects every scheduled feed in it — so tests assert only on the
    // feeds they created.
    function entriesForUrl(batches: PublishedBatch[], url: string) {
      return batches
        .flatMap((batch) => batch.data)
        .filter((item) => item.url === url);
    }

    it("emits a fetch batch stamped with the scheduled trigger for a feed due at its local minute", async () => {
      let nowMs = 0;
      const ctx = harness.createContext({ now: () => nowMs });
      const url = urlWithSlot(0, "scheduled-due");
      const feed = await createScheduledFeed(ctx, { url });

      nowMs = OCCURRENCE;
      await ctx.service.handleScheduledFeeds();

      const batches = collectedBatches(ctx);
      assert.ok(batches.length >= 1);
      assert.ok(
        batches.every(
          (batch) => batch.rateSeconds === SCHEDULED_BATCH_RATE_SECONDS,
        ),
      );
      const matching = batches
        .flatMap((batch) => batch.data)
        .find((item) => item.url === feed.url);
      assert.ok(matching, "due feed URL should be in the batch");
      assert.deepStrictEqual(matching.trigger, {
        kind: "scheduled",
        occurredAt: OCCURRENCE,
      });
    });

    it("does not emit fetches at other times of day", async () => {
      let nowMs = 0;
      const ctx = harness.createContext({ now: () => nowMs });
      const url = urlWithSlot(0, "scheduled-other-times");
      const feed = await createScheduledFeed(ctx, { url });

      nowMs = OCCURRENCE - 60 * 60 * 1000;
      await ctx.service.handleScheduledFeeds();

      nowMs = OCCURRENCE + 60 * 60 * 1000;
      await ctx.service.handleScheduledFeeds();

      assert.strictEqual(entriesForUrl(collectedBatches(ctx), feed.url).length, 0);
    });

    it("catches up a missed occurrence within the bound using the original occurrence time", async () => {
      let nowMs = 0;
      const ctx = harness.createContext({ now: () => nowMs });
      const url = urlWithSlot(0, "scheduled-catchup");
      const feed = await createScheduledFeed(ctx, { url });

      // Simulate the emitter being down at 21:00 and recovering 10 minutes later.
      nowMs = OCCURRENCE + 10 * 60 * 1000;
      await ctx.service.handleScheduledFeeds();

      const batches = collectedBatches(ctx);
      const matching = batches
        .flatMap((batch) => batch.data)
        .find((item) => item.url === feed.url);
      assert.ok(matching, "missed occurrence should fire on recovery");
      assert.deepStrictEqual(matching.trigger, {
        kind: "scheduled",
        occurredAt: OCCURRENCE,
      });
    });

    it("does not re-fire an occurrence already recorded as fired", async () => {
      let nowMs = 0;
      const ctx = harness.createContext({ now: () => nowMs });
      const url = urlWithSlot(0, "scheduled-fired");
      const feed = await createScheduledFeed(ctx, {
        url,
        lastScheduledFiredAt: new Date(OCCURRENCE),
      });

      nowMs = OCCURRENCE;
      await ctx.service.handleScheduledFeeds();

      assert.strictEqual(entriesForUrl(collectedBatches(ctx), feed.url).length, 0);
    });

    it("groups scheduled feeds sharing a URL into a single batch entry", async () => {
      let nowMs = 0;
      const ctx = harness.createContext({ now: () => nowMs });
      const sharedUrl = urlWithSlot(0, "scheduled-shared");
      await createScheduledFeed(ctx, { url: sharedUrl });
      await createScheduledFeed(ctx, { url: sharedUrl });
      await createScheduledFeed(ctx, { url: sharedUrl });

      nowMs = OCCURRENCE;
      await ctx.service.handleScheduledFeeds();

      const batches = collectedBatches(ctx);
      const entries = batches
        .flatMap((batch) => batch.data)
        .filter((item) => item.url === sharedUrl);
      assert.strictEqual(entries.length, 1);
    });

    it("excludes disabled scheduled feeds", async () => {
      let nowMs = 0;
      const ctx = harness.createContext({ now: () => nowMs });
      const disabledUrl = urlWithSlot(0, "scheduled-disabled");
      const feed = await createScheduledFeed(ctx, {
        url: disabledUrl,
        disabledCode: UserFeedDisabledCode.Manual,
      });

      nowMs = OCCURRENCE;
      await ctx.service.handleScheduledFeeds();

      assert.strictEqual(
        entriesForUrl(collectedBatches(ctx), feed.url).length,
        0,
      );
    });

    it("spreads due URLs across the jitter window's ticks", async () => {
      let nowMs = 0;
      const ctx = harness.createContext({ now: () => nowMs });
      const slot0Url = urlWithSlot(0, "spread-tick0");
      const slot1Url = urlWithSlot(1, "spread-tick1");
      const slot0Feed = await createScheduledFeed(ctx, { url: slot0Url });
      const slot1Feed = await createScheduledFeed(ctx, { url: slot1Url });

      nowMs = OCCURRENCE;
      await ctx.service.handleScheduledFeeds();

      // The fan-out records the delivery claim once the completed event is
      // processed; an unclaimed occurrence would legitimately re-fire on the
      // next tick, so simulate the claim landing before the second tick.
      await ctx.setFields(slot0Feed.id, {
        lastScheduledFiredAt: new Date(OCCURRENCE),
      });

      nowMs = OCCURRENCE + TICK_MS;
      await ctx.service.handleScheduledFeeds();

      const batches = collectedBatches(ctx);
      const firstTickUrls = (batches[0]?.data ?? []).map((item) => item.url);
      const secondTickUrls = (batches[1]?.data ?? []).map((item) => item.url);

      assert.ok(
        firstTickUrls.includes(slot0Feed.url),
        "slot-0 URL fires on the first tick",
      );
      assert.ok(
        !firstTickUrls.includes(slot1Feed.url),
        "slot-1 URL must not fire on the first tick",
      );
      assert.ok(
        secondTickUrls.includes(slot1Feed.url),
        "slot-1 URL fires on the second tick",
      );
      assert.ok(
        !secondTickUrls.includes(slot0Feed.url),
        "a claimed slot-0 occurrence must not refire on the second tick",
      );
    });

    it("sub-batches a hot minute at 25 URLs per publish", async () => {
      let nowMs = 0;
      const ctx = harness.createContext({ now: () => nowMs });
      const createdUrls: string[] = [];

      for (let i = 0; i < 55; ++i) {
        const url = urlWithSlot(0, `hot-minute-${i}`);
        createdUrls.push(url);
        await createScheduledFeed(ctx, { url });
      }

      nowMs = OCCURRENCE;
      await ctx.service.handleScheduledFeeds();

      const batches = collectedBatches(ctx);
      const myEntries = createdUrls.flatMap((url) =>
        entriesForUrl(batches, url),
      );

      assert.strictEqual(myEntries.length, 55);
      for (const batch of batches) {
        assert.ok(
          batch.data.length <= 25,
          "no published batch may exceed 25 entries",
        );
      }
      assert.ok(
        batches.length >= 3,
        "55 due URLs require at least three batches",
      );
      assert.ok(
        batches.every((batch) => batch.rateSeconds === SCHEDULED_BATCH_RATE_SECONDS),
      );
    });

    it("resolves lookup-key scheduled feeds using user credentials", async () => {
      const encryptionKey = generateEncryptionKey();
      let nowMs = 0;
      const ctx = harness.createContext({ encryptionKey, now: () => nowMs });
      const lookupKey = `lookup-${ctx.generateId()}`;
      const redditUrl = `https://reddit.com/r/test/${ctx.generateId()}.rss`;

      await ctx.createUserWithRedditCredentials(
        ctx.discordUserId,
        "test-access-token",
      );

      const feed = await createScheduledFeed(ctx, {
        url: redditUrl,
        feedRequestLookupKey: lookupKey,
      });

      // The firing slot is keyed by URL, so fire the tick this URL is
      // assigned to within the jitter window.
      nowMs =
        OCCURRENCE + (fnv1aHash(redditUrl) % SCHEDULED_JITTER_SLOTS) * TICK_MS;
      await ctx.service.handleScheduledFeeds();

      const batches = collectedBatches(ctx);
      const matching = batches
        .flatMap((batch) => batch.data)
        .find((item) => item.lookupKey === lookupKey);

      assert.ok(matching, "lookup-key feed should be scheduled");
      assert.strictEqual(
        matching.url,
        redditUrl,
        "Scheduled lookup-key feeds fetch their raw URL",
      );
      assert.deepStrictEqual(matching.trigger, {
        kind: "scheduled",
        occurredAt: OCCURRENCE,
      });
    });

    it("keeps scheduled feeds out of interval refresh-rate scheduling", async () => {
      const ctx = harness.createContext();
      const scheduledUrl = `https://example.com/scheduled-interval-${ctx.generateId()}.xml`;

      await createScheduledFeed(ctx, { url: scheduledUrl });

      const collectedUrls: string[] = [];
      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedUrls.push(item.url);
          }
        },
      });

      assert.ok(
        !collectedUrls.includes(scheduledUrl),
        "scheduled feeds must not be fetched by interval cycles",
      );
    });
  });

  describe("handleRefreshRate - debug feeds", () => {
    it("sets saveToObjectStorage true for debug feeds", async () => {
      const ctx = harness.createContext();

      const debugFeed = await ctx.createFeedWithConnection({
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        debug: true,
      });

      const collectedItems: Array<{
        url: string;
        saveToObjectStorage?: boolean;
      }> = [];

      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedItems.push(item);
          }
        },
      });

      const matchingItem = collectedItems.find(
        (item) => item.url === debugFeed.url,
      );
      assert.ok(matchingItem, "Should find debug feed in batch");
      assert.strictEqual(
        matchingItem.saveToObjectStorage,
        true,
        "saveToObjectStorage should be true for debug feeds",
      );
    });

    it("does not set saveToObjectStorage for non-debug feeds", async () => {
      const ctx = harness.createContext();

      const normalFeed = await ctx.createFeedWithConnection({
        refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
        debug: false,
      });

      const collectedItems: Array<{
        url: string;
        saveToObjectStorage?: boolean;
      }> = [];

      await ctx.service.handleRefreshRate(DEFAULT_REFRESH_RATE_SECONDS, {
        urlsHandler: async (batch) => {
          for (const item of batch) {
            collectedItems.push(item);
          }
        },
      });

      const matchingItem = collectedItems.find(
        (item) => item.url === normalFeed.url,
      );
      assert.ok(matchingItem, "Should find normal feed in batch");
      assert.strictEqual(
        matchingItem.saveToObjectStorage,
        false,
        "saveToObjectStorage should be false for non-debug feeds",
      );
    });
  });
});
