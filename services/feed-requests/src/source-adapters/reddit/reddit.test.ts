// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  canonicalRedditUrl,
  createRedditAdapterDefinition,
  matchRedditUrl,
  publicRssUrl,
  redditRateLimitRetryAfter,
  type RedditIdentity,
} from '.';
import { RequestStatus } from '../../feed-fetcher/types';
import {
  PlatformProviderFetchError,
  type PlatformHttpOptions,
  type PlatformHttpResponse,
} from '../../platform-providers/types';

// A synthetic listing in Reddit's shape; no real subreddit or user.
const LISTING = {
  kind: 'Listing',
  data: {
    children: [
      {
        kind: 't3',
        data: {
          name: 't3_abc123',
          title: 'A self post',
          permalink: '/r/example/comments/abc123/a_self_post/',
          url: 'https://www.reddit.com/r/example/comments/abc123/a_self_post/',
          author: 'example_poster',
          subreddit: 'example',
          is_self: true,
          selftext_html: '<div class="md"><p>Body</p></div>',
          thumbnail: 'self',
          created_utc: 1798621200,
          score: 12,
          num_comments: 3,
          over_18: false,
          link_flair_text: 'News',
          domain: 'self.example',
        },
      },
      {
        kind: 't3',
        data: {
          name: 't3_def456',
          title: 'A link post',
          permalink: '/r/example/comments/def456/a_link_post/',
          url: 'https://example.com/article',
          author: 'example_poster',
          subreddit: 'example',
          is_self: false,
          thumbnail: 'https://example.com/thumb.jpg',
          created_utc: 1798617600,
        },
      },
      // Not a post: left out.
      { kind: 't5', data: { name: 't5_zzz' } },
    ],
  },
};

const ATOM = '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>example</title></feed>';

type Call = { url: string; options?: PlatformHttpOptions };

function fakeHttp(responses: Array<Partial<PlatformHttpResponse> & { body?: string }>) {
  const calls: Call[] = [];
  const httpGet = async (url: string, options?: PlatformHttpOptions) => {
    calls.push({ url, options });
    const next = responses.shift();

    if (!next) {
      throw new Error('unexpected request');
    }

    return {
      ok: next.ok ?? true,
      status: next.status ?? 200,
      headers: next.headers ?? new Map<string, string>(),
      text: async () => next.body ?? '',
    };
  };

  return { calls, httpGet };
}

describe('matchRedditUrl', () => {
  it('matches subreddits with their sort and time window', () => {
    assert.deepStrictEqual(matchRedditUrl('https://www.reddit.com/r/Example/.rss'), {
      platform: 'reddit',
      kind: 'subreddit',
      value: 'example',
      sort: 'hot',
      query: '',
    });
    assert.partialDeepStrictEqual(matchRedditUrl('https://old.reddit.com/r/example/new.json'), {
      sort: 'new',
    });
    assert.partialDeepStrictEqual(
      matchRedditUrl('https://reddit.com/r/example/top/.rss?t=week'),
      { sort: 'top', query: 't=week' },
    );
    assert.partialDeepStrictEqual(matchRedditUrl('https://www.reddit.com/r/example+other_sub'), {
      value: 'example+other_sub',
    });
    // t only applies to top and controversial.
    assert.strictEqual(matchRedditUrl('https://www.reddit.com/r/example/new/?t=week')?.query, '');
  });

  it('keeps the listing parameters Reddit takes, normalized', () => {
    assert.strictEqual(
      matchRedditUrl('https://www.reddit.com/r/example/new/.rss?limit=100&after=t3_x&utm_source=y')
        ?.query,
      'limit=100',
    );
    assert.strictEqual(
      matchRedditUrl('https://www.reddit.com/r/example/top?t=ALL&limit=500&show=all')?.query,
      'limit=100&t=all&show=all',
    );
    assert.strictEqual(
      matchRedditUrl('https://www.reddit.com/r/example/?geo_filter=gb')?.query,
      'geo_filter=GB',
    );
    assert.strictEqual(
      matchRedditUrl('https://www.reddit.com/user/example_poster/submitted?sort=top&t=month')
        ?.query,
      'sort=top&t=month',
    );
  });

  it("matches a user's posts", () => {
    assert.deepStrictEqual(matchRedditUrl('https://www.reddit.com/user/Example_Poster/submitted/.rss'), {
      platform: 'reddit',
      kind: 'user',
      value: 'example_poster',
      sort: 'new',
      query: '',
    });
    assert.partialDeepStrictEqual(matchRedditUrl('https://www.reddit.com/u/example_poster/submitted'), {
      kind: 'user',
    });
  });

  it('leaves other URLs to the plain fetch path', () => {
    for (const url of [
      'https://www.reddit.com/user/example_poster/.rss',
      'https://www.reddit.com/r/example/comments/abc123/a_self_post/.rss',
      'https://www.reddit.com/r/example/search.rss?q=x',
      'https://www.reddit.com/r/example/best',
      'https://www.reddit.com/r/x',
      'http://www.reddit.com/r/example',
      'https://www.reddit.com.example.org/r/example',
      'https://example.com/r/example',
      'not a url',
    ]) {
      assert.strictEqual(matchRedditUrl(url), null, url);
    }
  });

  it('canonicalizes to a working public .rss URL', () => {
    assert.strictEqual(
      canonicalRedditUrl('https://old.reddit.com/r/Example/'),
      'https://www.reddit.com/r/example/.rss',
    );
    assert.strictEqual(
      canonicalRedditUrl('https://reddit.com/r/example/top.json?t=month'),
      'https://www.reddit.com/r/example/top/.rss?t=month',
    );
    assert.strictEqual(
      canonicalRedditUrl('https://www.reddit.com/r/example/new/.rss?limit=100'),
      'https://www.reddit.com/r/example/new/.rss?limit=100',
    );
    assert.strictEqual(
      canonicalRedditUrl('https://www.reddit.com/u/example_poster/submitted'),
      'https://www.reddit.com/user/example_poster/submitted/.rss',
    );
    assert.strictEqual(canonicalRedditUrl('https://example.com/'), null);
  });
});

