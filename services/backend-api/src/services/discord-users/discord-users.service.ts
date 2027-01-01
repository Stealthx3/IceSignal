import type { Config } from "../../config";
import type { DiscordApiService } from "../discord-api/discord-api.service";
import type { LimitsService } from "../limits/limits.service";
import type {
  DiscordBotUser,
  DiscordUser,
  DiscordUserFormatted,
  PartialUserGuild,
  PartialUserGuildFormatted,
  GetGuildsOptions,
} from "./types";
import { MANAGE_CHANNEL } from "../../shared/constants/permissions";

export interface DiscordUsersServiceDeps {
  config: Config;
  discordApiService: DiscordApiService;
  limitsService: LimitsService;
}

export class DiscordUsersService {
  private readonly BASE_ENDPOINT = "/users";

  constructor(private readonly deps: DiscordUsersServiceDeps) {}

  async getBot(): Promise<DiscordBotUser> {
    const bot = await this.deps.discordApiService.getBot();
    let avatarUrl: string | null = null;

    if (bot.avatar) {
      avatarUrl = `https://cdn.discordapp.com/avatars/${bot.id}/${bot.avatar}.png`;
    }

    return {
      username: bot.username,
      id: bot.id,
      avatar: avatarUrl,
    };
  }

  async getUserById(userId: string): Promise<DiscordUser> {
    const url = `${this.BASE_ENDPOINT}/${userId}`;
    const user =
      await this.deps.discordApiService.executeBotRequest<DiscordUser>(url, {
        method: "GET",
      });

    let avatarUrl: string | null = null;

    if (user.avatar) {
      const extension = user.avatar.startsWith("a_") ? ".gif" : ".png";
      avatarUrl = `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}${extension}`;
    }

    return {
      username: user.username,
      id: user.id,
      avatar: avatarUrl,
      discriminator: user.discriminator,
    };
  }

  async getGuilds(
    accessToken: string,
    options?: GetGuildsOptions,
  ): Promise<PartialUserGuildFormatted[]> {
    const iconSize = options?.guildIconSize || "128";
    const iconFormat = options?.guildIconFormat || "png";
    const endpoint = `${this.BASE_ENDPOINT}/@me/guilds`;

    const guilds = await this.deps.discordApiService.executeBearerRequest<
      PartialUserGuild[]
    >(accessToken, endpoint);

    const guildsWithPermission = guilds.filter(
      (guild) =>
        guild.owner ||
        (BigInt(guild.permissions) & MANAGE_CHANNEL) === MANAGE_CHANNEL,
    );

    return guildsWithPermission.map((guild) => ({
      ...guild,
      iconUrl:
        `https://cdn.discordapp.com/icons` +
        `/${guild.id}/${guild.icon}.${iconFormat}?size=${iconSize}`,
      benefits: {
        maxFeeds: this.deps.config.BACKEND_API_DEFAULT_MAX_FEEDS,
        webhooks: true,
      },
    }));
  }

  async getUser(accessToken: string): Promise<DiscordUserFormatted> {
    const endpoint = `${this.BASE_ENDPOINT}/@me`;

    const user =
      await this.deps.discordApiService.executeBearerRequest<DiscordUser>(
        accessToken,
        endpoint,
      );

    const limits = await this.deps.limitsService.getFeedLimits({
      scope: "personal",
      discordUserId: user.id,
    });

    const toReturn: DiscordUserFormatted = {
      id: user.id,
      discriminator: user.discriminator,
      username: user.username,
      avatar: user.avatar,
      maxFeeds: this.deps.config.BACKEND_API_DEFAULT_MAX_FEEDS,
      maxUserFeeds: limits.maxFeeds,
      maxDailyArticles: limits.maxDailyArticles,
    };

    if (user.avatar) {
      toReturn.avatarUrl = `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`;
    }

    return toReturn;
  }
}
