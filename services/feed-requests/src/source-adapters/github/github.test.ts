// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  canonicalGitHubUrl,
  createGitHubAdapterDefinition,
  matchGitHubUrl,
} from '.';
import { RequestStatus } from '../../feed-fetcher/types';
import {
  PlatformProviderFetchError,
  type PlatformHttpOptions,
  type PlatformHttpResponse,
} from '../../platform-providers/types';

// Synthetic API responses in GitHub's shape; no real repository.
const RELEASES = [
  {
    id: 302,
    html_url: 'https://github.com/example-org/example-app/releases/tag/v2.0.0-rc.1',
    tag_name: 'v2.0.0-rc.1',
    name: '',
    body_html: '<p>Release candidate</p>',
    draft: false,
    prerelease: true,
    created_at: '2026-12-20T09:00:00Z',
    published_at: '2026-12-20T10:00:00Z',
    author: { login: 'example-bot' },
  },
  {
    id: 301,
    html_url: 'https://github.com/example-org/example-app/releases/tag/v1.0.0',
    tag_name: 'v1.0.0',
    name: 'Version 1.0',
    body: 'Plain <notes>',
    draft: false,
    prerelease: false,
    created_at: '2026-12-01T09:00:00Z',
    published_at: '2026-12-01T10:00:00Z',
    author: null,
  },
  {
    id: 303,
    html_url: 'https://github.com/example-org/example-app/releases/tag/untagged',
    tag_name: 'v3.0.0',
    name: 'Draft',
    draft: true,
    prerelease: false,
    created_at: '2026-12-25T09:00:00Z',
    published_at: null,
  },
];

const TAGS = [
  { name: 'v1.0.1', commit: { sha: 'aaaaaaa' } },
  { name: 'v1.0.0', commit: { sha: 'bbbbbbb' } },
];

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

describe('matchGitHubUrl', () => {
  it('matches repositories, releases and tags', () => {
    assert.partialDeepStrictEqual(matchGitHubUrl('https://github.com/example-org/example-app'), {
      platform: 'github',
      kind: 'releases',
      value: 'example-org/example-app',
    });
    assert.partialDeepStrictEqual(
      matchGitHubUrl('https://www.github.com/example-org/example-app/releases/'),
      { kind: 'releases' },
    );
    assert.partialDeepStrictEqual(
      matchGitHubUrl('https://github.com/example-org/example-app.git/tags'),
      { kind: 'tags', repo: 'example-app' },
    );
  });

  it('leaves other URLs to the plain fetch path', () => {
    for (const url of [
      'https://github.com/example-org/example-app/releases.atom',
      'https://github.com/example-org/example-app/issues',
      'https://github.com/example-org/example-app/releases/tag/v1.0.0',
      'https://github.com/example-org',
      'https://github.com/settings/profile',
      'http://github.com/example-org/example-app',
      'https://gist.github.com/example-org/example-app',
      'not a url',
    ]) {
      assert.strictEqual(matchGitHubUrl(url), null, url);
    }
  });

  it('canonicalizes to the explicit releases or tags URL', () => {
    assert.strictEqual(
      canonicalGitHubUrl('https://www.github.com/example-org/example-app'),
      'https://github.com/example-org/example-app/releases',
    );
    assert.strictEqual(canonicalGitHubUrl('https://example.com/x'), null);
  });
});

