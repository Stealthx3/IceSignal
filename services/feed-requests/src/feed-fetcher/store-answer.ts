import { STORAGE_TIMEOUT_MS, withTimeout } from '../shared/utils/with-timeout';
import type { PartitionedRequestsStore } from '../stores/postgres/partitioned-requests-store';
import type { PartitionedRequestInsert } from './types';

/**
 * Stores an answer while its request holds a place. Postgres ends a statement
 * that takes too long, so slow writes don't pile up on the few connections. The
 * wait itself also ends, for a server that doesn't answer at all.
 */
export const storeAnswer = (
  store: Pick<PartitionedRequestsStore, 'flushInserts'>,
  answer: PartitionedRequestInsert,
) =>
  withTimeout(
    store.flushInserts([answer], { statementTimeoutMs: STORAGE_TIMEOUT_MS }),
    `Storing the answer of ${answer.url}`,
  );
