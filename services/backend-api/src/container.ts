import type { Connection as MongoConnection } from "mongoose";
import type { Connection as RabbitConnection } from "rabbitmq-client";
import type { Config } from "./config";
import { createAuthService, type AuthService } from "./infra/auth";
import { createPublisher } from "./infra/rabbitmq";
import type { IMongoMigrationRepository } from "./repositories/interfaces/mongo-migration.types";
import type { IFailRecordRepository } from "./repositories/interfaces/fail-record.types";
import type { IBannedFeedRepository } from "./repositories/interfaces/banned-feed.types";
import type { IFeedScheduleRepository } from "./repositories/interfaces/feed-schedule.types";
import type { IDiscordServerProfileRepository } from "./repositories/interfaces/discord-server-profile.types";
import type { IUserFeedLimitOverrideRepository } from "./repositories/interfaces/user-feed-limit-override.types";
import type { INotificationDeliveryAttemptRepository } from "./repositories/interfaces/notification-delivery-attempt.types";
import type { IFeedSubscriberRepository } from "./repositories/interfaces/feed-subscriber.types";
import type { IFeedRepository } from "./repositories/interfaces/feed.types";
import type { IFeedFilteredFormatRepository } from "./repositories/interfaces/feed-filtered-format.types";
import type { IUserFeedRepository } from "./repositories/interfaces/user-feed.types";
import type { ICuratedFeedRepository } from "./repositories/interfaces/curated-feed.types";
import type { ICuratedCategoryRepository } from "./repositories/interfaces/curated-category.types";
import type { IDiscoverySearchEventRepository } from "./repositories/interfaces/discovery-search-event.types";
import { MongoMigrationMongooseRepository } from "./repositories/mongoose/mongo-migration.mongoose.repository";
import { FailRecordMongooseRepository } from "./repositories/mongoose/fail-record.mongoose.repository";
import { BannedFeedMongooseRepository } from "./repositories/mongoose/banned-feed.mongoose.repository";
import { FeedScheduleMongooseRepository } from "./repositories/mongoose/feed-schedule.mongoose.repository";
import { DiscordServerProfileMongooseRepository } from "./repositories/mongoose/discord-server-profile.mongoose.repository";
import { UserFeedLimitOverrideMongooseRepository } from "./repositories/mongoose/user-feed-limit-override.mongoose.repository";
import { BillingRecordsMongooseRepository } from "./repositories/mongoose/billing-records.mongoose.repository";
import { NotificationDeliveryAttemptMongooseRepository } from "./repositories/mongoose/notification-delivery-attempt.mongoose.repository";
import { FeedSubscriberMongooseRepository } from "./repositories/mongoose/feed-subscriber.mongoose.repository";
import { UserMongooseRepository } from "./repositories/mongoose/user.mongoose.repository";
import { WorkspaceMongooseRepository } from "./repositories/mongoose/workspace.mongoose.repository";
import { EmailVerificationMongooseRepository } from "./repositories/mongoose/email-verification.mongoose.repository";
import { FeedMongooseRepository } from "./repositories/mongoose/feed.mongoose.repository";
import { FeedFilteredFormatMongooseRepository } from "./repositories/mongoose/feed-filtered-format.mongoose.repository";
import { UserFeedMongooseRepository } from "./repositories/mongoose/user-feed.mongoose.repository";
import { CuratedFeedMongooseRepository } from "./repositories/mongoose/curated-feed.mongoose.repository";
import { CuratedCategoryMongooseRepository } from "./repositories/mongoose/curated-category.mongoose.repository";
import { DiscoverySearchEventMongooseRepository } from "./repositories/mongoose/discovery-search-event.mongoose.repository";
import { DiscordApiService } from "./services/discord-api/discord-api.service";
import { DiscordAuthService } from "./services/discord-auth/discord-auth.service";
import { DiscordPermissionsService } from "./services/discord-permissions/discord-permissions.service";
import { DiscordWebhooksService } from "./services/discord-webhooks/discord-webhooks.service";
import { FeedFetcherApiService } from "./services/feed-fetcher-api/feed-fetcher-api.service";
import { FeedHandlerService } from "./services/feed-handler/feed-handler.service";
import { MessageBrokerService } from "./services/message-broker/message-broker.service";
import { RedditApiService } from "./services/reddit-api/reddit-api.service";
import { LimitsService } from "./services/limits/limits.service";
import { UsersService } from "./services/users/users.service";
import { DiscordUsersService } from "./services/discord-users/discord-users.service";
import { FeedSchedulingService } from "./services/feed-scheduling/feed-scheduling.service";
import { FeedsService } from "./services/feeds/feeds.service";
import { NotificationsService } from "./services/notifications/notifications.service";
import { EmailVerificationService } from "./features/users/email-verification.service";
import { AccountService } from "./features/account/account.service";
import { WorkspacesService } from "./features/workspaces/workspaces.service";
import { PersonalFeedMovesService } from "./features/personal-feed-moves/personal-feed-moves.service";
import { DiscordServersService } from "./services/discord-servers/discord-servers.service";
import { UserFeedConnectionEventsService } from "./services/user-feed-connection-events/user-feed-connection-events.service";
import { MongoMigrationsService } from "./services/mongo-migrations/mongo-migrations.service";
import { UserFeedsService } from "./services/user-feeds/user-feeds.service";
import { FeedCredentialsService } from "./services/feed-credentials/feed-credentials.service";
import { FeedConnectionsDiscordChannelsService } from "./services/feed-connections-discord-channels/feed-connections-discord-channels.service";
import { FeedFetcherService } from "./services/feed-fetcher";
import { createSmtpTransport } from "./infra/smtp";
import { UserFeedManagementInvitesService } from "./services/user-feed-management-invites/user-feed-management-invites.service";
import { LegacyFeedConversionService } from "./services/legacy-feed-conversion/legacy-feed-conversion.service";
import { ScheduleHandlerService } from "./services/schedule-handler/schedule-handler.service";
import { MessageBrokerEventsService } from "./services/message-broker-events/message-broker-events.service";

