import { mock, type Mock } from "node:test";
import type { UserFeedsServiceDeps } from "../../src/services/user-feeds/types";
import { GetArticlesResponseRequestStatus } from "../../src/services/feed-handler/types";
import type { IDiscordChannelConnection } from "../../src/repositories/interfaces/feed-connection.types";
import type { FeedConnectionDisabledCode } from "../../src/repositories/shared/enums";
import type { SessionAccessToken } from "../../src/services/discord-auth/types";
import type { LimitsScope } from "../../src/services/limits/limits-scope";
import type { FeedLimits } from "../../src/services/limits/limits.service";
import { generateTestId } from "./test-id";

export function createMockAccessToken(userId: string): SessionAccessToken {
  return {
    access_token: `token-${userId}`,
    token_type: "Bearer",
    expires_in: 604800,
    refresh_token: "mock-refresh-token",
    scope: "identify guilds",
    expiresAt: Math.floor(Date.now() / 1000) + 604800,
    discord: { id: userId },
  };
}

export interface MockFeedHandlerOptions {
  url?: string;
  articles?: Array<Record<string, unknown>>;
  feedTitle?: string;
  requestStatus?: GetArticlesResponseRequestStatus;
  getArticlesError?: Error;
  onGetArticles?: (
    input: Parameters<
      UserFeedsServiceDeps["feedHandlerService"]["getArticles"]
    >[0],
  ) => void;
  onGetDeliveryPreview?: (
    input: Parameters<
      UserFeedsServiceDeps["feedHandlerService"]["getDeliveryPreview"]
    >[0],
  ) => void;
}

export function createMockFeedHandlerService(
  options: MockFeedHandlerOptions = {},
): UserFeedsServiceDeps["feedHandlerService"] {
  return {
    getArticles: async (
      input: Parameters<
        UserFeedsServiceDeps["feedHandlerService"]["getArticles"]
      >[0],
    ) => {
      options.onGetArticles?.(input);

      if (options.getArticlesError) {
        throw options.getArticlesError;
      }
      return {
        requestStatus:
          options.requestStatus ?? GetArticlesResponseRequestStatus.Success,
        url: options.url ?? "https://example.com/feed.xml",
        articles: options.articles ?? [],
        feedTitle: options.feedTitle ?? "Test Feed",
      };
    },
    getDeliveryPreview: async (
      input: Parameters<
        UserFeedsServiceDeps["feedHandlerService"]["getDeliveryPreview"]
      >[0],
    ) => {
      options.onGetDeliveryPreview?.(input);

      return { result: {} };
    },
  } as unknown as UserFeedsServiceDeps["feedHandlerService"];
}

export function createMockFeedsService(
  bannedFeedDetails: unknown = null,
): UserFeedsServiceDeps["feedsService"] {
  return {
    getBannedFeedDetails: async () => bannedFeedDetails,
  } as unknown as UserFeedsServiceDeps["feedsService"];
}

export interface MockLimitsOptions {
  maxUserFeeds?: number;
  workspaceMaxFeeds?: number;
  maxDailyArticles?: number;
  refreshRateSeconds?: number;
  minimumRefreshRateSeconds?: number;
}

export function createMockLimitsService(
  options: MockLimitsOptions = {},
): UserFeedsServiceDeps["limitsService"] {
  const maxUserFeeds = options.maxUserFeeds ?? 5;
  const maxDailyArticles = options.maxDailyArticles ?? 100;
  const refreshRateSeconds = options.refreshRateSeconds ?? 600;
  const minimumRefreshRateSeconds =
    options.minimumRefreshRateSeconds ?? refreshRateSeconds;

  return {
    maxDailyArticles,
    refreshRateSeconds,
    minimumRefreshRateSeconds,
    getMaxUserFeeds: async () => maxUserFeeds,
    getFeedLimits: async (scope: LimitsScope): Promise<FeedLimits> => ({
      maxFeeds:
        scope.scope === "workspace"
          ? (options.workspaceMaxFeeds ?? 5)
          : maxUserFeeds,
      maxDailyArticles,
      refreshRateSeconds,
      minimumRefreshRateSeconds,
    }),
  } as unknown as UserFeedsServiceDeps["limitsService"];
}

export function createMockUsersService(
  userId?: string,
  discordUserId?: string,
  externalCredentials?: Array<{
    type: string;
    status: string;
    data: Record<string, string>;
  }>,
): UserFeedsServiceDeps["usersService"] {
  return {
    getOrCreateUserByDiscordId: async (inputDiscordUserId: string) => ({
      id: userId ?? generateTestId(),
      discordUserId: discordUserId ?? inputDiscordUserId ?? "test-user",
      externalCredentials,
    }),
    syncLookupKeys: async () => {},
  } as unknown as UserFeedsServiceDeps["usersService"];
}

