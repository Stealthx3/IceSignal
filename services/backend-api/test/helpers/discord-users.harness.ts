import { mock } from "node:test";
import { DiscordUsersService } from "../../src/services/discord-users/discord-users.service";
import type { Config } from "../../src/config";
import type { DiscordApiService } from "../../src/services/discord-api/discord-api.service";
import { createMockLimitsService, type MockLimitsOptions } from "./mock-factories";
import { generateTestId } from "./test-id";

const DEFAULT_CONFIG = { BACKEND_API_DEFAULT_MAX_FEEDS: 5 } as Config;

export interface DiscordApiServiceMockOptions {
  executeBearerRequest?: () => Promise<unknown>;
  getBot?: () => Promise<unknown>;
  executeBotRequest?: () => Promise<unknown>;
}

export interface DiscordUsersContextOptions {
  config?: Partial<Config>;
  discordApiService?: DiscordApiServiceMockOptions;
  limits?: MockLimitsOptions;
}

export interface MockDiscordApiService {
  executeBearerRequest: ReturnType<typeof mock.fn>;
  getBot: ReturnType<typeof mock.fn>;
  executeBotRequest: ReturnType<typeof mock.fn>;
}

export interface DiscordUsersContext {
  service: DiscordUsersService;
  discordApiService: MockDiscordApiService;
  generateId(): string;
}

export interface DiscordUsersHarness {
  createContext(options?: DiscordUsersContextOptions): DiscordUsersContext;
}

export function createDiscordUsersHarness(): DiscordUsersHarness {
  return {
    createContext(
      options: DiscordUsersContextOptions = {},
    ): DiscordUsersContext {
      const config = { ...DEFAULT_CONFIG, ...options.config } as Config;

      const discordApiService: MockDiscordApiService = {
        executeBearerRequest: mock.fn(
          options.discordApiService?.executeBearerRequest ??
            (() => Promise.resolve([])),
        ),
        getBot: mock.fn(
          options.discordApiService?.getBot ?? (() => Promise.resolve({})),
        ),
        executeBotRequest: mock.fn(
          options.discordApiService?.executeBotRequest ??
            (() => Promise.resolve({})),
        ),
      };

      const service = new DiscordUsersService({
        config,
        discordApiService: discordApiService as unknown as DiscordApiService,
        limitsService: createMockLimitsService(options.limits),
      });

      return {
        service,
        discordApiService,
        generateId: generateTestId,
      };
    },
  };
}