describe('GitHub adapter', () => {
  const identity = matchGitHubUrl('https://github.com/example-org/example-app')!;
  const tagIdentity = matchGitHubUrl('https://github.com/example-org/example-app/tags')!;

  it('turns releases into a JSON Feed document, skipping drafts', async () => {
    const { calls, httpGet } = fakeHttp([
      {
        body: JSON.stringify(RELEASES),
        headers: new Map([['etag', '"r1"'], ['cache-control', 'public, max-age=60']]),
      },
    ]);
    const adapter = createGitHubAdapterDefinition().create({ httpGet, userAgent: 'IceSignal/test' });

    const { document, freshnessSeconds } = await adapter.fetchFeedDocument(identity);
    const feed = JSON.parse(document);

    assert.strictEqual(
      calls[0]!.url,
      'https://api.github.com/repos/example-org/example-app/releases?per_page=30',
    );
    assert.strictEqual(calls[0]!.options?.headers?.['user-agent'], 'IceSignal/test');
    assert.strictEqual(calls[0]!.options?.headers?.authorization, undefined);
    assert.strictEqual(freshnessSeconds, 60);
    assert.strictEqual(feed.version, 'https://jsonfeed.org/version/1.1');
    assert.strictEqual(feed.title, 'Releases · example-org/example-app');
    assert.deepStrictEqual(
      feed.items.map((item: { id: string }) => item.id),
      ['github-release:302', 'github-release:301'],
    );
    assert.partialDeepStrictEqual(feed.items[0], {
      title: 'v2.0.0-rc.1',
      content_html: '<p>Release candidate</p>',
      date_published: '2026-12-20T10:00:00Z',
      authors: [{ name: 'example-bot' }],
      tags: ['prerelease'],
      _github: { tag_name: 'v2.0.0-rc.1', prerelease: true },
    });
    assert.partialDeepStrictEqual(feed.items[1], {
      title: 'Version 1.0',
      content_html: '<pre>Plain &lt;notes&gt;</pre>',
    });
  });

  it('turns tags into a JSON Feed document', async () => {
    const { calls, httpGet } = fakeHttp([{ body: JSON.stringify(TAGS) }]);
    const adapter = createGitHubAdapterDefinition({ token: 'test-token' }).create({ httpGet });

    const feed = JSON.parse((await adapter.fetchFeedDocument(tagIdentity)).document);

    assert.strictEqual(
      calls[0]!.url,
      'https://api.github.com/repos/example-org/example-app/tags?per_page=30',
    );
    assert.strictEqual(calls[0]!.options?.headers?.authorization, 'Bearer test-token');
    assert.deepStrictEqual(feed.items[0], {
      id: 'github-tag:v1.0.1',
      url: 'https://github.com/example-org/example-app/releases/tag/v1.0.1',
      title: 'v1.0.1',
      _github: { repository: 'example-org/example-app', tag_name: 'v1.0.1', sha: 'aaaaaaa' },
    });
  });

  it('sends If-None-Match and reuses the last document on 304', async () => {
    const { calls, httpGet } = fakeHttp([
      { body: JSON.stringify(RELEASES), headers: new Map([['etag', '"r1"']]) },
      { ok: false, status: 304 },
    ]);
    const adapter = createGitHubAdapterDefinition().create({ httpGet });

    const first = await adapter.fetchFeedDocument(identity);
    const second = await adapter.fetchFeedDocument(identity);

    assert.strictEqual(calls[0]!.options?.headers?.['if-none-match'], undefined);
    assert.strictEqual(calls[1]!.options?.headers?.['if-none-match'], '"r1"');
    assert.strictEqual(second.document, first.document);
  });

  it('maps API errors onto BAD_STATUS_CODE with the status', async () => {
    const { httpGet } = fakeHttp([{ ok: false, status: 404 }]);
    const adapter = createGitHubAdapterDefinition().create({ httpGet });

    await assert.rejects(adapter.fetchFeedDocument(identity), (err) => {
      assert.ok(err instanceof PlatformProviderFetchError);
      assert.strictEqual(err.requestStatus, RequestStatus.BAD_STATUS_CODE);
      assert.strictEqual(err.statusCode, 404);

      return true;
    });
  });

  it('maps a malformed body onto PARSE_ERROR', async () => {
    const { httpGet } = fakeHttp([{ body: '{"message":"oops"}' }]);
    const adapter = createGitHubAdapterDefinition().create({ httpGet });

    await assert.rejects(adapter.fetchFeedDocument(identity), (err) => {
      assert.ok(err instanceof PlatformProviderFetchError);
      assert.strictEqual(err.requestStatus, RequestStatus.PARSE_ERROR);

      return true;
    });
  });
});
