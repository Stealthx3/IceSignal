// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import {
  createAppTestContext,
  type AppTestContext,
} from "../helpers/test-context";
import { generateSnowflake, generateTestId } from "../helpers/test-id";
import {
  createTestHttpServer,
  type TestHttpServer,
} from "../helpers/test-http-server";
import { registerDefaultClassifyRoute } from "../helpers/mock-apis";
import { buildPaddleCustomer } from "../helpers/paddle-fixtures";
import logger from "../../src/infra/logger";
import { warnAboutPaddleSettings } from "../../src/shared/utils/billing";

// An instance that took payments and still has its settings. Nobody can
// subscribe or cancel any more, so none of them may have an effect.
describe("An instance with the old billing settings", () => {
  let ctx: AppTestContext;
  let feedApi: TestHttpServer;

  before(async () => {
    feedApi = createTestHttpServer();
    registerDefaultClassifyRoute(feedApi);
    ctx = await createAppTestContext({
      configOverrides: {
        BACKEND_API_ENABLE_SUPPORTERS: true,
        BACKEND_API_PADDLE_URL: "http://localhost:1",
        BACKEND_API_PADDLE_KEY: "test-paddle-key",
        BACKEND_API_USER_FEEDS_API_HOST: feedApi.host,
        BACKEND_API_FEED_REQUESTS_API_HOST: feedApi.host,
      },
    });
  });

  after(async () => {
    await ctx.teardown();
    await feedApi.stop();
  });

  async function seedUser() {
    const discordUserId = generateSnowflake();
    await ctx.container.userRepository.create({
      discordUserId,
      email: `${discordUserId}@example.com`,
    });

    return { discordUserId, user: await ctx.asUser(discordUserId) };
  }

  async function seedWorkspaceUser() {
    const seeded = await seedUser();
    await ctx.connection.collection("users").updateOne(
      { discordUserId: seeded.discordUserId },
      {
        $set: {
          "featureFlags.workspaces": true,
          verifiedEmail: `verified-${seeded.discordUserId}@example.com`,
          verifiedEmailVerifiedAt: new Date(),
        },
      },
    );

    return seeded;
  }

  async function createWorkspace(
    user: Awaited<ReturnType<typeof seedUser>>["user"],
  ) {
    const slug = `ws-${randomUUID().slice(0, 18)}`;
    const res = await user.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "Workspace", slug }),
    });
    const body = (await res.json()) as { result: { id: string } };
    assert.strictEqual(res.status, 201, JSON.stringify(body));

    return { id: body.result.id, slug };
  }

  async function getMaxFeeds(
    user: Awaited<ReturnType<typeof seedUser>>["user"],
    slug: string,
  ) {
    const res = await user.fetch(`/api/v1/workspaces/${slug}`);
    const body = (await res.json()) as { result: { maxFeeds: number } };

    return body.result.maxFeeds;
  }

  // Runs the action and returns what it logged as a warning with Paddle IDs.
  async function collectPaddleWarnings(action: () => Promise<void>) {
    const warn = mock.method(logger, "warn", () => undefined);

    try {
      await action();

      return warn.mock.calls
        .map((call) => call.arguments[1])
        .filter((meta) => meta && "paddleCustomerId" in meta);
    } finally {
      warn.mock.restore();
    }
  }

  it("gives a new workspace the instance's limits, and it takes feeds", async () => {
    const { user } = await seedWorkspaceUser();
    const workspace = await createWorkspace(user);
    const url = `https://example.com/${generateTestId()}.xml`;
    feedApi.registerRoute("POST", "/v1/user-feeds/get-articles", {
      status: 200,
      body: {
        result: {
          requestStatus: "SUCCESS",
          articles: [],
          totalArticles: 0,
          selectedProperties: [],
          url,
          feedTitle: "Feed",
        },
      },
    });

    const res = await user.fetch("/api/v1/user-feeds", {
      method: "POST",
      body: JSON.stringify({ url, workspaceId: workspace.id }),
    });

    assert.strictEqual(res.status, 201, await res.text());
    assert.strictEqual(
      await getMaxFeeds(user, workspace.slug),
      ctx.container.config.BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS,
    );
  });

  it("lets a person make a second workspace", async () => {
    const { user } = await seedWorkspaceUser();

    await createWorkspace(user);
    await createWorkspace(user);
  });

  it("takes no limits from a stored workspace subscription", async () => {
    const { user } = await seedWorkspaceUser();
    const workspace = await createWorkspace(user);
    await ctx.container.workspaceRepository.upsertPaddleCustomer(
      workspace.id,
      buildPaddleCustomer({ subscriptionId: generateTestId() }),
    );

    assert.strictEqual(
      await getMaxFeeds(user, workspace.slug),
      ctx.container.config.BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS,
    );
  });

  it("logs a workspace's Paddle IDs, and nothing else, when it is deleted", async () => {
    const { user } = await seedWorkspaceUser();
    const workspace = await createWorkspace(user);
    const customer = buildPaddleCustomer({ subscriptionId: generateTestId() });
    await ctx.container.workspaceRepository.upsertPaddleCustomer(
      workspace.id,
      customer,
    );

    const warnings = await collectPaddleWarnings(async () => {
      const res = await user.fetch(`/api/v1/workspaces/${workspace.slug}`, {
        method: "DELETE",
      });
      assert.strictEqual(res.status, 204);
    });

    assert.deepStrictEqual(warnings, [
      {
        paddleCustomerId: customer.customerId,
        paddleSubscriptionId: customer.subscription?.id,
      },
    ]);
  });

  it("deletes an account with an active subscription, and keeps the record without its address", async () => {
    const { discordUserId, user } = await seedUser();
    const customer = buildPaddleCustomer({ subscriptionId: generateTestId() });
    await ctx.container.supporterRepository.upsertPaddleCustomer(
      discordUserId,
      customer,
    );

    const warnings = await collectPaddleWarnings(async () => {
      const res = await user.fetch("/api/v1/account/@me", {
        method: "DELETE",
        body: JSON.stringify({}),
      });
      assert.strictEqual(res.status, 204, await res.text());
    });

    assert.deepStrictEqual(warnings, [
      {
        paddleCustomerId: customer.customerId,
        paddleSubscriptionId: customer.subscription?.id,
      },
    ]);
    assert.strictEqual(
      await ctx.container.userRepository.findByDiscordId(discordUserId),
      null,
    );
    const stored = await ctx.connection
      .collection<{ _id: string; paddleCustomer?: Record<string, unknown> }>(
        "supporters",
      )
      .findOne({ _id: discordUserId });
    assert.strictEqual(stored?.paddleCustomer?.customerId, customer.customerId);
    assert.strictEqual(stored?.paddleCustomer?.email, undefined);
  });

  it("warns once at startup, and only while a Paddle setting is present", () => {
    const warn = mock.method(logger, "warn", () => undefined);

    try {
      warnAboutPaddleSettings(ctx.container.config);
      assert.strictEqual(warn.mock.callCount(), 1);

      warnAboutPaddleSettings({
        ...ctx.container.config,
        BACKEND_API_PADDLE_KEY: undefined,
        BACKEND_API_PADDLE_URL: undefined,
        BACKEND_API_PADDLE_WEBHOOK_SECRET: undefined,
      });
      assert.strictEqual(warn.mock.callCount(), 1);
    } finally {
      warn.mock.restore();
    }
  });
});