export interface Container {
  config: Config;
  mongoConnection: MongoConnection;
  rabbitmq: RabbitConnection;
  authService: AuthService;
  publishMessage: (
    queue: string,
    message: unknown,
    options?: { expiration?: number },
  ) => Promise<void>;

  // Repositories (interface types for abstraction)
  mongoMigrationRepository: IMongoMigrationRepository;
  failRecordRepository: IFailRecordRepository;
  bannedFeedRepository: IBannedFeedRepository;
  feedScheduleRepository: IFeedScheduleRepository;
  discordServerProfileRepository: IDiscordServerProfileRepository;
  userFeedLimitOverrideRepository: IUserFeedLimitOverrideRepository;
  notificationDeliveryAttemptRepository: INotificationDeliveryAttemptRepository;
  feedSubscriberRepository: IFeedSubscriberRepository;
  userRepository: UserMongooseRepository;
  workspaceRepository: WorkspaceMongooseRepository;
  emailVerificationRepository: EmailVerificationMongooseRepository;
  feedRepository: IFeedRepository;
  feedFilteredFormatRepository: IFeedFilteredFormatRepository;
  userFeedRepository: IUserFeedRepository;
  curatedFeedRepository: ICuratedFeedRepository;
  curatedCategoryRepository: ICuratedCategoryRepository;
  discoverySearchEventRepository: IDiscoverySearchEventRepository;
  billingRecordsRepository: BillingRecordsMongooseRepository;

  // External API Services
  discordApiService: DiscordApiService;
  discordAuthService: DiscordAuthService;
  discordPermissionsService: DiscordPermissionsService;
  discordWebhooksService: DiscordWebhooksService;
  feedFetcherApiService: FeedFetcherApiService;
  feedFetcherService: FeedFetcherService;
  feedHandlerService: FeedHandlerService;
  redditApiService: RedditApiService;

  // Core Services
  messageBrokerService: MessageBrokerService;
  limitsService: LimitsService;
  usersService: UsersService;
  discordUsersService: DiscordUsersService;
  feedSchedulingService: FeedSchedulingService;
  feedsService: FeedsService;
  notificationsService: NotificationsService;
  emailVerificationService: EmailVerificationService;
  accountService: AccountService;
  workspacesService: WorkspacesService;
  personalFeedMovesService: PersonalFeedMovesService;
  discordServersService: DiscordServersService;
  userFeedConnectionEventsService: UserFeedConnectionEventsService;
  mongoMigrationsService: MongoMigrationsService;
  feedCredentialsService: FeedCredentialsService;
  userFeedsService: UserFeedsService;
  feedConnectionsDiscordChannelsService: FeedConnectionsDiscordChannelsService;
  userFeedManagementInvitesService: UserFeedManagementInvitesService;
  legacyFeedConversionService: LegacyFeedConversionService;
  scheduleHandlerService: ScheduleHandlerService;
  messageBrokerEventsService: MessageBrokerEventsService;
}

