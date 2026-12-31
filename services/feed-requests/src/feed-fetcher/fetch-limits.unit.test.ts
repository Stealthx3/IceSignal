import { describe, it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { gzipSync } from 'node:zlib';
import { createFeedFetcherService } from './feed-fetcher';
import { createFetchFeedFlow } from './fetch-feed';
import { createPagePlaces, createPlaces } from './places';
import { fetchFeedInputSchema } from './schemas';
import { RequestStatus } from './types';
import { createHostRateLimiterService } from '../host-rate-limiter/host-rate-limiter';
import { silenceLogger } from '../test/helpers/silence-logger';

silenceLogger();

const KB = 1024;
const MAX_FEED_BYTES = 64 * KB;
const MAX_ARTICLE_PAGE_BYTES = 32 * KB;
const TIMEOUT_MS = 500;

const service = createFeedFetcherService({
  defaultUserAgent: 'test',
  requestTimeoutMs: TIMEOUT_MS,
  allowedFeedIpRanges: '127.0.0.0/8',
  allowedExternalIpRanges: '127.0.0.0/8',
  maxFeedBytes: MAX_FEED_BYTES,
  maxArticlePageBytes: MAX_ARTICLE_PAGE_BYTES,
  objectFileStorage: {} as never,
  cacheStorage: {} as never,
  partitionedRequestsStore: {} as never,
});

async function serve(
  t: TestContext,
  respond: (response: ServerResponse, request: IncomingMessage) => void,
) {
  let onClosed: () => void;
  const closed = new Promise<void>((resolve) => {
    onClosed = resolve;
  });
  const server = createServer((request, response) => {
    response.on('close', () => onClosed());
    respond(response, request);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert(address && typeof address === 'object');

  return { url: `http://127.0.0.1:${address.port}/`, closed };
}

const endless = (response: ServerResponse) => {
  const chunk = Buffer.alloc(16 * KB, 'a');
  const pump = () => {
    while (!response.destroyed && response.write(chunk));
  };
  response.on('drain', pump);
  pump();
};

const fetchAs = (url: string, outboundPurpose: 'feed' | 'external') =>
  service.fetchAndSaveResponse(url, {
    outboundPurpose,
    lookupDetails: undefined,
    source: undefined,
  });

describe('fetch limits', { timeout: 30_000 }, () => {
  for (const [purpose, maxBytes] of [
    ['feed', MAX_FEED_BYTES],
    ['external', MAX_ARTICLE_PAGE_BYTES],
  ] as const) {
    it(`accepts a ${purpose} body of exactly the limit`, async (t) => {
      const text = 'a'.repeat(maxBytes);
      const plain = await serve(t, (response) => response.end(text));
      const packed = await serve(t, (response) =>
        response
          .writeHead(200, { 'content-encoding': 'gzip' })
          .end(gzipSync(text)),
      );

      for (const { url } of [plain, packed]) {
        const { request, responseText } = await fetchAs(url, purpose);

        assert.equal(request.status, RequestStatus.OK);
        assert.equal(responseText, text);
      }
    });

    it(`refuses an endless ${purpose} body and ends the download`, async (t) => {
      const { url, closed } = await serve(t, endless);
      const { request } = await fetchAs(url, purpose);

      assert.equal(request.status, RequestStatus.REFUSED_LARGE_FEED);
      assert.match(request.errorMessage!, new RegExp(`${maxBytes} bytes`));
      await closed;
    });

    it(`refuses a small ${purpose} file that unpacks to a large one`, async (t) => {
      const packed = gzipSync(Buffer.alloc(8 * KB * KB));
      assert.ok(packed.length < maxBytes);
      const { url } = await serve(t, (response) =>
        response.writeHead(200, { 'content-encoding': 'gzip' }).end(packed),
      );
      const { request } = await fetchAs(url, purpose);

      assert.equal(request.status, RequestStatus.REFUSED_LARGE_FEED);
    });

    it(`ends a slow ${purpose} body when the total time is up`, async (t) => {
      const { url, closed } = await serve(t, (response) => {
        const timer = setInterval(() => response.write('a'), 20);
        response.on('close', () => clearInterval(timer));
        response.write('a');
      });
      const { request } = await fetchAs(url, purpose);

      assert.equal(request.status, RequestStatus.FETCH_TIMEOUT);
      await closed;
    });
  }

  it('follows a redirect without reading its endless body', async (t) => {
    let redirectClosed: Promise<unknown> | undefined;
    const { url } = await serve(t, (response, request) => {
      if (request.url === '/feed') {
        response.end('feed');

        return;
      }

      redirectClosed = once(response, 'close');
      response.writeHead(302, { location: '/feed' });
      endless(response);
    });
    const { request, responseText } = await fetchAs(url, 'feed');

    assert.equal(request.status, RequestStatus.OK);
    assert.equal(responseText, 'feed');
    await redirectClosed;
  });

  it('refuses a large body behind a redirect', async (t) => {
    const { url } = await serve(t, (response, request) => {
      if (request.url === '/feed') {
        endless(response);
      } else {
        response.writeHead(302, { location: '/feed' }).end();
      }
    });
    const { request } = await fetchAs(url, 'feed');

    assert.equal(request.status, RequestStatus.REFUSED_LARGE_FEED);
  });

  it('counts the time of all redirects together', async (t) => {
    // Each answer alone is well within the limit; together they are not.
    let requests = 0;
    const { url } = await serve(t, (response) => {
      requests++;
      setTimeout(
        () => response.writeHead(302, { location: `/${requests}` }).end(),
        TIMEOUT_MS * 0.4,
      );
    });
    const { request } = await fetchAs(url, 'feed');

    assert.equal(request.status, RequestStatus.FETCH_TIMEOUT);
    assert.ok(requests >= 2 && requests <= 3, `${requests} requests`);
  });

  it('ends a slow redirect body when the total time is up', async (t) => {
    const { url, closed } = await serve(t, (response) => {
      response.writeHead(302, { location: '/feed' });
      const timer = setInterval(() => response.write('a'), 20);
      response.on('close', () => clearInterval(timer));
    });
    const { request } = await fetchAs(url, 'feed');

    assert.equal(request.status, RequestStatus.FETCH_TIMEOUT);
    await closed;
  });

  it('keeps the status of an error page that is too large', async (t) => {
    const { url, closed } = await serve(t, (response) => {
      response.writeHead(503, { 'retry-after': '60' });
      endless(response);
    });
    const { request } = await fetchAs(url, 'feed');

    assert.equal(request.status, RequestStatus.BAD_STATUS_CODE);
    assert.equal(request.response?.statusCode, 503);
    assert.equal(request.response?.headers['retry-after'], '60');
    await closed;
  });

  it('counts feeds and article pages of a site together', async () => {
    const counts = new Map<string, number>();
    const hostRateLimiter = createHostRateLimiterService({
      increment: async (key: string) => {
        counts.set(key, (counts.get(key) ?? 0) + 1);

        return counts.get(key)!;
      },
    } as never);
    const fetched: string[] = [];
    const flow = createFetchFeedFlow({
      cacheNamespaceSecret: 'test-secret',
      hostRateLimiter,
      partitionedRequestsStore: { flushInserts: async () => {} } as never,
      feedFetcher: {
        canReuseCachedResponse: () => true,
        getLatestRequest: async () => null,
        getLatestRequestNon304: async () => null,
        decodeResponseContent: async () => '',
        fetchAndSaveResponse: async (url: string) => {
          fetched.push(url);

          return {
            request: {
              status: RequestStatus.OK,
              response: { statusCode: 200 },
              createdAt: new Date(),
            },
            responseText: 'page',
          };
        },
      } as never,
    });
    const fetchPage = (url: string) =>
      flow.fetchExternalContent(
        fetchFeedInputSchema.parse({ url, executeFetchIfNotExists: true }),
      );
    // data.sec.gov allows 10 requests; its scheduled feeds use up 9.
    for (let i = 0; i < 9; i++) {
      await hostRateLimiter.incrementUrlCount('https://data.sec.gov/feed');
    }

    const statuses = [
      (await fetchPage('https://data.sec.gov/1')).requestStatus,
      (await fetchPage('https://data.sec.gov/2')).requestStatus,
      (await fetchPage('https://example.com/3')).requestStatus,
    ];

    assert.deepEqual(statuses, ['SUCCESS', 'FETCH_ERROR', 'SUCCESS']);
    assert.deepEqual(fetched, [
      'https://data.sec.gov/1',
      'https://example.com/3',
    ]);
  });
});

describe('many requests at once', { timeout: 30_000 }, () => {
  type FlowDeps = Parameters<typeof createFetchFeedFlow>[0];

  const setUp = (places: Partial<FlowDeps>) => {
    const flow = createFetchFeedFlow({
      cacheNamespaceSecret: 'test-secret',
      hostRateLimiter: {
        incrementUrlCount: async () => ({ isRateLimited: false }),
      },
      partitionedRequestsStore: { flushInserts: async () => {} } as never,
      feedFetcher: {
        fetchAndSaveResponse: service.fetchAndSaveResponse.bind(service),
        canReuseCachedResponse: () => true,
        getLatestRequest: async () => null,
        getLatestRequestNon304: async () => null,
      } as never,
      ...places,
    });
    const input = (url: string) =>
      fetchFeedInputSchema.parse({ url, executeFetchIfNotExists: true });

    return {
      fetchFeed: (url: string) => flow.fetchFeed(input(url)),
      fetchPage: (url: string) => flow.fetchExternalContent(input(url)),
    };
  };

  it('opens no more connections than there are places', async (t) => {
    let open = 0;
    let most = 0;
    const { url } = await serve(t, (response) => {
      open++;
      most = Math.max(most, open);
      setTimeout(() => {
        open--;
        response.end('feed');
      }, 10);
    });
    const { fetchFeed } = setUp({ feedPlaces: createPlaces(5) });
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, i) => fetchFeed(`${url}${i}`)),
    );

    assert.deepEqual(
      new Set(results.map(({ requestStatus }) => requestStatus)),
      new Set(['SUCCESS']),
    );
    assert.equal(most, 5);
  });

  it('serves a small feed after slow servers had all places', async (t) => {
    const slow = await serve(t, () => {});
    const small = await serve(t, (response) => response.end('small'));
    const { fetchFeed } = setUp({ feedPlaces: createPlaces(3) });
    const order: string[] = [];
    const slowFeeds = Array.from({ length: 6 }, async (_, i) => {
      const { requestStatus } = await fetchFeed(`${slow.url}${i}`);
      order.push(requestStatus);
    });
    const { requestStatus } = await fetchFeed(small.url);

    // Its own wait for a place didn't count towards its time limit. It started
    // when the second three slow ones had ended.
    assert.equal(requestStatus, 'SUCCESS');
    assert.ok(order.length >= 4 && order.length <= 6, `${order.length} ended`);
    await Promise.all(slowFeeds);
    assert.ok(!order.includes('SUCCESS'));
  });

  it('asks a person to try again when a lookup waits too long', async (t) => {
    const slow = await serve(t, () => {});
    const { fetchFeed } = setUp({
      feedPlaces: createPlaces(1),
      maxLookupWaitMs: 50,
    });
    const running = fetchFeed(slow.url);
    await assert.rejects(fetchFeed(`${slow.url}waiting`), {
      statusCode: 429,
      retryAfterSeconds: 60,
    });

    assert.equal((await running).requestStatus, 'FETCH_TIMEOUT');
  });

  it('keeps places for feeds while article pages are slow', async (t) => {
    const slow = await serve(t, () => {});
    const small = await serve(t, (response) => response.end('small'));
    const { fetchFeed, fetchPage } = setUp({
      feedPlaces: createPlaces(1),
      pagePlaces: createPagePlaces({ max: 2, maxWaitMs: 50 }),
    });
    let pagesDone = 0;
    const pages = Array.from({ length: 2 }, async (_, i) => {
      await fetchPage(`${slow.url}${i}`);
      pagesDone++;
    });
    const waiting = fetchPage(`${slow.url}waiting`);

    assert.equal((await fetchFeed(small.url)).requestStatus, 'SUCCESS');
    assert.equal(pagesDone, 0);
    // Without a place in time, the page is skipped.
    assert.equal((await waiting).requestStatus, 'FETCH_ERROR');
    assert.equal(pagesDone, 0);
    await Promise.all(pages);
  });
});