describe('Reddit adapter', () => {
  const identity = matchRedditUrl('https://www.reddit.com/r/example/new/.rss') as RedditIdentity;
  const adapter = (httpGet: ReturnType<typeof fakeHttp>['httpGet']) =>
    createRedditAdapterDefinition().create({ httpGet, userAgent: 'IceSignal/test' });

  it("reads the listing with the owner's grant and builds a JSON Feed", async () => {
    const { calls, httpGet } = fakeHttp([{ body: JSON.stringify(LISTING) }]);

    const { document } = await adapter(httpGet).fetchFeedDocument(identity, {
      bearerToken: 'grant-token',
    });
    const feed = JSON.parse(document);

    assert.strictEqual(calls[0]!.url, 'https://oauth.reddit.com/r/example/new?limit=25&raw_json=1');
    assert.strictEqual(calls[0]!.options?.headers?.authorization, 'Bearer grant-token');
    assert.strictEqual(calls[0]!.options?.headers?.['user-agent'], 'IceSignal/test');
    assert.strictEqual(feed.version, 'https://jsonfeed.org/version/1.1');
    assert.strictEqual(feed.title, 'r/example (new)');
    // The ids are the fullnames Reddit's Atom feed uses, so existing feeds
    // keep their article IDs.
    assert.deepStrictEqual(
      feed.items.map((item: { id: string }) => item.id),
      ['t3_abc123', 't3_def456'],
    );
    assert.partialDeepStrictEqual(feed.items[0], {
      url: 'https://www.reddit.com/r/example/comments/abc123/a_self_post/',
      title: 'A self post',
      date_published: '2026-12-30T09:00:00.000Z',
      authors: [{ name: '/u/example_poster' }],
      tags: ['example'],
      _reddit: { score: 12, num_comments: 3, flair: 'News' },
    });
    assert.match(feed.items[0].content_html, /<p>Body<\/p>/);
    assert.match(feed.items[0].content_html, /\/u\/example_poster/);
    assert.strictEqual(feed.items[0].external_url, undefined);
    assert.partialDeepStrictEqual(feed.items[1], {
      external_url: 'https://example.com/article',
      image: 'https://example.com/thumb.jpg',
    });
    assert.match(feed.items[1].content_html, /href="https:\/\/example.com\/article">\[link\]/);
  });

  it("passes the URL's listing parameters to the API", async () => {
    const { calls, httpGet } = fakeHttp([
      { body: JSON.stringify(LISTING) },
      { body: JSON.stringify(LISTING) },
    ]);
    const top = matchRedditUrl('https://www.reddit.com/r/example/top?t=year')!;
    const busy = matchRedditUrl('https://www.reddit.com/r/example/new/.rss?limit=100')!;

    await adapter(httpGet).fetchFeedDocument(top, { bearerToken: 'grant-token' });
    await adapter(httpGet).fetchFeedDocument(busy, { bearerToken: 'grant-token' });

    assert.strictEqual(
      calls[0]!.url,
      'https://oauth.reddit.com/r/example/top?t=year&limit=25&raw_json=1',
    );
    assert.strictEqual(calls[1]!.url, 'https://oauth.reddit.com/r/example/new?limit=100&raw_json=1');
  });

  it('sends the conditional headers and reports a 304 as not modified', async () => {
    const { calls, httpGet } = fakeHttp([
      { body: ATOM, headers: new Map([['etag', '"v1"'], ['last-modified', 'Wed, 30 Dec 2026 09:00:00 GMT']]) },
      { ok: false, status: 304, headers: new Map([['etag', '"v1"']]) },
    ]);

    const first = await adapter(httpGet).fetchFeedDocument(identity);
    const second = await adapter(httpGet).fetchFeedDocument(identity, {
      conditional: { ifNoneMatch: '"v1"', ifModifiedSince: 'Wed, 30 Dec 2026 09:00:00 GMT' },
    });

    assert.deepStrictEqual(
      { etag: first.etag, lastModified: first.lastModified, notModified: first.notModified },
      { etag: '"v1"', lastModified: 'Wed, 30 Dec 2026 09:00:00 GMT', notModified: undefined },
    );
    assert.strictEqual(calls[1]!.options?.headers?.['if-none-match'], '"v1"');
    assert.strictEqual(
      calls[1]!.options?.headers?.['if-modified-since'],
      'Wed, 30 Dec 2026 09:00:00 GMT',
    );
    assert.strictEqual(second.notModified, true);
    assert.strictEqual(second.etag, '"v1"');
  });

  it('sends the operator\'s Reddit User-Agent when set', async () => {
    const { calls, httpGet } = fakeHttp([{ body: ATOM }]);

    await createRedditAdapterDefinition({ userAgent: 'linux:example-icesignal:v0.1.0 (by /u/example_operator)' })
      .create({ httpGet, userAgent: 'IceSignal/test' })
      .fetchFeedDocument(identity);

    assert.strictEqual(
      calls[0]!.options?.headers?.['user-agent'],
      'linux:example-icesignal:v0.1.0 (by /u/example_operator)',
    );
  });

  it("passes Reddit's public feed through unchanged without a grant", async () => {
    const { calls, httpGet } = fakeHttp([{ body: ATOM }]);

    const { document } = await adapter(httpGet).fetchFeedDocument(identity);

    assert.strictEqual(calls[0]!.url, 'https://www.reddit.com/r/example/new/.rss');
    assert.strictEqual(calls[0]!.options?.headers?.authorization, undefined);
    assert.strictEqual(document, ATOM);
  });

  it('falls back to the public feed when the grant is rejected', async () => {
    const { calls, httpGet } = fakeHttp([{ ok: false, status: 401 }, { body: ATOM }]);

    const { document } = await adapter(httpGet).fetchFeedDocument(identity, {
      bearerToken: 'expired',
    });

    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[1]!.url, publicRssUrl(identity));
    assert.strictEqual(document, ATOM);
  });

  it('maps rate limits onto a 429 with the time until reset', async () => {
    const { httpGet } = fakeHttp([
      {
        ok: false,
        status: 429,
        headers: new Map([
          ['x-ratelimit-remaining', '0.0'],
          ['x-ratelimit-reset', '240'],
        ]),
      },
    ]);

    await assert.rejects(
      adapter(httpGet).fetchFeedDocument(identity, { bearerToken: 'grant-token' }),
      (err) => {
        assert.ok(err instanceof PlatformProviderFetchError);
        assert.strictEqual(err.statusCode, 429);
        assert.deepStrictEqual(err.rateLimit, { retryAfterSeconds: 240 });

        return true;
      },
    );
  });

  it('maps other errors onto BAD_STATUS_CODE, and odd bodies onto PARSE_ERROR', async () => {
    const forbidden = fakeHttp([{ ok: false, status: 403 }]);

    await assert.rejects(
      adapter(forbidden.httpGet).fetchFeedDocument(identity, { bearerToken: 'grant-token' }),
      (err) => {
        assert.ok(err instanceof PlatformProviderFetchError);
        assert.strictEqual(err.requestStatus, RequestStatus.BAD_STATUS_CODE);
        assert.strictEqual(err.statusCode, 403);
        assert.strictEqual(err.rateLimit, undefined);

        return true;
      },
    );

    const notAListing = fakeHttp([{ body: '{"kind":"t5"}' }]);

    await assert.rejects(
      adapter(notAListing.httpGet).fetchFeedDocument(identity, { bearerToken: 'grant-token' }),
      (err) => {
        assert.ok(err instanceof PlatformProviderFetchError);
        assert.strictEqual(err.requestStatus, RequestStatus.PARSE_ERROR);

        return true;
      },
    );
  });
});

describe('redditRateLimitRetryAfter', () => {
  it('reads Retry-After, then the reset seconds, then a minute', () => {
    assert.strictEqual(redditRateLimitRetryAfter(429, new Map([['retry-after', '30']])), 30);
    assert.strictEqual(
      redditRateLimitRetryAfter(403, new Map([['x-ratelimit-remaining', '0'], ['x-ratelimit-reset', '90']])),
      90,
    );
    assert.strictEqual(redditRateLimitRetryAfter(429, new Map()), 60);
  });

  it('leaves other responses alone', () => {
    assert.strictEqual(redditRateLimitRetryAfter(403, new Map([['x-ratelimit-remaining', '5.0']])), undefined);
    assert.strictEqual(redditRateLimitRetryAfter(404, new Map()), undefined);
    assert.strictEqual(redditRateLimitRetryAfter(200, new Map([['x-ratelimit-remaining', '0']])), undefined);
  });
});
