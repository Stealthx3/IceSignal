// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2027 IceSignal contributors
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createFetchFeedFlow } from './fetch-feed';
import { createScheduledFetchPolicies } from './scheduled-fetch';
import { fetchFeedDeliveryPreviewInputSchema } from './schemas';
import { RequestStatus } from './types';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('delivery preview and the retry backoff', () => {
  // Previews a feed with a 10-minute rate, and returns how many requests that
  // sent and what the preview got.
  async function preview(stored: {
    lastSuccessAgo: number;
    lastAttemptAgo: number;
    status: RequestStatus;
    statusCode: number;
  }) {
    const ago = (ms: number) => new Date(Date.now() - ms);
    let latest = {
      createdAt: ago(stored.lastAttemptAgo),
      status: stored.status,
      response: { statusCode: stored.statusCode, content: 'stored' },
    };
    let fetches = 0;
    const { getBackoffDecision } = createScheduledFetchPolicies({
      backoffConfig: {
        suspensionBaseMs: 4 * HOUR,
        suspensionRateMultiplier: 2,
        tier1BoundaryMs: DAY,
        tier2BoundaryMs: 3 * DAY,
        expiryMs: 14 * DAY,
        rateLimitFloorMs: HOUR,
        retryAfterClampMs: DAY,
      },
      partitionedRequestsStore: {
        getLatestRequestWithOkStatus: async () => ({
          createdAt: ago(stored.lastSuccessAgo),
          requestInitiatedAt: null,
        }),
        getLatestAttempt: async () => ({
          createdAt: latest.createdAt,
          status: latest.status,
          statusCode: latest.response.statusCode,
        }),
        getEarliestRequestCreatedAt: async () => null,
      } as never,
    });
    const flow = createFetchFeedFlow({
      cacheNamespaceSecret: 'test-secret',
      hostRateLimiter: {
        incrementUrlCount: async () => ({ isRateLimited: false }),
      },
      getBackoffDecision,
      partitionedRequestsStore: {
        flushInserts: async () => {},
        getLatestRequestAnyStatus: async () => latest,
      } as never,
      feedFetcher: {
        canReuseCachedResponse: () => true,
        decodeResponseContent: async (content: string) => content,
        fetchAndSaveResponse: async () => {
          fetches++;
          latest = {
            createdAt: new Date(),
            status: RequestStatus.OK,
            response: { statusCode: 200, content: 'fetched' },
          };

          return { request: latest };
        },
      } as never,
    });
    const { requestStatus } = await flow.fetchFeedDeliveryPreview(
      fetchFeedDeliveryPreviewInputSchema.parse({
        url: 'https://example.com/feed.xml',
        stalenessThresholdSeconds: 600,
      }),
    );

    return { fetches, requestStatus };
  }

  const failed = { status: RequestStatus.BAD_STATUS_CODE, statusCode: 500 };
  const succeeded = { status: RequestStatus.OK, statusCode: 200 };

  it('shows the stored failure while the source is left alone', async () => {
    // Two days without a success: one attempt every 6 hours.
    assert.deepEqual(
      await preview({
        ...failed,
        lastSuccessAgo: 2 * DAY,
        lastAttemptAgo: 5 * HOUR,
      }),
      { fetches: 0, requestStatus: 'BAD_STATUS_CODE' },
    );
  });

  it('leaves a source alone that asked for fewer requests', async () => {
    assert.deepEqual(
      await preview({
        status: RequestStatus.BAD_STATUS_CODE,
        statusCode: 429,
        lastSuccessAgo: 2 * HOUR,
        lastAttemptAgo: 50 * MINUTE,
      }),
      { fetches: 0, requestStatus: 'BAD_STATUS_CODE' },
    );
  });

  it('requests the source once its next attempt is due', async () => {
    assert.deepEqual(
      await preview({
        ...failed,
        lastSuccessAgo: 2 * DAY,
        lastAttemptAgo: 7 * HOUR,
      }),
      { fetches: 1, requestStatus: 'SUCCESS' },
    );
  });

  it('leaves the next round to the scheduled fetch', async () => {
    for (const last of [failed, succeeded]) {
      const { fetches } = await preview({
        ...last,
        lastSuccessAgo: 15 * MINUTE,
        lastAttemptAgo: 15 * MINUTE,
      });

      assert.equal(fetches, 0, last.status);
    }
  });

  it('requests a feed again that the scheduled fetch left out', async () => {
    // For example a feed that was turned off for weeks.
    assert.equal(
      (
        await preview({
          ...succeeded,
          lastSuccessAgo: 20 * DAY,
          lastAttemptAgo: 20 * DAY,
        })
      ).fetches,
      1,
    );
  });
});
