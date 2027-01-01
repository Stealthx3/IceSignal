import { mock, type Mock } from "node:test";
import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { UserFeedMongooseRepository } from "../../src/repositories/mongoose/user-feed.mongoose.repository";
import { UserMongooseRepository } from "../../src/repositories/mongoose/user.mongoose.repository";
import { WorkspaceMongooseRepository } from "../../src/repositories/mongoose/workspace.mongoose.repository";
import type { IUserFeed } from "../../src/repositories/interfaces/user-feed.types";
import { UserExternalCredentialType } from "../../src/repositories/shared/enums";
import {
  ScheduleHandlerService,
  type ScheduleHandlerServiceDeps,
} from "../../src/services/schedule-handler/schedule-handler.service";
import {
  createServiceTestContext,
  type ServiceTestContext,
} from "./test-context";
import { createMockLimitsService, type MockLimitsOptions } from "./mock-factories";
import { generateTestId } from "./test-id";
import { encrypt } from "../../src/utils/encrypt";

const DEFAULT_REFRESH_RATE_MINUTES = 10;
const DEFAULT_REFRESH_RATE_SECONDS = DEFAULT_REFRESH_RATE_MINUTES * 60;
const DEFAULT_MAX_DAILY_ARTICLES = 100;

export function generateEncryptionKey(): string {
  return randomBytes(32).toString("hex");
}

export interface MockMessageBrokerService {
  publishUrlFetchBatch: Mock<
    (data: { rateSeconds: number; data: unknown[] }) => Promise<void>
  >;
}

export interface MockUsersService {
  syncLookupKeys: Mock<() => Promise<void>>;
}

export interface ScheduleHandlerContextOptions {
  limits?: MockLimitsOptions;
  encryptionKey?: string;
  /** BACKEND_API_ENABLE_REDDIT_ACCOUNTS; on unless a test turns it off. */
  redditAccounts?: boolean;
  // Overrides the service clock; defaults to 0 (epoch) for determinism.
  now?: () => number;
}

export interface CreateFeedWithConnectionInput {
  discordUserId?: string;
  workspaceId?: string;
  url?: string;
  title?: string;
  refreshRateSeconds?: number;
  userRefreshRateSeconds?: number;
  feedRequestLookupKey?: string;
  slotOffsetMs?: number;
  disabledCode?: string;
  debug?: boolean;
}

export interface ScheduleHandlerContext {
  discordUserId: string;
  encryptionKey?: string;
  service: ScheduleHandlerService;
  userFeedRepository: UserFeedMongooseRepository;
  userRepository: UserMongooseRepository;
  workspaceRepository: WorkspaceMongooseRepository;
  messageBrokerService: MockMessageBrokerService;
  usersService: MockUsersService;
  generateId(): string;
  createFeed(overrides?: {
    title?: string;
    url?: string;
    refreshRateSeconds?: number;
    userRefreshRateSeconds?: number;
    isMeteredPlatformFeed?: boolean;
    feedRequestLookupKey?: string;
    slotOffsetMs?: number;
  }): Promise<IUserFeed>;
  createFeedForUser(
    discordUserId: string,
    overrides?: {
      title?: string;
      url?: string;
      refreshRateSeconds?: number;
      userRefreshRateSeconds?: number;
      isMeteredPlatformFeed?: boolean;
      feedRequestLookupKey?: string;
      slotOffsetMs?: number;
    },
  ): Promise<IUserFeed>;
  createFeedWithConnection(
    input?: CreateFeedWithConnectionInput,
  ): Promise<IUserFeed>;
  createUserWithRedditCredentials(
    discordUserId: string,
    accessToken: string,
  ): Promise<void>;
  createWorkspace(): Promise<string>;
  setWorkspaceRedditCredentials(
    workspaceId: string,
    accessToken: string,
  ): Promise<void>;
  setFields(id: string, fields: Record<string, unknown>): Promise<void>;
  findById(id: string): Promise<IUserFeed | null>;
}

export interface ScheduleHandlerHarness {
  setup(): Promise<void>;
  teardown(): Promise<void>;
  createContext(
    options?: ScheduleHandlerContextOptions,
  ): ScheduleHandlerContext;
}

function createMockUsersService(): MockUsersService {
  return {
    syncLookupKeys: mock.fn(async () => {}),
  };
}

function createMockMessageBrokerService(): MockMessageBrokerService {
  return {
    publishUrlFetchBatch: mock.fn(async () => {}),
  };
}

