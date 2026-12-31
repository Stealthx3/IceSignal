import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { configSchema } from './config';

describe('request limits', () => {
  for (const [name, def] of [
    ['FEED_REQUESTS_REQUEST_TIMEOUT_MS', 15000],
    ['FEED_REQUESTS_MAX_FEED_SIZE_MB', 10],
    ['FEED_REQUESTS_MAX_ARTICLE_PAGE_SIZE_MB', 5],
    ['FEED_REQUESTS_MAX_CONCURRENT_FEEDS', 25],
    ['FEED_REQUESTS_MAX_CONCURRENT_ARTICLE_PAGES', 20],
  ] as const) {
    const parse = (value?: string) => configSchema.shape[name].safeParse(value);

    it(`${name} has a default and takes a positive number`, () => {
      assert.equal(parse(undefined).data, def);
      assert.equal(parse('').data, def);
      assert.equal(parse('20').data, 20);
    });

    for (const value of ['0', '-1', 'ten', '10MB', 'NaN', 'Infinity']) {
      it(`${name} refuses ${value}`, () => {
        assert.equal(parse(value).success, false);
      });
    }
  }

  it('refuses a fraction of a place', () => {
    const { FEED_REQUESTS_MAX_CONCURRENT_FEEDS: feeds } = configSchema.shape;

    assert.equal(feeds.safeParse('1.5').success, false);
  });

  it('refuses a timeout longer than a timer can wait', () => {
    const { FEED_REQUESTS_REQUEST_TIMEOUT_MS: timeout } = configSchema.shape;

    assert.equal(timeout.safeParse('2147483647').success, true);
    assert.equal(timeout.safeParse('2147483648').success, false);
  });
});
