import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import {
  createAppTestContext,
  type AppTestContext,
} from "../../helpers/test-context";
import { generateTestId } from "../../helpers/test-id";
import { buildPaddleCustomer } from "../../helpers/paddle-fixtures";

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

describe("Workspace deletion", { concurrency: true }, () => {
  let ctx: AppTestContext;

  before(async () => {
    ctx = await createAppTestContext({
      configOverrides: {
        BACKEND_API_ENABLE_SUPPORTERS: true,
        BACKEND_API_PADDLE_URL: "http://localhost:1",
        BACKEND_API_PADDLE_KEY: "test-paddle-key",
      },
    });
  });

  after(async () => {
    await ctx.teardown();
  });

  async function createWorkspaceAsUser(discordUserId: string) {
    const user = await ctx.asUser(discordUserId);
    const slug = `ws-${randomUUID().slice(0, 18)}`;
    const res = await user.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "Doomed Workspace", slug }),
    });
    assert.strictEqual(res.status, 201);
    const created = (await res.json()) as { result: { id: string } };
    return { user, workspaceId: created.result.id, slug };
  }

  it("deletes a workspace that still has a stored subscription record", async () => {
    const discordUserId = randomUUID();
    await seedWorkspaceUser(ctx, discordUserId);
    const { user, workspaceId, slug } =
      await createWorkspaceAsUser(discordUserId);

    await ctx.container.workspaceRepository.upsertPaddleCustomer(
      workspaceId,
      buildPaddleCustomer({ subscriptionId: generateTestId() }),
    );

    const res = await user.fetch(`/api/v1/workspaces/${slug}`, {
      method: "DELETE",
    });
    assert.strictEqual(res.status, 204);

    const readRes = await user.fetch(`/api/v1/workspaces/${slug}`);
    assert.strictEqual(readRes.status, 404);
  });

  it("deletes a workspace, its memberships, and its feeds", async () => {
    const discordUserId = randomUUID();
    const userId = await seedWorkspaceUser(ctx, discordUserId);
    const { user, workspaceId, slug } =
      await createWorkspaceAsUser(discordUserId);

    for (let i = 0; i < 2; i++) {
      await ctx.container.userFeedRepository.create({
        title: `Workspace Feed ${i}`,
        url: `https://example.com/${generateTestId()}.xml`,
        user: { id: userId, discordUserId },
        workspaceId,
      });
    }

    const res = await user.fetch(`/api/v1/workspaces/${slug}`, {
      method: "DELETE",
    });
    assert.strictEqual(res.status, 204);

    const readRes = await user.fetch(`/api/v1/workspaces/${slug}`);
    assert.strictEqual(readRes.status, 404);

    const remainingFeeds = await ctx.connection
      .collection("userfeeds")
      .countDocuments({ workspaceId: new Types.ObjectId(workspaceId) });
    assert.strictEqual(remainingFeeds, 0, "workspace feeds must be deleted");

    const remainingMemberships = await ctx.connection
      .collection("workspacememberships")
      .countDocuments({ workspaceId: new Types.ObjectId(workspaceId) });
    assert.strictEqual(remainingMemberships, 0);
  });

  it("remains owner-only: admins get 403, non-members 404", async () => {
    const ownerDiscordId = randomUUID();
    await seedWorkspaceUser(ctx, ownerDiscordId);
    const { workspaceId, slug } = await createWorkspaceAsUser(ownerDiscordId);

    const adminDiscordId = randomUUID();
    const adminUserId = await seedWorkspaceUser(ctx, adminDiscordId);
    await ctx.connection.collection("workspacememberships").insertOne({
      workspaceId: new Types.ObjectId(workspaceId),
      userId: new Types.ObjectId(adminUserId),
      role: "admin",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const admin = await ctx.asUser(adminDiscordId);

    const adminRes = await admin.fetch(`/api/v1/workspaces/${slug}`, {
      method: "DELETE",
    });
    assert.strictEqual(adminRes.status, 403);

    const outsiderDiscordId = randomUUID();
    await seedWorkspaceUser(ctx, outsiderDiscordId);
    const outsider = await ctx.asUser(outsiderDiscordId);

    const outsiderRes = await outsider.fetch(`/api/v1/workspaces/${slug}`, {
      method: "DELETE",
    });
    assert.strictEqual(outsiderRes.status, 404);

    // The workspace is untouched.
    const owner = await ctx.asUser(ownerDiscordId);
    const readRes = await owner.fetch(`/api/v1/workspaces/${slug}`);
    assert.strictEqual(readRes.status, 200);
  });
});
