import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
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
  "Workspace limits",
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

    it("gives a workspace the instance's limits and lets it add feeds", async () => {
      const discordUserId = randomUUID();
      await seedWorkspaceUser(ctx, discordUserId);
      const user = await ctx.asUser(discordUserId);

      const slug = `ws-${randomUUID().slice(0, 18)}`;
      const createRes = await user.fetch("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: "Limits Workspace", slug }),
      });
      assert.strictEqual(createRes.status, 201);
      const created = await readJson<{ result: { id: string } }>(createRes);

      const detail = await readJson<WorkspaceDetailResult>(
        await user.fetch(`/api/v1/workspaces/${slug}`),
      );
      // 140 is the test config's BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS.
      assert.strictEqual(detail.result.maxFeeds, 140);
      assert.strictEqual(detail.result.maxDailyArticles, 100);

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

    it("does not read a stored subscription, and keeps it on an update", async () => {
      const discordUserId = randomUUID();
      await seedWorkspaceUser(ctx, discordUserId);
      const user = await ctx.asUser(discordUserId);

      const slug = `ws-${randomUUID().slice(0, 18)}`;
      const createRes = await user.fetch("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: "Imported Workspace", slug }),
      });
      assert.strictEqual(createRes.status, 201);
      const created = await readJson<{ result: { id: string } }>(createRes);
      const workspaceObjectId = new Types.ObjectId(created.result.id);
      const paddleCustomer = {
        customerId: "customer-1",
        email: "billing@example.com",
        subscription: {
          id: "subscription-1",
          status: "ACTIVE",
          benefits: { maxUserFeeds: 70, dailyArticleLimit: 1000 },
        },
      };
      await ctx.connection
        .collection("workspaces")
        .updateOne({ _id: workspaceObjectId }, { $set: { paddleCustomer } });

      const renameRes = await user.fetch(`/api/v1/workspaces/${slug}`, {
        method: "PATCH",
        body: JSON.stringify({ name: "Renamed Workspace" }),
      });
      assert.strictEqual(renameRes.status, 200);

      const detail = await readJson<WorkspaceDetailResult>(
        await user.fetch(`/api/v1/workspaces/${slug}`),
      );
      assert.strictEqual(detail.result.maxFeeds, 140);

      const stored = await ctx.connection
        .collection("workspaces")
        .findOne({ _id: workspaceObjectId });
      assert.deepStrictEqual(stored?.paddleCustomer, paddleCustomer);
    });
  },
);
