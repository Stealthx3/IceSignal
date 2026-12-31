import { it } from 'node:test';
import assert from 'node:assert/strict';
import { withTimeout } from './with-timeout';

it('ends the wait for storage that hangs', async () => {
  await assert.rejects(
    withTimeout(new Promise(() => {}), 'Storing', 20),
    /Storing took longer than 20ms/,
  );
  assert.equal(await withTimeout(Promise.resolve('ok'), 'Storing', 20), 'ok');
});
