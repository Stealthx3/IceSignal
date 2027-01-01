import { describe, it } from "node:test";
import assert from "node:assert";
import { createDiscordUsersHarness } from "../helpers/discord-users.harness";
import { MANAGE_CHANNEL } from "../../src/shared/constants/permissions";

describe("DiscordUsersService", { concurrency: true }, () => {
  const harness = createDiscordUsersHarness();

  describe("getBot", { concurrency: true }, () => {
    it("returns the bot with avatar URL", async () => {
      const getBotResponse = {
        username: "bot",
        id: "bot-id",
        avatar: "bot-avatar",
      };
      const ctx = harness.createContext({
        discordApiService: {
          getBot: () => Promise.resolve(getBotResponse),
        },
      });

      const bot = await ctx.service.getBot();

      assert.deepStrictEqual(bot, {
        username: getBotResponse.username,
        id: getBotResponse.id,
        avatar: `https://cdn.discordapp.com/avatars/${getBotResponse.id}/${getBotResponse.avatar}.png`,
      });
    });

    it("returns null for avatar if bot has no avatar", async () => {
      const getBotResponse = {
        username: "bot",
        id: "bot-id",
        avatar: null,
      };
      const ctx = harness.createContext({
        discordApiService: {
          getBot: () => Promise.resolve(getBotResponse),
        },
      });

      const bot = await ctx.service.getBot();

      assert.deepStrictEqual(bot, {
        username: getBotResponse.username,
        id: getBotResponse.id,
        avatar: null,
      });
    });
  });

  describe("getUserById", { concurrency: true }, () => {
    it("returns user with static avatar URL (png) for non-animated avatar", async () => {
      const userResponse = {
        id: "user-123",
        username: "testuser",
        discriminator: "0001",
        avatar: "abc123",
      };
      const ctx = harness.createContext({
        discordApiService: {
          executeBotRequest: () => Promise.resolve(userResponse),
        },
      });

      const user = await ctx.service.getUserById("user-123");

      assert.strictEqual(
        ctx.discordApiService.executeBotRequest.mock.calls[0]?.arguments[0],
        "/users/user-123",
      );
      assert.deepStrictEqual(user, {
        id: userResponse.id,
        username: userResponse.username,
        discriminator: userResponse.discriminator,
        avatar: `https://cdn.discordapp.com/avatars/${userResponse.id}/${userResponse.avatar}.png`,
      });
    });

    it("returns user with animated avatar URL (gif) for animated avatar", async () => {
      const userResponse = {
        id: "user-456",
        username: "animateduser",
        discriminator: "1234",
        avatar: "a_def789",
      };
      const ctx = harness.createContext({
        discordApiService: {
          executeBotRequest: () => Promise.resolve(userResponse),
        },
      });

      const user = await ctx.service.getUserById("user-456");

      assert.deepStrictEqual(user, {
        id: userResponse.id,
        username: userResponse.username,
        discriminator: userResponse.discriminator,
        avatar: `https://cdn.discordapp.com/avatars/${userResponse.id}/${userResponse.avatar}.gif`,
      });
    });

    it("returns null avatar when user has no avatar", async () => {
      const userResponse = {
        id: "user-789",
        username: "noavataruser",
        discriminator: "5678",
        avatar: null,
      };
      const ctx = harness.createContext({
        discordApiService: {
          executeBotRequest: () => Promise.resolve(userResponse),
        },
      });

      const user = await ctx.service.getUserById("user-789");

      assert.deepStrictEqual(user, {
        id: userResponse.id,
        username: userResponse.username,
        discriminator: userResponse.discriminator,
        avatar: null,
      });
    });
  });

  describe("getGuilds", { concurrency: true }, () => {
    it("calls the correct api endpoint", async () => {
      const accessToken = "abc";
      const ctx = harness.createContext();

      await ctx.service.getGuilds(accessToken);

      assert.strictEqual(
        ctx.discordApiService.executeBearerRequest.mock.calls.length,
        1,
      );
      assert.strictEqual(
        ctx.discordApiService.executeBearerRequest.mock.calls[0]?.arguments[0],
        accessToken,
      );
      assert.strictEqual(
        ctx.discordApiService.executeBearerRequest.mock.calls[0]?.arguments[1],
        "/users/@me/guilds",
      );
    });

    it("returns the icon urls", async () => {
      const accessToken = "abc";
      const guilds = [
        {
          id: "guild_id",
          name: "test",
          icon: "icon_hash",
          owner: true,
          permissions: "123",
        },
      ];
      const ctx = harness.createContext({
        discordApiService: {
          executeBearerRequest: () => Promise.resolve(guilds),
        },
      });

      const result = await ctx.service.getGuilds(accessToken);

      assert.strictEqual(result.length, 1);
      assert.strictEqual(
        result[0]?.iconUrl,
        `https://cdn.discordapp.com/icons/${guilds[0]?.id}/${guilds[0]?.icon}.png?size=128`,
      );
    });

    it("returns the instance's feed limit for every server", async () => {
      const accessToken = "abc";
      const guilds = [
        {
          id: "guild_id",
          name: "test",
          icon: "icon_hash",
          owner: true,
          permissions: "123",
        },
        {
          id: "guild_id_2",
          name: "test2",
          icon: "icon_hash2",
          owner: true,
          permissions: "123",
        },
      ];
      const ctx = harness.createContext({
        discordApiService: {
          executeBearerRequest: () => Promise.resolve(guilds),
        },
        config: { BACKEND_API_DEFAULT_MAX_FEEDS: 20 },
      });

      const result = await ctx.service.getGuilds(accessToken);

      assert.strictEqual(result.length, 2);
      assert.deepStrictEqual(result[0]?.benefits, {
        maxFeeds: 20,
        webhooks: true,
      });
      assert.deepStrictEqual(result[1]?.benefits, {
        maxFeeds: 20,
        webhooks: true,
      });
    });

    it("excludes guilds with no permissions", async () => {
      const accessToken = "abc";
      const guilds = [
        {
          id: "guild_id",
          name: "test",
          icon: "icon_hash",
          owner: false,
          permissions: "0",
        },
      ];
      const ctx = harness.createContext({
        discordApiService: {
          executeBearerRequest: () => Promise.resolve(guilds),
        },
      });

      const result = await ctx.service.getGuilds(accessToken);

      assert.strictEqual(result.length, 0);
    });

    it("includes guilds with manage channel permissions", async () => {
      const accessToken = "abc";
      const guilds = [
        {
          id: "guild_id",
          name: "test",
          icon: "icon_hash",
          owner: false,
          permissions: MANAGE_CHANNEL.toString(),
        },
      ];
      const ctx = harness.createContext({
        discordApiService: {
          executeBearerRequest: () => Promise.resolve(guilds),
        },
      });

      const result = await ctx.service.getGuilds(accessToken);

      assert.strictEqual(result.length, 1);
    });
  });

  describe("getUser", { concurrency: true }, () => {
    it("calls the correct api endpoint", async () => {
      const accessToken = "abc";
      const ctx = harness.createContext({
        discordApiService: {
          executeBearerRequest: () =>
            Promise.resolve({ id: "user_id", username: "test", avatar: null }),
        },
      });

      await ctx.service.getUser(accessToken);

      assert.strictEqual(
        ctx.discordApiService.executeBearerRequest.mock.calls.length,
        1,
      );
      assert.strictEqual(
        ctx.discordApiService.executeBearerRequest.mock.calls[0]?.arguments[0],
        accessToken,
      );
      assert.strictEqual(
        ctx.discordApiService.executeBearerRequest.mock.calls[0]?.arguments[1],
        "/users/@me",
      );
    });

    it("returns the user with their limits", async () => {
      const accessToken = "abc";
      const user = {
        id: "user_id",
        username: "test",
        discriminator: "0",
        avatar: "icon_hash",
      };
      const ctx = harness.createContext({
        discordApiService: {
          executeBearerRequest: () => Promise.resolve(user),
        },
        config: { BACKEND_API_DEFAULT_MAX_FEEDS: 10 },
        limits: { maxUserFeeds: 15, maxDailyArticles: 200 },
      });

      const result = await ctx.service.getUser(accessToken);

      assert.strictEqual(result.id, user.id);
      assert.strictEqual(result.username, user.username);
      assert.strictEqual(result.avatar, user.avatar);
      assert.strictEqual(
        result.avatarUrl,
        `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`,
      );
      assert.strictEqual(result.maxFeeds, 10);
      assert.strictEqual(result.maxUserFeeds, 15);
      assert.strictEqual(result.maxDailyArticles, 200);
    });
  });
});
