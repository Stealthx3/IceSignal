import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import {
  createAppTestContext,
  type AppTestContext,
} from "../../helpers/test-context";
import { generateTestId } from "../../helpers/test-id";
import {
  createTestHttpServer,
  type TestHttpServer,
} from "../../helpers/test-http-server";
import { registerDefaultClassifyRoute } from "../../helpers/mock-apis";
import { buildPaddleCustomer } from "../../helpers/paddle-fixtures";

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

interface WorkspaceDetailResult {
  result: {
    id: string;
    maxFeeds: number;
    maxDailyArticles: number;
  };
}

async function seedWorkspaceUser(
  ctx: AppTestContext,
  discordUserId: string,
): Promise<string> {
  await ctx.container.userRepository.create({
    discordUserId,
    email: `${discordUserId}@example.com`,
  });

  await ctx.connection.collection("users").updateOne(
    { discordUserId },
    {
      $set: {
        "featureFlags.workspaces": true,
        verifiedEmail: `verified-${discordUserId}@example.com`,
        verifiedEmailVerifiedAt: new Date(),
      },
    },
  );

  const id =
    await ctx.container.userRepository.findIdByDiscordId(discordUserId);
  return id as string;
}

describe(
  "Workspace benefits resolution (Paddle configured)",
  { concurrency: true },
  () => {
    let ctx: AppTestContext;
    let feedApiMockServer: TestHttpServer;

    before(async () => {
      feedApiMockServer = createTestHttpServer();
      registerDefaultClassifyRoute(feedApiMockServer);
      ctx = await createAppTestContext({
        configOverrides: {
          BACKEND_API_ENABLE_SUPPORTERS: true,
          BACKEND_API_PADDLE_URL: "http://localhost:1",
          BACKEND_API_PADDLE_KEY: "test-paddle-key",
          BACKEND_API_USER_FEEDS_API_HOST: feedApiMockServer.host,
          BACKEND_API_FEED_REQUESTS_API_HOST: feedApiMockServer.host,
        },
      });
    });

    after(async () => {
      await ctx.teardown();
      await feedApiMockServer.stop();
    });

    function mockFeedFetch(feedUrl: string) {
      feedApiMockServer.registerRoute("POST", "/v1/user-feeds/get-articles", {
        status: 200,
        body: {
          result: {
            requestStatus: "SUCCESS",
            articles: [],
            totalArticles: 0,
            selectedProperties: [],
            url: feedUrl,
            feedTitle: "Feed",
          },
        },
      });
    }

    async function createWorkspaceAsUser(discordUserId: string) {
      const user = await ctx.asUser(discordUserId);
      const slug = `ws-${randomUUID().slice(0, 18)}`;
      const res = await user.fetch("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: "Benefits Workspace", slug }),
      });
      assert.strictEqual(res.status, 201);
      const created = await readJson<{ result: { id: string } }>(res);
      return { user, workspaceId: created.result.id, slug };
    }

    it("uses the limits stored with an active workspace subscription", async () => {
      const discordUserId = randomUUID();
      await seedWorkspaceUser(ctx, discordUserId);
      const { user, workspaceId, slug } =
        await createWorkspaceAsUser(discordUserId);

      await ctx.container.workspaceRepository.upsertPaddleCustomer(
        workspaceId,
        buildPaddleCustomer({ subscriptionId: generateTestId() }),
      );

      const detail = await readJson<WorkspaceDetailResult>(
        await user.fetch(`/api/v1/workspaces/${slug}`),
      );

      assert.ok(!("subscription" in detail.result));
      assert.ok(!("conversion" in detail.result));
      assert.strictEqual(detail.result.maxFeeds, 70);
      assert.strictEqual(detail.result.maxDailyArticles, 1000);
    });

    it("resolves a never-subscribed workspace as dormant with a zero feed limit", async () => {
      const discordUserId = randomUUID();
      await seedWorkspaceUser(ctx, discordUserId);
      const { user, slug } = await createWorkspaceAsUser(discordUserId);

      const detail = await readJson<WorkspaceDetailResult>(
        await user.fetch(`/api/v1/workspaces/${slug}`),
      );

      assert.strictEqual(detail.result.maxFeeds, 0);
    });

    it("rejects feed creation in a dormant workspace with a distinct error code", async () => {
      const discordUserId = randomUUID();
      await seedWorkspaceUser(ctx, discordUserId);
      const { user, workspaceId } = await createWorkspaceAsUser(discordUserId);

      const feedUrl = `https://example.com/${generateTestId()}.xml`;
      mockFeedFetch(feedUrl);

      const res = await user.fetch("/api/v1/user-feeds", {
        method: "POST",
        body: JSON.stringify({ url: feedUrl, workspaceId }),
      });

      assert.strictEqual(res.status, 400);
      const body = await readJson<{ code: string }>(res);
      assert.strictEqual(body.code, "WORKSPACE_NOT_SUBSCRIBED");
    });

    it("keeps membership, invitations, and settings working while dormant", async () => {
      const discordUserId = randomUUID();
      await seedWorkspaceUser(ctx, discordUserId);
      const { user, slug } = await createWorkspaceAsUser(discordUserId);

      const membersRes = await user.fetch(`/api/v1/workspaces/${slug}/members`);
      assert.strictEqual(membersRes.status, 200);

      const invitesRes = await user.fetch(`/api/v1/workspaces/${slug}/invites`);
      assert.strictEqual(invitesRes.status, 200);

      const renameRes = await user.fetch(`/api/v1/workspaces/${slug}`, {
        method: "PATCH",
        body: JSON.stringify({ name: "Renamed While Dormant" }),
      });
      assert.strictEqual(renameRes.status, 200);
    });
  },
);

