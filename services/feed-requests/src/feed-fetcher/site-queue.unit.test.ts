import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createSiteQueue, SiteBusyError } from './site-queue';

describe('createSiteQueue', { timeout: 10_000 }, () => {
  it('runs two pages of a site at a time and leaves other sites alone', async () => {
    const queue = createSiteQueue({ pauseMs: 1 });
    const running = new Map<string, number>();
    const most = new Map<string, number>();
    const page = (site: string) =>
      queue.run(site, async () => {
        running.set(site, (running.get(site) ?? 0) + 1);
        most.set(site, Math.max(most.get(site) ?? 0, running.get(site)!));
        await sleep(20);
        running.set(site, running.get(site)! - 1);
      });

    const busy = Promise.all(Array.from({ length: 6 }, () => page('a.test')));
    const start = Date.now();
    await page('b.test');
    assert.ok(Date.now() - start < 55, 'b.test waited for a.test');
    await busy;

    assert.equal(most.get('a.test'), 2);
  });

  it('pauses after each page, also when it failed', async () => {
    const queue = createSiteQueue({ maxAtOnce: 1, pauseMs: 100 });
    await assert.rejects(
      queue.run('a.test', async () => {
        throw new Error('failed');
      }),
      /failed/,
    );
    const start = Date.now();
    await queue.run('a.test', async () => {});

    assert.ok(Date.now() - start >= 90);
  });

  it('gives up on a page that waits too long, and only on that one', async () => {
    const queue = createSiteQueue({ maxAtOnce: 1, pauseMs: 1, maxWaitMs: 50 });
    let finish!: () => void;
    const first = queue.run(
      'a.test',
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await assert.rejects(
      queue.run('a.test', async () => assert.fail('must not run')),
      SiteBusyError,
    );

    finish();
    await first;
    assert.equal(await queue.run('a.test', async () => 'ok'), 'ok');
  });
});
