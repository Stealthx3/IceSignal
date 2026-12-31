import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert';
import { setTimeout as sleep } from 'node:timers/promises';
import { createFeedFetcherListener } from './feed-fetcher-listener';
import { createFeedPlaces } from '../feed-fetcher/places';
import type { BackoffConfig } from '../feed-fetcher/scheduled-fetch';
import { RequestStatus } from '../feed-fetcher/types';
import { MessageBrokerQueue } from '@icesignal/contracts';
import { silenceLogger } from '../test/helpers/silence-logger';

silenceLogger();

const backoffConfig: BackoffConfig = {
  suspensionBaseMs: 4 * 60 * 60 * 1000,
  suspensionRateMultiplier: 2,
  tier1BoundaryMs: 24 * 60 * 60 * 1000,
  tier2BoundaryMs: 72 * 60 * 60 * 1000,
  expiryMs: 14 * 24 * 60 * 60 * 1000,
  rateLimitFloorMs: 60 * 60 * 1000,
  retryAfterClampMs: 24 * 60 * 60 * 1000,
};

const createFeedFetcherServiceMock = () => ({
  fetchAndSaveResponse: mock.fn<any>(),
});

const createPartitionedRequestsStoreServiceMock = () => ({
  flushInserts: mock.fn<any>(),
  wasRequestedInPastSeconds: mock.fn<any>(),
  getLatestRequestWithOkStatus: mock.fn<any>(),
  getLatestAttempt: mock.fn<any>(),
  getEarliestRequestCreatedAt: mock.fn<any>(),
});

const createHostRateLimiterServiceMock = () => ({
  incrementUrlCount: mock.fn<any>(),
});

const createCacheStorageServiceMock = () => ({
  setNX: mock.fn<any>(),
  del: mock.fn<any>(),
});

const createPublishMock = () => mock.fn<any>();

