import { MessageBrokerQueue } from '@icesignal/contracts';
import { loadConfig } from './config';
import logger from './utils/logger';
import pruneAndCreatePartitions from './utils/prune-and-create-partitions';
import { initPool, closePool, getPool } from './stores/postgres';
import { createPartitionedRequestsStore } from './stores/postgres/partitioned-requests-store';
import {
  createCacheClient,
  createCacheStorageService,
} from './cache-storage/cache-storage';
import { createObjectFileStorageService } from './object-file-storage/object-file-storage';
import { createHostRateLimiterService } from './host-rate-limiter/host-rate-limiter';
import { createRequestBudgetLimiter } from './cache-storage/request-budget-limiter';
import { createFeedFetcherService } from './feed-fetcher/feed-fetcher';
import {
  createFeedPlaces,
  createPagePlaces,
  type Places,
} from './feed-fetcher/places';
import { createPlatformProviderRouter } from './platform-providers/router';
import {
  buildSourceAdapterRegistry,
  type SourceAdapterRegistry,
} from './source-adapters';
import type { PlatformUrlMatcher } from './platform-providers/types';
import { createApp } from './http/app';
import {
  createRabbitConnection,
  createPublisher,
  createQueueConsumer,
} from './consumers/rabbitmq';
import type { BackoffConfig } from './feed-fetcher/scheduled-fetch';
import { createFeedFetcherListener } from './consumers/feed-fetcher-listener';

async function tryDbConnection(currentTries = 0) {
  if (currentTries >= 10) {
    logger.error('Failed to connect to database after 10 tries. Exiting...');

    process.exit(1);
  }

  try {
    await getPool().query('SELECT 1');
  } catch (err) {
    logger.error('Failed to ping database', {
      error: (err as Error).stack,
    });

    return tryDbConnection(currentTries + 1);
  }
}

async function schedulePruneAndCreatePartitions(
  historyPersistenceMonths: number,
) {
  await pruneAndCreatePartitions(getPool(), historyPersistenceMonths);

  setInterval(() => {
    logger.info('Running recurring task to prune and create partitions...');
    pruneAndCreatePartitions(getPool(), historyPersistenceMonths)
      .then(() => {
        logger.info(
          'Recurring task to prune and create partitions ran successfully',
        );
      })
      .catch((err) => {
        logger.error(
          `Failed to run recurring task to prune and create partitions`,
          { error: err instanceof Error ? err.stack : String(err) },
        );
        process.exit(1);
      });
  }, 60000 * 24);
}

interface CoreInfrastructure {
  cacheStorage: ReturnType<typeof createCacheStorageService>;
  requestBudgetLimiter: ReturnType<typeof createRequestBudgetLimiter>;
  partitionedRequestsStore: ReturnType<typeof createPartitionedRequestsStore>;
  feedFetcher: ReturnType<typeof createFeedFetcherService>;
}

let feedPlacesInstance: Places | undefined;

// The API and the scheduled fetches usually run in one process, so they share
// the places for feeds.
function getFeedPlaces(): Places {
  feedPlacesInstance ??= createFeedPlaces(
    loadConfig().FEED_REQUESTS_MAX_CONCURRENT_FEEDS,
  );

  return feedPlacesInstance;
}

// IceSignal's in-repo source adapters (ADR-013) replace upstream's private
// @synzen/platform-adapters package behind the platform-providers seam.
let sourceAdapterRegistryInstance: SourceAdapterRegistry | undefined;

function getSourceAdapterRegistry(): SourceAdapterRegistry {
  sourceAdapterRegistryInstance ??= buildSourceAdapterRegistry({
    githubToken: loadConfig().FEED_REQUESTS_GITHUB_TOKEN,
    redditUserAgent: loadConfig().FEED_REQUESTS_REDDIT_USER_AGENT,
  });

  return sourceAdapterRegistryInstance;
}

function buildPlatformUrlMatcher(): PlatformUrlMatcher {
  return (url) => getSourceAdapterRegistry().matchUrl(url);
}

