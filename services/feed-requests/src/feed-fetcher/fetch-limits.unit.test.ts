import { describe, it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { gzipSync } from 'node:zlib';
import { createBodyBudget } from './body-budget';
import { createFeedFetcherService } from './feed-fetcher';
import { createFetchFeedFlow } from './fetch-feed';
import { fetchFeedInputSchema } from './schemas';
import { createSiteQueue } from './site-queue';
import { RequestStatus } from './types';
import { createHostRateLimiterService } from '../host-rate-limiter/host-rate-limiter';
import { silenceLogger } from '../test/helpers/silence-logger';

silenceLogger();

const KB = 1024;
const MAX_FEED_BYTES = 64 * KB;
const MAX_ARTICLE_PAGE_BYTES = 32 * KB;
const TIMEOUT_MS = 500;

const settings = {
  defaultUserAgent: 'test',
  requestTimeoutMs: TIMEOUT_MS,
  allowedFeedIpRanges: '127.0.0.0/8',
  allowedExternalIpRanges: '127.0.0.0/8',
  maxFeedBytes: MAX_FEED_BYTES,
  maxArticlePageBytes: MAX_ARTICLE_PAGE_BYTES,
  objectFileStorage: {} as never,
  cacheStorage: {} as never,
  partitionedRequestsStore: {} as never,
};
const service = createFeedFetcherService(settings);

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

it('sends the article without a page that waits too long for its site', async () => {
  const fetched: string[] = [];
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const flow = createFetchFeedFlow({
    cacheNamespaceSecret: 'test-secret',
    siteQueue: createSiteQueue({ maxAtOnce: 1, pauseMs: 1, maxWaitMs: 50 }),
    hostRateLimiter: {
      incrementUrlCount: async () => ({ isRateLimited: false }),
    },
    partitionedRequestsStore: { flushInserts: async () => {} } as never,
    feedFetcher: {
      canReuseCachedResponse: () => true,
      getLatestRequest: async () => null,
      getLatestRequestNon304: async () => null,
      decodeResponseContent: async () => '',
      fetchAndSaveResponse: async (url: string) => {
        fetched.push(url);
        await finished;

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
  const input = (url: string) =>
    fetchFeedInputSchema.parse({ url, executeFetchIfNotExists: true });

  const first = flow.fetchExternalContent(input('https://example.com/1'));
  const second = await flow.fetchExternalContent(
    input('https://example.com/2'),
  );
  // A feed of the same site doesn't wait behind article pages.
  const feed = flow.fetchFeed(input('https://example.com/feed'));
  finish();

  assert.equal(second.requestStatus, 'FETCH_ERROR');
  assert.equal((await first).requestStatus, 'SUCCESS');
  assert.equal((await feed).requestStatus, 'SUCCESS');
  assert.deepEqual(fetched, [
    'https://example.com/1',
    'https://example.com/feed',
  ]);
});

describe('memory of all bodies together', { timeout: 30_000 }, () => {
  const MB = KB * KB;
  const setUp = () => {
    const bodyBudget = createBodyBudget(MB);
    const service = createFeedFetcherService({
      ...settings,
      maxFeedBytes: MB,
      bodyBudget,
    });

    return {
      bodyBudget,
      fetchFeed: (url: string) =>
        service.fetchAndSaveResponse(url, {
          lookupDetails: undefined,
          source: undefined,
        }),
    };
  };

  it('makes a large body wait, without using up its time', async (t) => {
    const { bodyBudget, fetchFeed } = setUp();
    const large = await serve(t, (response) =>
      response.end('a'.repeat(MB / 2)),
    );
    const small = await serve(t, (response) => response.end('small'));
    const release = await bodyBudget.reserve(MB);

    let done = false;
    const waiting = fetchFeed(large.url).then((result) => {
      done = true;

      return result;
    });
    await sleep(TIMEOUT_MS * 2);
    assert.equal(done, false);
    assert.equal((await fetchFeed(small.url)).responseText, 'small');

    release();
    const { request, responseText } = await waiting;
    assert.equal(request.status, RequestStatus.OK);
    assert.equal(responseText?.length, MB / 2);
  });

  it('gives the room back, also after a refusal or a lost connection', async (t) => {
    const { bodyBudget, fetchFeed } = setUp();
    const large = await serve(t, (response) =>
      response.end('a'.repeat(MB / 2)),
    );
    const tooLarge = await serve(t, endless);
    const lost = await serve(t, (response) => {
      response.writeHead(200, { 'content-length': MB });
      response.write('a'.repeat(MB / 2), () =>
        setTimeout(() => response.destroy(), 50),
      );
    });

    for (const [{ url }, isOk] of [
      [large, true],
      [tooLarge, false],
      [lost, false],
    ] as const) {
      const { request } = await fetchFeed(url);
      assert.equal(request.status === RequestStatus.OK, isOk);
      // Resolves only when all of it is free again.
      (await bodyBudget.reserve(MB))();
    }
  });
});
