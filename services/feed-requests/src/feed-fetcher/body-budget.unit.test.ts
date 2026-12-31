import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createBodyBudget, createBodyLease } from './body-budget';

describe('createBodyBudget', () => {
  it('makes what does not fit wait its turn', async () => {
    const budget = createBodyBudget(10);
    const started: string[] = [];
    const reserve = async (name: string, bytes: number) => {
      const release = await budget.reserve(bytes);
      started.push(name);

      return release;
    };

    const releaseA = await reserve('a', 6);
    const b = reserve('b', 6);
    // Would fit beside "a", but must not overtake "b".
    const c = reserve('c', 2);
    await tick();
    assert.deepEqual(started, ['a']);

    releaseA();
    releaseA();
    const releaseB = await b;
    await c;
    assert.deepEqual(started, ['a', 'b', 'c']);

    // Giving bytes back twice must not free them twice.
    const d = reserve('d', 4);
    await tick();
    assert.deepEqual(started, ['a', 'b', 'c']);
    releaseB();
    await d;
  });

  it('gives back what a request gets only after it failed', async () => {
    const budget = createBodyBudget(10);
    const releaseFirst = await budget.reserve(10);
    const lease = createBodyLease(budget);
    const waiting = lease.reserve(10);
    lease.release();
    releaseFirst();
    await waiting;

    (await budget.reserve(10))();
  });

  it('lets a body larger than the budget through on its own', async () => {
    const budget = createBodyBudget(10);
    const release = await budget.reserve(50);
    const next = budget.reserve(1);
    let started = false;
    void next.then(() => {
      started = true;
    });
    await tick();
    assert.equal(started, false);

    release();
    await next;
  });
});