// Feed creation stores the canonical URL of an adapter source, so what gets
// stored is exactly what the router serves.
function buildPlatformUrlCanonicalizer(): (url: string) => string | null {
  return (url) => getSourceAdapterRegistry().canonicalUrl(url);
}

async function buildCoreInfrastructure(
  config: ReturnType<typeof loadConfig>,
  platformUrlMatcher: PlatformUrlMatcher,
): Promise<CoreInfrastructure> {
  const pool = initPool(config.FEED_REQUESTS_POSTGRES_URI, {
    max: config.FEED_REQUESTS_RABBITMQ_PREFETCH_COUNT * 3,
  });
  const cacheClient = await createCacheClient({
    uri: config.FEED_REQUESTS_REDIS_URI,
    disableCluster: config.FEED_REQUESTS_REDIS_DISABLE_CLUSTER,
  });
  const cacheStorage = createCacheStorageService(cacheClient);
  const objectFileStorage = createObjectFileStorageService({
    endpoint: config.FEED_REQUESTS_S3_ENDPOINT,
    keyId: config.FEED_REQUESTS_S3_API_KEY_ID,
    key: config.FEED_REQUESTS_S3_API_KEY,
  });
  const partitionedRequestsStore = createPartitionedRequestsStore(pool);
  const sourceAdapterRegistry = getSourceAdapterRegistry();
  const platformProviderRegistry = sourceAdapterRegistry.registry;
  logger.info('Source adapters', { kinds: sourceAdapterRegistry.kinds });
  const feedFetcher = createFeedFetcherService({
    defaultUserAgent: config.FEED_REQUESTS_FEED_REQUEST_DEFAULT_USER_AGENT,
    requestTimeoutMs: config.FEED_REQUESTS_REQUEST_TIMEOUT_MS,
    allowedFeedIpRanges: config.FEED_REQUESTS_ALLOWED_FEED_IP_RANGES,
    allowedExternalIpRanges: config.FEED_REQUESTS_ALLOWED_EXTERNAL_IP_RANGES,
    blockedIpRanges: config.FEED_REQUESTS_BLOCKED_IP_RANGES,
    maxFeedBytes: config.FEED_REQUESTS_MAX_FEED_SIZE_MB * 1024 * 1024,
    maxArticlePageBytes:
      config.FEED_REQUESTS_MAX_ARTICLE_PAGE_SIZE_MB * 1024 * 1024,
    platformResponseFreshnessSeconds:
      config.FEED_REQUESTS_PLATFORM_RESPONSE_FRESHNESS_SECONDS,
    objectFileStorage,
    cacheStorage,
    partitionedRequestsStore,
    platformSourceRouterFactory: (httpGet) =>
      createPlatformProviderRouter({
        matchPlatform: platformUrlMatcher,
        platformProviderRegistry,
        httpGet,
        userAgent: config.FEED_REQUESTS_FEED_REQUEST_DEFAULT_USER_AGENT,
      }),
  });

  return {
    cacheStorage,
    requestBudgetLimiter: createRequestBudgetLimiter(cacheClient),
    partitionedRequestsStore,
    feedFetcher,
  };
}

function buildBackoffConfig(
  config: ReturnType<typeof loadConfig>,
): BackoffConfig {
  return {
    suspensionBaseMs:
      config.FEED_REQUESTS_BACKOFF_SUSPENSION_BASE_MINUTES * 60_000,
    suspensionRateMultiplier:
      config.FEED_REQUESTS_BACKOFF_SUSPENSION_RATE_MULTIPLIER,
    tier1BoundaryMs: config.FEED_REQUESTS_BACKOFF_TIER1_HOURS * 3_600_000,
    tier2BoundaryMs: config.FEED_REQUESTS_BACKOFF_TIER2_HOURS * 3_600_000,
    expiryMs: config.FEED_REQUESTS_BACKOFF_EXPIRY_DAYS * 24 * 3_600_000,
    rateLimitFloorMs:
      config.FEED_REQUESTS_BACKOFF_RATE_LIMIT_FLOOR_MINUTES * 60_000,
    retryAfterClampMs:
      config.FEED_REQUESTS_BACKOFF_RETRY_AFTER_MAX_HOURS * 3_600_000,
  };
}