describe('FeedFetcherListener', () => {
  let listener: ReturnType<typeof createFeedFetcherListener>;
  let feedFetcherService: ReturnType<typeof createFeedFetcherServiceMock>;
  let partitionedRequestsStoreService: ReturnType<
    typeof createPartitionedRequestsStoreServiceMock
  >;
  let hostRateLimiterService: ReturnType<
    typeof createHostRateLimiterServiceMock
  >;
  let cacheStorageService: ReturnType<typeof createCacheStorageServiceMock>;
  let publish: ReturnType<typeof createPublishMock>;
  const feedUrl = 'https://rss-feed.com/feed.xml';

  const publishCallsFor = (queue: string) =>
    publish.mock.calls.filter((call) => call.arguments[0] === queue);

  const runHandler = async (batchRequest: unknown): Promise<void> => {
    await listener.onBrokerFetchRequestBatchHandler(
      batchRequest as Parameters<
        typeof listener.onBrokerFetchRequestBatchHandler
      >[0],
    );
  };

  beforeEach(() => {
    feedFetcherService = createFeedFetcherServiceMock();
    partitionedRequestsStoreService =
      createPartitionedRequestsStoreServiceMock();
    partitionedRequestsStoreService.flushInserts.mock.mockImplementation(
      async () => undefined,
    );
    partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.mockImplementation(
      async () => false,
    );
    partitionedRequestsStoreService.getLatestRequestWithOkStatus.mock.mockImplementation(
      async () => null,
    );
    partitionedRequestsStoreService.getLatestAttempt.mock.mockImplementation(
      async () => null,
    );
    partitionedRequestsStoreService.getEarliestRequestCreatedAt.mock.mockImplementation(
      async () => null,
    );
    hostRateLimiterService = createHostRateLimiterServiceMock();
    hostRateLimiterService.incrementUrlCount.mock.mockImplementation(
      async () => ({ isRateLimited: false }),
    );
    cacheStorageService = createCacheStorageServiceMock();
    publish = createPublishMock();

    listener = createFeedFetcherListener({
      backoffConfig,
      feedFetcher: feedFetcherService as never,
      partitionedRequestsStore: partitionedRequestsStoreService as never,
      hostRateLimiter: hostRateLimiterService as never,
      cacheStorage: cacheStorageService as never,
      publish: publish as never,
    });
  });

  it('is defined', () => {
    assert.ok(listener);
  });

  describe('many large feeds', () => {
    const largeAnswer = (url: string) => ({
      request: {
        url,
        status: RequestStatus.OK,
        response: { body: { hashKey: url, contents: 'a'.repeat(300 * 1024) } },
      },
    });

    it('shares the places over all batches', async () => {
      let running = 0;
      let most = 0;
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async (url: string) => {
          running++;
          most = Math.max(most, running);
          await new Promise((resolve) => setTimeout(resolve, 5));
          running--;

          return { request: { url, status: RequestStatus.OK } };
        },
      );
      const batch = (name: string) =>
        runHandler({
          timestamp: Date.now(),
          rateSeconds: 1800,
          data: Array.from({ length: 25 }, (_, i) => ({
            url: `https://${name}.test/${i}`,
          })),
        });
      await Promise.all([batch('a'), batch('b'), batch('c')]);

      assert.strictEqual(most, 25);
      assert.strictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFetchCompleted).length,
        75,
      );
    });

    it('stores a large answer at once and only once', async () => {
      const stored: string[][] = [];
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.flushInserts.mock.mockImplementation(
        async (inserts: Array<{ url: string }>) => {
          stored.push(inserts.map(({ url }) => url));
        },
      );
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async (url: string) =>
          url.endsWith('large')
            ? largeAnswer(url)
            : { request: { url, status: RequestStatus.OK } },
      );
      await runHandler({
        timestamp: Date.now(),
        rateSeconds: 1800,
        data: [
          { url: 'https://a.test/small' },
          { url: 'https://a.test/large' },
        ],
      });

      assert.deepStrictEqual(stored, [
        ['https://a.test/large'],
        ['https://a.test/small'],
      ]);
      assert.strictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFetchCompleted).length,
        2,
      );
    });
  });

  describe('waiting for a place', () => {
    const ok = (url: string) => ({
      request: { url, status: RequestStatus.OK },
    });
    const slowUrl = 'https://slow.test/feed';
    const createOnePlaceListener = () =>
      createFeedFetcherListener({
        backoffConfig,
        feedFetcher: feedFetcherService as never,
        partitionedRequestsStore: partitionedRequestsStoreService as never,
        hostRateLimiter: hostRateLimiterService as never,
        cacheStorage: cacheStorageService as never,
        publish: publish as never,
        feedPlaces: createFeedPlaces(1),
      });
    const send = (to: typeof listener, urls: string[]) =>
      to.onBrokerFetchRequestBatchHandler({
        timestamp: Date.now(),
        rateSeconds: 60,
        data: urls.map((url) => ({ url })),
      });
    const fetchedUrls = () =>
      feedFetcherService.fetchAndSaveResponse.mock.calls.map(
        (call) => call.arguments[0],
      );

    it('fetches a feed once that waits longer than its lock lasts', async () => {
      // Locks that run out after 20 ms, and a slow feed on the only place.
      const lockMs = 20;
      const lockedUntil = new Map<string, number>();
      cacheStorageService.setNX.mock.mockImplementation(
        async ({ key }: { key: string }) => {
          if ((lockedUntil.get(key) ?? 0) > Date.now()) {
            return false;
          }

          lockedUntil.set(key, Date.now() + lockMs);

          return true;
        },
      );
      let endSlow!: () => void;
      const slowEnded = new Promise<void>((resolve) => {
        endSlow = resolve;
      });
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async (url: string) => {
          if (url === slowUrl) {
            await slowEnded;
          }

          return ok(url);
        },
      );
      const onePlace = createOnePlaceListener();
      const firstRound = send(onePlace, [slowUrl, feedUrl]);
      await sleep(lockMs * 3);
      const nextRound = send(onePlace, [feedUrl]);
      await sleep(5);
      endSlow();
      await Promise.all([firstRound, nextRound]);

      assert.deepStrictEqual(fetchedUrls(), [slowUrl, feedUrl]);
      assert.strictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFetchCompleted).length,
        2,
      );
    });

    it('gives the place straight back when somebody else has the lock', async () => {
      const otherUrl = 'https://other.test/feed';
      cacheStorageService.setNX.mock.mockImplementation(
        async ({ key }: { key: string }) => !key.includes(feedUrl),
      );
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async (url: string) => ok(url),
      );
      await send(createOnePlaceListener(), [feedUrl, otherUrl]);

      assert.deepStrictEqual(fetchedUrls(), [otherUrl]);
      assert.deepStrictEqual(
        cacheStorageService.del.mock.calls.map((call) => call.arguments[0]),
        [`listener-service-${otherUrl}-60`],
      );
    });
  });

  describe('emitFailedUrl', () => {
    it('publishes the url event', () => {
      listener.emitFailedUrl({ url: feedUrl });

      assert.strictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFailedDisableFeeds).length,
        1,
      );
    });
  });

  describe('onBrokerFetchRequestBatchHandler', () => {
    const batchRequest = {
      timestamp: Date.now(),
      data: [{ url: feedUrl }],
      rateSeconds: 1800,
    };

    const runBatch = async (): Promise<void> => runHandler(batchRequest);

    it('does not delete the processing lock if this worker did not acquire it', async () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => false);

      await runBatch();

      assert.strictEqual(
        feedFetcherService.fetchAndSaveResponse.mock.callCount(),
        0,
      );
      assert.strictEqual(cacheStorageService.del.mock.callCount(), 0);
    });

    it('takes no processing lock when a request was recently processed', async () => {
      partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.mockImplementation(
        async () => true,
      );

      await runBatch();

      assert.strictEqual(cacheStorageService.setNX.mock.callCount(), 0);
      assert.strictEqual(cacheStorageService.del.mock.callCount(), 0);
    });

    it('emits url.fetch.completed without fetching when the cache is still fresh', async () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.mockImplementation(
        async () => false,
      );
      partitionedRequestsStoreService.getLatestRequestWithOkStatus.mock.mockImplementation(
        async () => ({
          createdAt: new Date(),
          requestInitiatedAt: new Date(),
          responseHeaders: {
            'cache-control': 'public, max-age=3600',
            date: new Date().toUTCString(),
          },
        }),
      );

      await runBatch();

      assert.strictEqual(
        feedFetcherService.fetchAndSaveResponse.mock.callCount(),
        0,
      );
      assert.deepStrictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFetchCompleted)[0].arguments,
        [
          MessageBrokerQueue.UrlFetchCompleted,
          {
            data: {
              lookupKey: undefined,
              url: feedUrl,
              rateSeconds: batchRequest.rateSeconds,
              debug: undefined,
              recovery: undefined,
              trigger: undefined,
            },
          },
        ],
      );
    });

    it('emits url.fetch.completed when the fetch succeeds', async () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.mockImplementation(
        async () => false,
      );
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async () => ({
          request: { status: RequestStatus.OK },
        }),
      );

      await runBatch();

      assert.deepStrictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFetchCompleted)[0].arguments,
        [
          MessageBrokerQueue.UrlFetchCompleted,
          {
            data: {
              lookupKey: undefined,
              url: feedUrl,
              rateSeconds: batchRequest.rateSeconds,
              debug: undefined,
              recovery: undefined,
              trigger: undefined,
            },
          },
        ],
      );
    });

    it('does not emit url.fetch.completed when the fetch fails', async () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.mockImplementation(
        async () => false,
      );
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async () => ({
          request: { status: RequestStatus.FETCH_ERROR },
        }),
      );

      await runBatch();

      assert.strictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFetchCompleted).length,
        0,
      );
    });
  });

  describe('scheduled trigger copy-through', () => {
    const occurredAt = Date.parse('2026-09-26T13:00:00Z');
    const scheduledBatchRequest = {
      timestamp: Date.now(),
      data: [
        {
          url: feedUrl,
          trigger: { kind: 'scheduled', occurredAt },
        },
      ],
      rateSeconds: 3600,
    };

    const runScheduledHandler = async (
      batchRequest: unknown = scheduledBatchRequest,
    ): Promise<void> => runHandler(batchRequest);

    const enableSuccessfulFetch = () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.mockImplementation(
        async () => false,
      );
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async () => ({
          request: { status: RequestStatus.OK },
        }),
      );
    };

    it('scopes the processing lock by the occurrence time', async () => {
      enableSuccessfulFetch();

      await runScheduledHandler();

      assert.deepStrictEqual(
        cacheStorageService.setNX.mock.calls[0].arguments,
        [
          {
            key: `listener-service-${feedUrl}-3600-${occurredAt}`,
            body: '1',
            expSeconds: 120,
          },
        ],
      );
      assert.deepStrictEqual(cacheStorageService.del.mock.calls[0].arguments, [
        `listener-service-${feedUrl}-3600-${occurredAt}`,
      ]);
    });

    it('copies the trigger onto the completed event after a successful fetch', async () => {
      enableSuccessfulFetch();

      await runScheduledHandler();

      // Scheduled entries scope response reuse to the short occurrence window,
      // not the interval-derived rateSeconds / 2.
      assert.deepStrictEqual(
        partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.calls[0]
          .arguments,
        [feedUrl, 120],
      );
      assert.deepStrictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFetchCompleted)[0].arguments,
        [
          MessageBrokerQueue.UrlFetchCompleted,
          {
            data: {
              lookupKey: undefined,
              url: feedUrl,
              rateSeconds: 3600,
              debug: undefined,
              recovery: undefined,
              trigger: { kind: 'scheduled', occurredAt },
            },
          },
        ],
      );
    });

    it('copies the trigger onto the completed event when reusing a recent response', async () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.mockImplementation(
        async () => true,
      );

      await runScheduledHandler();

      assert.strictEqual(
        feedFetcherService.fetchAndSaveResponse.mock.callCount(),
        0,
      );
      assert.deepStrictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFetchCompleted)[0].arguments,
        [
          MessageBrokerQueue.UrlFetchCompleted,
          {
            data: {
              lookupKey: undefined,
              url: feedUrl,
              rateSeconds: 3600,
              debug: undefined,
              recovery: undefined,
              trigger: { kind: 'scheduled', occurredAt },
            },
          },
        ],
      );
    });

    it('keeps trigger-less interval entries on the unscoped lock key', async () => {
      enableSuccessfulFetch();

      const intervalBatchRequest = {
        timestamp: Date.now(),
        data: [{ url: feedUrl }],
        rateSeconds: 1800,
      };

      await runHandler(intervalBatchRequest);

      assert.deepStrictEqual(
        cacheStorageService.setNX.mock.calls[0].arguments,
        [
          {
            key: `listener-service-${feedUrl}-${intervalBatchRequest.rateSeconds}`,
            body: '1',
            expSeconds: 120,
          },
        ],
      );
    });
  });

  describe('bulk recovery attempts', () => {
    const recoveryStartedAt = Date.now() - 60_000;
    const recoveryBatchRequest = {
      timestamp: Date.now(),
      data: [{ url: feedUrl, recovery: { startedAt: recoveryStartedAt } }],
      rateSeconds: 1800,
    };

    const runRecoveryHandler = async (
      batchRequest: unknown = recoveryBatchRequest,
    ): Promise<void> => runHandler(batchRequest);

    const enableFreshCacheMocks = () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.getLatestRequestWithOkStatus.mock.mockImplementation(
        async () => ({
          createdAt: new Date(recoveryStartedAt - 3_600_000),
          requestInitiatedAt: new Date(recoveryStartedAt - 3_600_000),
          responseHeaders: {
            'cache-control': 'public, max-age=3600',
            date: new Date(recoveryStartedAt - 1_800_000).toUTCString(),
          },
        }),
      );
    };

    it('performs a fresh request despite recent-request state', async () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.mockImplementation(
        async () => true,
      );
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async () => ({
          request: { status: RequestStatus.OK },
        }),
      );

      await runRecoveryHandler();

      assert.strictEqual(
        partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.callCount(),
        0,
      );

      assert.ok(feedFetcherService.fetchAndSaveResponse.mock.callCount() > 0);

      assert.partialDeepStrictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFetchCompleted)[0].arguments[1],
        {
          data: {
            recovery: { startedAt: recoveryStartedAt },
          },
        },
      );
    });

    it('fetches fresh instead of trusting a still-fresh cached response', async () => {
      enableFreshCacheMocks();
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async () => ({
          request: { status: RequestStatus.OK },
        }),
      );

      await runRecoveryHandler();

      assert.ok(feedFetcherService.fetchAndSaveResponse.mock.callCount() > 0);
    });

    it('emits the failed url event when the backoff has expired', async () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.getLatestRequestWithOkStatus.mock.mockImplementation(
        async () => ({
          createdAt: new Date(Date.now() - 15 * 24 * 3_600_000),
          requestInitiatedAt: new Date(Date.now() - 15 * 24 * 3_600_000),
        }),
      );

      await runRecoveryHandler();

      assert.strictEqual(
        feedFetcherService.fetchAndSaveResponse.mock.callCount(),
        0,
      );
      assert.strictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFailedDisableFeeds).length,
        1,
      );
    });

    it('bypasses the backoff for forced bulk-retry fetches', async () => {
      cacheStorageService.setNX.mock.mockImplementation(async () => true);
      partitionedRequestsStoreService.wasRequestedInPastSeconds.mock.mockImplementation(
        async () => true,
      );
      partitionedRequestsStoreService.getLatestRequestWithOkStatus.mock.mockImplementation(
        async () => ({
          createdAt: new Date(Date.now() - 15 * 24 * 3_600_000),
          requestInitiatedAt: new Date(Date.now() - 15 * 24 * 3_600_000),
        }),
      );
      feedFetcherService.fetchAndSaveResponse.mock.mockImplementation(
        async () => ({
          request: { status: RequestStatus.OK },
        }),
      );

      await runHandler({
        timestamp: Date.now(),
        data: [{ url: feedUrl, force: true }],
        rateSeconds: 1800,
      });

      assert.ok(feedFetcherService.fetchAndSaveResponse.mock.callCount() > 0);
      assert.strictEqual(
        publishCallsFor(MessageBrokerQueue.UrlFailedDisableFeeds).length,
        0,
      );
    });

    it('skips the whole batch when it fails contract validation', async () => {
      await runRecoveryHandler({
        timestamp: Date.now(),
        data: [{ url: feedUrl, recovery: { startedAt: 0 } }],
        rateSeconds: 1800,
      });

      assert.strictEqual(cacheStorageService.setNX.mock.callCount(), 0);
      assert.strictEqual(
        feedFetcherService.fetchAndSaveResponse.mock.callCount(),
        0,
      );
    });
  });
});
