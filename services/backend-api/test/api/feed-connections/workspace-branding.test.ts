import { after, before, describe, it } from "node:test";
import assert from "node:assert";
import {
  createAppTestContext,
  type AppTestContext,
} from "../../helpers/test-context";
import { generateSnowflake, generateTestId } from "../../helpers/test-id";

describe("workspace connection branding", () => {
  let ctx: AppTestContext;

  before(async () => {
    ctx = await createAppTestContext();
  });

  after(async () => {
    await ctx.teardown();
  });

  it("lets every workspace send with its own name and picture", async () => {
    const discordUserId = generateSnowflake();
    const requester = await ctx.asUser(discordUserId);
    const user =
      await ctx.container.usersService.getOrCreateUserByDiscordId(
        discordUserId,
      );
    const workspace =
      await ctx.container.workspaceRepository.createWorkspaceWithOwner({
        name: "Branding workspace",
        slug: `branding-${generateTestId()}`,
        ownerUserId: user.id,
      });

    const guildId = generateSnowflake();
    const channelId = generateSnowflake();
    const webhookId = generateSnowflake();
    ctx.discordMockServer.registerRoute("GET", `/channels/${channelId}`, {
      status: 200,
      body: { id: channelId, guild_id: guildId, type: 0 },
    });
    ctx.discordMockServer.registerRouteForToken(
      "GET",
      "/users/@me/guilds",
      requester.accessToken.access_token,
      {
        status: 200,
        body: [
          {
            id: guildId,
            name: "Test Server",
            owner: false,
            permissions: "16",
          },
        ],
      },
    );
    ctx.discordMockServer.registerRoute(
      "GET",
      `/channels/${channelId}/webhooks`,
      {
        status: 200,
        body: [
          {
            id: webhookId,
            token: "token",
            type: 1,
            application_id: "test-client-id",
            channel_id: channelId,
          },
        ],
      },
    );
    const feed = await ctx.container.userFeedRepository.create({
      title: "Workspace feed",
      url: `https://example.com/${generateTestId()}.xml`,
      user: { id: user.id, discordUserId },
      workspaceId: workspace.id,
      connections: {
        discordChannels: [
          {
            id: generateTestId(),
            name: "Connection",
            details: {
              webhook: {
                id: webhookId,
                token: "token",
                guildId,
                isApplicationOwned: true,
              },
              embeds: [],
              formatter: {},
            },
          },
        ],
      },
    });
    const connectionId = feed.connections.discordChannels[0]!.id;
    const response = await requester.fetch(
      `/api/v1/user-feeds/${feed.id}/connections/discord-channels/${connectionId}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          applicationWebhook: {
            channelId,
            name: "Custom name",
            iconUrl: "https://example.com/avatar.png",
          },
        }),
      },
    );
    const responseBody = await response.json();
    assert.strictEqual(response.status, 200, JSON.stringify(responseBody));

    const updated = await ctx.container.userFeedRepository.findById(feed.id);
    const webhook = updated?.connections.discordChannels[0]?.details.webhook;
    assert.strictEqual(webhook?.name, "Custom name");
    assert.strictEqual(webhook?.iconUrl, "https://example.com/avatar.png");
  });
});