async function startApi() {
  const config = loadConfig();
  const platformUrlMatcher = buildPlatformUrlMatcher();
  const {
    cacheStorage,
    requestBudgetLimiter,
    feedFetcher,
    partitionedRequestsStore,
  } = await buildCoreInfrastructure(config, platformUrlMatcher);
  const hostRateLimiter = createHostRateLimiterService(cacheStorage);

  const app = createApp({
    apiKey: config.FEED_REQUESTS_API_KEY,
    feedFetcher,
    partitionedRequestsStore,
    hostRateLimiter,
    backoffConfig: buildBackoffConfig(config),
    requestBudgetLimiter,
    // Upstream's premium metering classifies feeds through this. IceSignal
    // doesn't meter adapter sources (ADR-013), so none is "platform" here.
    isPlatformUrl: () => false,
    resolvePlatformUrl: buildPlatformUrlCanonicalizer(),
    discoveryHints: [],
    feedPlaces: getFeedPlaces(),
    pagePlaces: createPagePlaces({
      max: config.FEED_REQUESTS_MAX_CONCURRENT_ARTICLE_PAGES,
    }),
  });

  await app.listen({
    port: config.FEED_REQUESTS_API_PORT,
    host: '0.0.0.0',
  });

  setInterval(() => {
    tryDbConnection().catch(() => process.exit(1));
  }, 60000);

  logger.info(`API is running on port ${config.FEED_REQUESTS_API_PORT}`);

  return {
    shutdown: async () => {
      await app.close();
      await cacheStorage.closeClient();
      await closePool();
    },
  };
}

async function startService() {
  const config = loadConfig();
  const platformUrlMatcher = buildPlatformUrlMatcher();
  const { cacheStorage, feedFetcher, partitionedRequestsStore } =
    await buildCoreInfrastructure(config, platformUrlMatcher);
  const hostRateLimiter = createHostRateLimiterService(cacheStorage);

  const connection = createRabbitConnection(
    config.FEED_REQUESTS_RABBITMQ_BROKER_URL,
  );
  const publish = createPublisher(connection);
  const backoffConfig = buildBackoffConfig(config);
  const listener = createFeedFetcherListener({
    backoffConfig,
    feedFetcher,
    partitionedRequestsStore,
    hostRateLimiter,
    cacheStorage,
    publish,
    feedPlaces: getFeedPlaces(),
  });
  const consumer = createQueueConsumer(
    connection,
    {
      queue: MessageBrokerQueue.UrlFetchBatch,
      prefetchCount: config.FEED_REQUESTS_RABBITMQ_PREFETCH_COUNT,
    },
    async (message) => {
      await listener.onBrokerFetchRequestBatch(
        message as Parameters<typeof listener.onBrokerFetchRequestBatch>[0],
      );
    },
  );

  setInterval(() => {
    tryDbConnection().catch(() => process.exit(1));
  }, 60000);

  logger.info(`Service is running`);

  return {
    shutdown: async () => {
      await consumer.close();
      await connection.close();
      await cacheStorage.closeClient();
      await closePool();
    },
  };
}

async function bootstrap() {
  let api: Awaited<ReturnType<typeof startApi>> | undefined;
  let service: Awaited<ReturnType<typeof startService>> | undefined;

  const startTarget = process.env.FEED_REQUESTS_START_TARGET;

  if (startTarget && startTarget !== 'api' && startTarget !== 'service') {
    logger.error('Invalid FEED_REQUESTS_START_TARGET environment variable');

    process.exit(1);
  }

  if (startTarget !== 'service') {
    api = await startApi();

    await schedulePruneAndCreatePartitions(
      loadConfig().FEED_REQUESTS_HISTORY_PERSISTENCE_MONTHS,
    );
  }

  if (startTarget !== 'api') {
    service = await startService();
  }

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}. Shutting down...`);

    try {
      await api?.shutdown();
    } catch (err) {
      logger.error('Error during API shutdown', {
        error: (err as Error).stack,
      });
    }

    try {
      await service?.shutdown();
    } catch (err) {
      logger.error('Error during service shutdown', {
        error: (err as Error).stack,
      });
    }

    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void bootstrap();