export function createScheduleHandlerHarness(): ScheduleHandlerHarness {
  let testContext: ServiceTestContext;
  let userFeedRepository: UserFeedMongooseRepository;
  let userRepository: UserMongooseRepository;
  let workspaceRepository: WorkspaceMongooseRepository;

  return {
    async setup() {
      testContext = await createServiceTestContext();
      userFeedRepository = new UserFeedMongooseRepository(
        testContext.connection,
      );
      userRepository = new UserMongooseRepository(testContext.connection);
      workspaceRepository = new WorkspaceMongooseRepository(
        testContext.connection,
      );
    },

    async teardown() {
      await testContext.teardown();
    },

    createContext(
      options: ScheduleHandlerContextOptions = {},
    ): ScheduleHandlerContext {
      const discordUserId = generateTestId();
      const messageBrokerService = createMockMessageBrokerService();
      const usersService = createMockUsersService();
      const encryptionKey = options.encryptionKey;

      const serviceDeps: ScheduleHandlerServiceDeps = {
        config: {
          BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES:
            DEFAULT_REFRESH_RATE_MINUTES,
          BACKEND_API_PREMIUM_FEEDS_MIN_REFRESH_RATE_SECONDS: 3600,
          BACKEND_API_ENCRYPTION_KEY_HEX: encryptionKey,
          BACKEND_API_ENABLE_REDDIT_ACCOUNTS: options.redditAccounts ?? true,
        } as unknown as ScheduleHandlerServiceDeps["config"],
        limitsService: createMockLimitsService({
          refreshRateSeconds: DEFAULT_REFRESH_RATE_SECONDS,
          maxDailyArticles: DEFAULT_MAX_DAILY_ARTICLES,
          ...options.limits,
        }),
        usersService:
          usersService as unknown as ScheduleHandlerServiceDeps["usersService"],
        userFeedRepository,
        messageBrokerService:
          messageBrokerService as unknown as ScheduleHandlerServiceDeps["messageBrokerService"],
        now: options.now ?? (() => 0),
      };

      const service = new ScheduleHandlerService(serviceDeps);

      return {
        discordUserId,
        encryptionKey,
        service,
        userFeedRepository,
        userRepository,
        workspaceRepository,
        messageBrokerService,
        usersService,
        generateId: generateTestId,

        async createFeed(overrides = {}) {
          return userFeedRepository.create({
            title: overrides.title ?? "Test Feed",
            url: overrides.url ?? `https://example.com/${generateTestId()}.xml`,
            user: { id: generateTestId(), discordUserId },
            refreshRateSeconds:
              overrides.refreshRateSeconds ?? DEFAULT_REFRESH_RATE_SECONDS,
            userRefreshRateSeconds: overrides.userRefreshRateSeconds,
            isMeteredPlatformFeed: overrides.isMeteredPlatformFeed,
            feedRequestLookupKey: overrides.feedRequestLookupKey,
            slotOffsetMs: overrides.slotOffsetMs ?? 0,
          });
        },

        async createFeedForUser(feedDiscordUserId, overrides = {}) {
          return userFeedRepository.create({
            title: overrides.title ?? "Test Feed",
            url: overrides.url ?? `https://example.com/${generateTestId()}.xml`,
            user: { id: generateTestId(), discordUserId: feedDiscordUserId },
            refreshRateSeconds:
              overrides.refreshRateSeconds ?? DEFAULT_REFRESH_RATE_SECONDS,
            userRefreshRateSeconds: overrides.userRefreshRateSeconds,
            isMeteredPlatformFeed: overrides.isMeteredPlatformFeed,
            feedRequestLookupKey: overrides.feedRequestLookupKey,
            slotOffsetMs: overrides.slotOffsetMs ?? 0,
          });
        },

        async createFeedWithConnection(
          input: CreateFeedWithConnectionInput = {},
        ) {
          const feedDiscordUserId = input.discordUserId ?? discordUserId;

          const feed = await userFeedRepository.create({
            title: input.title ?? "Test Feed",
            url: input.url ?? `https://example.com/${generateTestId()}.xml`,
            user: { id: generateTestId(), discordUserId: feedDiscordUserId },
            workspaceId: input.workspaceId,
            refreshRateSeconds:
              input.refreshRateSeconds ?? DEFAULT_REFRESH_RATE_SECONDS,
            userRefreshRateSeconds: input.userRefreshRateSeconds,
            feedRequestLookupKey: input.feedRequestLookupKey,
            slotOffsetMs: input.slotOffsetMs ?? 0,
          });

          const updateFields: Record<string, unknown> = {
            "connections.discordChannels": [
              {
                id: generateTestId(),
                name: "Test Channel",
                details: { embeds: [], formatter: {} },
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ],
          };

          if (input.debug !== undefined) {
            updateFields.debug = input.debug;
          }

          await userFeedRepository.updateById(feed.id, {
            $set: updateFields,
          });

          const updatedFeed = await userFeedRepository.findById(feed.id);
          if (!updatedFeed) {
            throw new Error("Feed not found after update");
          }

          return updatedFeed;
        },

        async createUserWithRedditCredentials(
          userDiscordUserId: string,
          accessToken: string,
        ) {
          if (!encryptionKey) {
            throw new Error(
              "encryptionKey must be set in context options to create users with credentials",
            );
          }
          const user = await userRepository.create({
            discordUserId: userDiscordUserId,
          });
          const encryptedToken = encrypt(accessToken, encryptionKey);
          await userRepository.setExternalCredential(user.id, {
            type: UserExternalCredentialType.Reddit,
            data: { accessToken: encryptedToken },
          });
        },

        async createWorkspace() {
          const workspace = await workspaceRepository.createWorkspaceWithOwner({
            name: `Test Workspace ${generateTestId()}`,
            slug: `test-workspace-${generateTestId()}`,
            ownerUserId: new Types.ObjectId().toString(),
          });

          return workspace.id;
        },

        async setWorkspaceRedditCredentials(workspaceId, accessToken) {
          if (!encryptionKey) {
            throw new Error(
              "encryptionKey must be set in context options to create workspaces with credentials",
            );
          }
          const encryptedToken = encrypt(accessToken, encryptionKey);
          await workspaceRepository.setExternalCredential(workspaceId, {
            type: UserExternalCredentialType.Reddit,
            data: { accessToken: encryptedToken },
            connectedByUserId: new Types.ObjectId().toString(),
          });
        },

        async setFields(id, fields) {
          await userFeedRepository.updateById(id, { $set: fields });
        },

        async findById(id) {
          return userFeedRepository.findById(id);
        },
      };
    },
  };
}