export interface MockFeedFetcherServiceOptions {
  handleStatusCodeError?: Error;
}

export function createMockFeedFetcherService(
  options: MockFeedFetcherServiceOptions = {},
): UserFeedsServiceDeps["feedFetcherService"] {
  return {
    handleStatusCode: mock.fn(() => {
      if (options.handleStatusCodeError) throw options.handleStatusCodeError;
    }),
  } as unknown as UserFeedsServiceDeps["feedFetcherService"];
}

export interface MockFeedFetcherApiServiceOptions {
  requestStatus?: string;
  statusCode?: number;
  // Host suffixes the mock classifier treats as premium. The real
  // classification comes from feed-requests' matcher over HTTP; tests
  // enumerate the hosts they exercise.
  premiumHostSuffixes?: string[];
  // Thrown by the mock classifier to exercise the fail-closed gate.
  classifyUrlsError?: Error;
  // Optional canonicalizer for platform urls (mirrors the real resolve
  // response); default keeps every URL raw.
  resolvePlatformUrl?: (url: string) => string | null;
}

// The platform hosts the premium-gate tests exercise.
const DEFAULT_PREMIUM_HOST_SUFFIXES = [
  "reddit.com",
  "x.com",
  "twitter.com",
  "instagram.com",
];

export function createMockFeedFetcherApiService(
  options: MockFeedFetcherApiServiceOptions = {},
): UserFeedsServiceDeps["feedFetcherApiService"] {
  const suffixes = options.premiumHostSuffixes ?? DEFAULT_PREMIUM_HOST_SUFFIXES;
  const isPremiumUrl = (url: string) => {
    try {
      const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");

      return suffixes.some((s) => host === s || host.endsWith(`.${s}`));
    } catch {
      return false;
    }
  };

  return {
    fetchAndSave: mock.fn(async () => ({
      requestStatus: options.requestStatus ?? "SUCCESS",
      response: options.statusCode
        ? { statusCode: options.statusCode }
        : undefined,
    })),
    classifyUrls: mock.fn(async (urls: string[]) => {
      if (options.classifyUrlsError) {
        throw options.classifyUrlsError;
      }

      return urls.map(isPremiumUrl);
    }),
    resolvePlatformUrls: mock.fn(async (urls: string[]) =>
      options.resolvePlatformUrl
        ? urls.map((url) => options.resolvePlatformUrl!(url))
        : urls.map(() => null),
    ),
  } as unknown as UserFeedsServiceDeps["feedFetcherApiService"];
}

export interface MockDiscordChannelConnectionOptions {
  disabledCode?: FeedConnectionDisabledCode;
  details?: {
    webhook?: {
      id: string;
      guildId: string;
      token: string;
      isApplicationOwned?: boolean;
    };
  };
}

export function createMockDiscordChannelConnection(
  options: MockDiscordChannelConnectionOptions = {},
): Partial<IDiscordChannelConnection> {
  const id = generateTestId();
  return {
    id,
    name: `Connection ${id}`,
    disabledCode: options.disabledCode,
    details: {
      embeds: [],
      formatter: {},
      ...options.details,
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  } as Partial<IDiscordChannelConnection>;
}

export interface MockFeedConnectionsDiscordChannelsServiceOptions {
  cloneConnectionIds?: string[];
}

export interface MockFeedConnectionsDiscordChannelsService {
  deleteConnection: Mock<() => Promise<void>>;
  createDiscordChannelConnection: Mock<
    () => Promise<IDiscordChannelConnection>
  >;
  updateDiscordChannelConnection: Mock<
    () => Promise<IDiscordChannelConnection>
  >;
  cloneConnection: Mock<() => Promise<{ ids: string[] }>>;
  copySettings: Mock<() => Promise<void>>;
}

export function createMockFeedConnectionsDiscordChannelsService(
  options: MockFeedConnectionsDiscordChannelsServiceOptions = {},
): MockFeedConnectionsDiscordChannelsService {
  return {
    deleteConnection: mock.fn(async () => {}),
    createDiscordChannelConnection: mock.fn(
      async () => ({}) as IDiscordChannelConnection,
    ),
    updateDiscordChannelConnection: mock.fn(
      async () => ({}) as IDiscordChannelConnection,
    ),
    cloneConnection: mock.fn(async () => ({
      ids: options.cloneConnectionIds ?? [generateTestId()],
    })),
    copySettings: mock.fn(async () => {}),
  };
}