describe(
  "Workspace benefits resolution (Paddle not configured)",
  { concurrency: true },
  () => {
    let ctx: AppTestContext;
    let feedApiMockServer: TestHttpServer;

    before(async () => {
      feedApiMockServer = createTestHttpServer();
      registerDefaultClassifyRoute(feedApiMockServer);
      ctx = await createAppTestContext({
        configOverrides: {
          BACKEND_API_USER_FEEDS_API_HOST: feedApiMockServer.host,
          BACKEND_API_FEED_REQUESTS_API_HOST: feedApiMockServer.host,
        },
      });
    });

    after(async () => {
      await ctx.teardown();
      await feedApiMockServer.stop();
    });

    it("gives never-subscribed workspaces the configured default benefits with no dormancy", async () => {
      const discordUserId = randomUUID();
      await seedWorkspaceUser(ctx, discordUserId);
      const user = await ctx.asUser(discordUserId);

      const slug = `ws-${randomUUID().slice(0, 18)}`;
      const createRes = await user.fetch("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: "Self-host Workspace", slug }),
      });
      assert.strictEqual(createRes.status, 201);
      const created = await readJson<{ result: { id: string } }>(createRes);

      const detail = await readJson<WorkspaceDetailResult>(
        await user.fetch(`/api/v1/workspaces/${slug}`),
      );
      // 140 is the test config's BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS.
      assert.strictEqual(detail.result.maxFeeds, 140);

      const feedUrl = `https://example.com/${generateTestId()}.xml`;
      feedApiMockServer.registerRoute("POST", "/v1/user-feeds/get-articles", {
        status: 200,
        body: {
          result: {
            requestStatus: "SUCCESS",
            articles: [],
            totalArticles: 0,
            selectedProperties: [],
            url: feedUrl,
            feedTitle: "Feed",
          },
        },
      });

      const feedRes = await user.fetch("/api/v1/user-feeds", {
        method: "POST",
        body: JSON.stringify({ url: feedUrl, workspaceId: created.result.id }),
      });
      assert.strictEqual(feedRes.status, 201);
    });
  },
);
