import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createPagePlaces, createPlaces, NoPlaceError } from './places';

/** Tasks that run until they are told to end, and the order they started in. */
const setUpTasks = () => {
  const started: string[] = [];
  const ends = new Map<string, () => void>();

  return {
    started,
    task: (name: string) => () => {
      started.push(name);

      return new Promise<void>((resolve) => ends.set(name, resolve));
    },
    end: async (name: string) => {
      ends.get(name)!();
      await sleep(5);
    },
  };
};

describe('createPlaces', { timeout: 10_000 }, () => {
  it('starts what waits in order, as places come free', async () => {
    const places = createPlaces(2);
    const { started, task, end } = setUpTasks();
    const all = ['a', 'b', 'c', 'd'].map((name) => places.run(task(name)));
    assert.deepEqual(started, ['a', 'b']);

    await end('b');
    assert.deepEqual(started, ['a', 'b', 'c']);
    await end('a');
    assert.deepEqual(started, ['a', 'b', 'c', 'd']);
    await end('c');
    await end('d');
    await Promise.all(all);
  });

  it('gives the place back after a failure', async () => {
    const places = createPlaces(1);
    await assert.rejects(
      places.run(async () => {
        throw new Error('failed');
      }),
      /failed/,
    );

    assert.equal(await places.run(async () => 'ok'), 'ok');
  });

  it('ends only the wait that is too long', async () => {
    const places = createPlaces(1);
    const { started, task, end } = setUpTasks();
    const first = places.run(task('first'));
    const patient = places.run(task('patient'));
    await assert.rejects(places.run(task('hurried'), 20), NoPlaceError);

    await end('first');
    await end('patient');
    await Promise.all([first, patient]);
    assert.deepEqual(started, ['first', 'patient']);
  });
});

describe('createPagePlaces', { timeout: 10_000 }, () => {
  it('starts two pages of a site and leaves places for other sites', async () => {
    const pages = createPagePlaces({ max: 3, pauseMs: 0 });
    const { started, task, end } = setUpTasks();
    const all = [
      pages.run('https://a.test/1', task('a1')),
      pages.run('https://www.a.test/2', task('a2')),
      pages.run('https://a.test/3', task('a3')),
      pages.run('https://b.test/1', task('b1')),
      pages.run('https://c.test/1', task('c1')),
    ];
    await sleep(5);
    // a3 waits for its site, c1 for one of the three places.
    assert.deepEqual(started, ['a1', 'a2', 'b1']);

    await end('b1');
    assert.deepEqual(started, ['a1', 'a2', 'b1', 'c1']);
    await end('a1');
    assert.deepEqual(started, ['a1', 'a2', 'b1', 'c1', 'a3']);
    await end('a2');
    await end('a3');
    await end('c1');
    await Promise.all(all);
  });

  it('pauses after each page of a site', async () => {
    const pages = createPagePlaces({ maxPerSite: 1, pauseMs: 100 });
    await pages.run('https://a.test/1', async () => {});
    const start = Date.now();
    await pages.run('https://a.test/2', async () => {});

    assert.ok(Date.now() - start >= 90);
  });

  it('has one time limit for the site and the total', async () => {
    const pages = createPagePlaces({ max: 1, pauseMs: 0, maxWaitMs: 50 });
    const { started, task, end } = setUpTasks();
    const first = pages.run('https://a.test/1', task('a1'));
    await assert.rejects(
      pages.run('https://b.test/1', task('b1')),
      NoPlaceError,
    );

    await end('a1');
    await first;
    const last = pages.run('https://b.test/2', task('b2'));
    await sleep(5);
    assert.deepEqual(started, ['a1', 'b2']);
    await end('b2');
    await last;
  });
});
