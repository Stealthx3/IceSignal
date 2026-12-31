// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  createSourceAdapterRegistry,
  ICESIGNAL_PROVIDER,
  redactUrl,
  type SourceAdapterDefinition,
} from './registry';
import { buildSourceAdapterRegistry } from '.';
import { createPlatformProviderRouter } from '../platform-providers/router';

const exampleAdapter: SourceAdapterDefinition = {
  kind: 'example',
  match(url) {
    const parsed = new URL(url);

    if (parsed.hostname !== 'feeds.example.com') {
      return null;
    }

    return { platform: 'ignored', kind: 'channel', value: parsed.pathname.slice(1) };
  },
  canonicalUrl(url) {
    return url.replace(/\/+$/, '');
  },
  create: ({ httpGet }) => ({
    async fetchFeedDocument(identity) {
      const res = await httpGet(`https://api.example.com/${identity.value}`);

      return { document: await res.text() };
    },
  }),
};

describe('createSourceAdapterRegistry', () => {
  it('treats an adapter whose match() throws as no match', () => {
    const throwing: SourceAdapterDefinition = {
      ...exampleAdapter,
      kind: 'throwing',
      match() {
        throw new Error('bad URL');
      },
      canonicalUrl() {
        throw new Error('bad URL');
      },
    };
    const { matchUrl, canonicalUrl } = createSourceAdapterRegistry([
      throwing,
      exampleAdapter,
    ]);

    assert.deepStrictEqual(matchUrl('https://feeds.example.com/news'), {
      platform: 'example',
      kind: 'channel',
      value: 'news',
    });
    assert.strictEqual(matchUrl('https://other.example.org/'), null);
    assert.strictEqual(
      canonicalUrl('https://feeds.example.com/news/'),
      'https://feeds.example.com/news',
    );
  });

  it('returns null when canonicalUrl() throws', () => {
    const { canonicalUrl } = createSourceAdapterRegistry([
      {
        ...exampleAdapter,
        canonicalUrl() {
          throw new Error('bad URL');
        },
      },
    ]);

    assert.strictEqual(canonicalUrl('https://feeds.example.com/news'), null);
  });

  it('matches URLs, with the source kind as the platform', () => {
    const { matchUrl, kinds } = createSourceAdapterRegistry([exampleAdapter]);

    assert.deepStrictEqual(kinds, ['example']);
    assert.deepStrictEqual(matchUrl('https://feeds.example.com/news'), {
      platform: 'example',
      kind: 'channel',
      value: 'news',
    });
    assert.strictEqual(matchUrl('https://other.example.com/news'), null);
  });

  it('canonicalizes only URLs an adapter matches', () => {
    const { canonicalUrl } = createSourceAdapterRegistry([exampleAdapter]);

    assert.strictEqual(
      canonicalUrl('https://feeds.example.com/news/'),
      'https://feeds.example.com/news',
    );
    assert.strictEqual(canonicalUrl('https://other.example.com/news/'), null);
  });

  it('registers each adapter as the default provider of its kind', async () => {
    const { registry, matchUrl } = createSourceAdapterRegistry([exampleAdapter]);

    assert.deepStrictEqual(registry.defaults, { example: ICESIGNAL_PROVIDER });

    const requested: string[] = [];
    const router = createPlatformProviderRouter({
      matchPlatform: matchUrl,
      platformProviderRegistry: registry,
      httpGet: async (url) => {
        requested.push(url);

        return {
          ok: true,
          status: 200,
          headers: new Map(),
          text: async () => '{"version":"https://jsonfeed.org/version/1.1","items":[]}',
        };
      },
    });

    const route = router.route('https://feeds.example.com/news');

    assert.ok(route);
    const doc = await route.adapter.fetchFeedDocument(route.identity);

    assert.deepStrictEqual(requested, ['https://api.example.com/news']);
    assert.match(doc.document, /jsonfeed/);
    assert.strictEqual(router.route('https://other.example.com/'), null);
  });

  it('refuses a kind registered twice', () => {
    assert.throws(
      () => createSourceAdapterRegistry([exampleAdapter, exampleAdapter]),
      /registered twice/,
    );
  });

  it('ships the GitHub and Reddit adapters', () => {
    const shipped = buildSourceAdapterRegistry();

    assert.deepStrictEqual(shipped.kinds, ['github', 'reddit']);
    assert.strictEqual(shipped.matchUrl('https://example.com/'), null);
  });
});

describe('redactUrl', () => {
  it('drops credentials, query and fragment', () => {
    const withCredentials = new URL('https://feeds.example.com/news?token=abc#top');
    withCredentials.username = 'reader';
    withCredentials.password = 'hunter2';

    assert.strictEqual(redactUrl(withCredentials.toString()), 'https://feeds.example.com/news');
    assert.strictEqual(redactUrl('not a url'), '<unparseable URL>');
  });
});