export function createContainer(deps: {
  config: Config;
  mongoConnection: MongoConnection;
  rabbitmq: RabbitConnection;
}): Container {
  const publishMessage = createPublisher(deps.rabbitmq);

  // Repositories
  const mongoMigrationRepository = new MongoMigrationMongooseRepository(
    deps.mongoConnection,
  );
  const failRecordRepository = new FailRecordMongooseRepository(
    deps.mongoConnection,
  );
  const bannedFeedRepository = new BannedFeedMongooseRepository(
    deps.mongoConnection,
  );
  const feedScheduleRepository = new FeedScheduleMongooseRepository(
    deps.mongoConnection,
  );
  const discordServerProfileRepository =
    new DiscordServerProfileMongooseRepository(deps.mongoConnection);
  const userFeedLimitOverrideRepository =
    new UserFeedLimitOverrideMongooseRepository(deps.mongoConnection);
  const billingRecordsRepository = new BillingRecordsMongooseRepository(
    deps.mongoConnection,
  );
  const notificationDeliveryAttemptRepository =
    new NotificationDeliveryAttemptMongooseRepository(deps.mongoConnection);
  const feedSubscriberRepository = new FeedSubscriberMongooseRepository(
    deps.mongoConnection,
  );
  const userRepository = new UserMongooseRepository(deps.mongoConnection);
  const workspaceRepository = new WorkspaceMongooseRepository(
    deps.mongoConnection,
  );
  const emailVerificationRepository = new EmailVerificationMongooseRepository(
    deps.mongoConnection,
  );
  const feedRepository = new FeedMongooseRepository(deps.mongoConnection);
  const feedFilteredFormatRepository = new FeedFilteredFormatMongooseRepository(
    deps.mongoConnection,
  );
  const userFeedRepository = new UserFeedMongooseRepository(
    deps.mongoConnection,
  );
  const curatedFeedRepository = new CuratedFeedMongooseRepository(
    deps.mongoConnection,
  );
  const curatedCategoryRepository = new CuratedCategoryMongooseRepository(
    deps.mongoConnection,
  );
  const discoverySearchEventRepository =
    new DiscoverySearchEventMongooseRepository(deps.mongoConnection);

  // External API Services
  const discordApiService = new DiscordApiService(deps.config);
  const authService = createAuthService(deps.config, discordApiService);
  const discordAuthService = new DiscordAuthService(
    deps.config,
    discordApiService,
  );
  const discordPermissionsService = new DiscordPermissionsService(
    deps.config,
    discordApiService,
  );
  const discordWebhooksService = new DiscordWebhooksService(
    deps.config,
    discordApiService,
  );
  const feedFetcherApiService = new FeedFetcherApiService(deps.config);
  const feedFetcherService = new FeedFetcherService();
  const feedHandlerService = new FeedHandlerService(deps.config);
  const redditApiService = new RedditApiService(deps.config);

  // Core Services
  const messageBrokerService = new MessageBrokerService(publishMessage);
  const limitsService = new LimitsService({
    config: deps.config,
    userFeedLimitOverrideRepository,
  });

  const usersService = new UsersService({
    config: deps.config,
    userRepository,
    userFeedRepository,
    redditApiService,
  });

  const discordUsersService = new DiscordUsersService({
    config: deps.config,
    discordApiService,
    limitsService,
  });

  const feedSchedulingService = new FeedSchedulingService({
    config: deps.config,
    feedScheduleRepository,
  });

  const feedsService = new FeedsService({
    feedRepository,
    bannedFeedRepository,
    feedSchedulingService,
    discordApiService,
    discordAuthService,
    discordPermissionsService,
  });

  const smtpTransport = createSmtpTransport(deps.config);

  const emailVerificationService = new EmailVerificationService({
    config: deps.config,
    smtpTransport,
    emailVerificationRepository,
    userRepository,
  });

  const workspacesService = new WorkspacesService({
    config: deps.config,
    smtpTransport,
    workspaceRepository,
    userRepository,
    userFeedRepository,
    emailVerificationService,
    redditApiService,
  });

  const notificationsService = new NotificationsService({
    config: deps.config,
    smtpTransport,
    usersService,
    userFeedRepository,
    workspaceRepository,
    notificationDeliveryAttemptRepository,
  });

  const discordServersService = new DiscordServersService({
    config: deps.config,
    discordApiService,
    feedsService,
    discordPermissionsService,
    discordServerProfileRepository,
  });

  const userFeedConnectionEventsService = new UserFeedConnectionEventsService({
    userFeedRepository,
  });

  const mongoMigrationsService = new MongoMigrationsService({
    mongoMigrationRepository,
    userFeedRepository,
    userRepository,
  });

  const feedCredentialsService = new FeedCredentialsService({
    config: deps.config,
    usersService,
    workspacesService,
  });

  const personalFeedMovesService = new PersonalFeedMovesService({
    userFeedRepository,
    feedCredentialsService,
  });

  const feedConnectionsDiscordChannelsService =
    new FeedConnectionsDiscordChannelsService({
      config: deps.config,
      feedsService,
      userFeedRepository,
      feedHandlerService,
      discordWebhooksService,
      discordApiService,
      discordAuthService,
      connectionEventsService: userFeedConnectionEventsService,
      usersService,
      feedCredentialsService,
    });

  const userFeedsService = new UserFeedsService({
    config: deps.config,
    userFeedRepository,
    userRepository,
    feedsService,
    limitsService,
    workspacesService,
    feedCredentialsService,
    feedFetcherApiService,
    feedFetcherService,
    feedHandlerService,
    usersService,
    publishMessage,
    feedConnectionsDiscordChannelsService,
  });

  const userFeedManagementInvitesService = new UserFeedManagementInvitesService(
    {
      userFeedRepository,
      limitsService,
    },
  );

  const accountService = new AccountService({
    userRepository,
    emailVerificationService,
    usersService,
    userFeedsService,
    workspacesService,
    userFeedLimitOverrideRepository,
    billingRecordsRepository,
  });

  const legacyFeedConversionService = new LegacyFeedConversionService({
    discordApiService,
    limitsService,
    feedRepository,
    feedSubscriberRepository,
    feedFilteredFormatRepository,
    failRecordRepository,
    discordServerProfileRepository,
    userFeedRepository,
    userFeedLimitOverrideRepository,
  });

  const scheduleHandlerService = new ScheduleHandlerService({
    config: deps.config,
    limitsService,
    usersService,
    userFeedRepository,
    messageBrokerService,
  });

  const messageBrokerEventsService = new MessageBrokerEventsService({
    config: deps.config,
    connection: deps.rabbitmq,
    userFeedRepository,
    notificationsService,
    publishMessage,
  });

  return {
    config: deps.config,
    mongoConnection: deps.mongoConnection,
    rabbitmq: deps.rabbitmq,
    authService,
    publishMessage,

    // Repositories
    mongoMigrationRepository,
    failRecordRepository,
    bannedFeedRepository,
    feedScheduleRepository,
    discordServerProfileRepository,
    userFeedLimitOverrideRepository,
    notificationDeliveryAttemptRepository,
    feedSubscriberRepository,
    userRepository,
    workspaceRepository,
    emailVerificationRepository,
    feedRepository,
    feedFilteredFormatRepository,
    userFeedRepository,
    curatedFeedRepository,
    curatedCategoryRepository,
    discoverySearchEventRepository,
    billingRecordsRepository,

    // External API Services
    discordApiService,
    discordAuthService,
    discordPermissionsService,
    discordWebhooksService,
    feedFetcherApiService,
    feedFetcherService,
    feedHandlerService,
    redditApiService,

    // Core Services
    messageBrokerService,
    limitsService,
    usersService,
    discordUsersService,
    feedSchedulingService,
    feedsService,
    notificationsService,
    emailVerificationService,
    accountService,
    workspacesService,
    personalFeedMovesService,
    discordServersService,
    userFeedConnectionEventsService,
    mongoMigrationsService,
    feedCredentialsService,
    userFeedsService,
    feedConnectionsDiscordChannelsService,
    userFeedManagementInvitesService,
    legacyFeedConversionService,
    scheduleHandlerService,
    messageBrokerEventsService,
  };
}
