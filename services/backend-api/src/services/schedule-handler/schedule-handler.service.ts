import type { UrlFetchTrigger } from "@icesignal/contracts";
import type { Config } from "../../config";
import type { LimitsService } from "../limits/limits.service";
import type { UsersService } from "../users/users.service";
import type { MessageBrokerService } from "../message-broker/message-broker.service";
import type {
  IUserFeedRepository,
  RefreshRateSyncInput,
  FeedForSlotOffsetRecalculation,
  ScheduledFeedForClockScheduling,
} from "../../repositories/interfaces/user-feed.types";
import type { SlotWindow } from "../../shared/types/slot-window.types";
import type { BulkRetryableFeed } from "../../repositories/interfaces/user-feed.types";
import {
  SCHEDULED_BATCH_RATE_SECONDS,
  SCHEDULER_WINDOW_SIZE_MS,
} from "../../shared/constants/scheduler.constants";
import { selectDueScheduledFeeds } from "../../shared/utils/scheduled-feed-computation";
import { calculateSlotOffsetMs } from "../../shared/utils/fnv1a-hash";
import { decrypt } from "../../shared/utils/decrypt";
import { isRedditFeedUrl } from "../../shared/utils/is-reddit-feed-url";
import {
  pickFeedCredentialSource,
  type FeedCredentialSource,
} from "../../shared/utils/get-feed-request-lookup-details";
import { UserExternalCredentialType } from "../../repositories/shared/enums";
import logger from "../../infra/logger";

export interface ScheduleHandlerServiceDeps {
  config: Config;
  limitsService: LimitsService;
  usersService: UsersService;
  userFeedRepository: IUserFeedRepository;
  messageBrokerService: MessageBrokerService;
  now?: () => number;
}

interface UrlBatchItem {
  url: string;
  usePlatformProvider?: boolean;
  saveToObjectStorage?: boolean;
  lookupKey?: string;
  headers?: Record<string, string>;
  // Marks a bulk-retry fetch; see the url.fetch-batch contract (ADR-011) for
  // what the consumer bypasses.
  force?: boolean;
  // Request metadata for clock-scheduled fetches (ADR-009): the batch entry is
  // stamped with the occurrence it fulfills and copied through to the
  // completed event. Interval fetches carry no trigger.
  trigger?: UrlFetchTrigger;
}

const URL_BATCH_SIZE = 25;

export class ScheduleHandlerService {
  private readonly defaultRefreshRateSeconds: number;

  constructor(private readonly deps: ScheduleHandlerServiceDeps) {
    this.defaultRefreshRateSeconds =
      deps.config.BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES * 60;

    if (!deps.config.BACKEND_API_ENCRYPTION_KEY_HEX) {
      logger.warn(
        "No encryption key configured — encrypted reddit grants cannot be decrypted and keyed reddit feeds will idle instead of fetching",
      );
    }
  }

  async emitUrlRequestBatchEvent(data: {
    rateSeconds: number;
    data: Array<UrlBatchItem>;
  }): Promise<void> {
    await this.deps.messageBrokerService.publishUrlFetchBatch(data);
    logger.debug("Successfully emitted url request batch event");
  }

  async runMaintenanceOperations(): Promise<void> {
    const refreshRates: RefreshRateSyncInput = {
      refreshRateSeconds: this.deps.limitsService.refreshRateSeconds,
      premiumFloorSeconds:
        this.deps.config.BACKEND_API_PREMIUM_FEEDS_MIN_REFRESH_RATE_SECONDS,
    };

    await this.deps.usersService.syncLookupKeys();
    // Slot offsets first: this finds the feeds whose stored rate is about to
    // change.
    await this.recalculateSlotOffsets(
      this.deps.userFeedRepository.iterateFeedsForRefreshRateSync(refreshRates),
    );
    await this.deps.userFeedRepository.syncRefreshRates(refreshRates);
    await this.deps.userFeedRepository.syncMaxDailyArticles(
      this.deps.limitsService.maxDailyArticles,
    );

    logger.info("Maintenance operations completed");
  }

  async handleRefreshRate(
    refreshRateSeconds: number,
    {
      urlsHandler,
    }: {
      urlsHandler: (data: Array<UrlBatchItem>) => Promise<void>;
    },
  ): Promise<void> {
    const urlsToDebug = await this.deps.userFeedRepository.findDebugFeedUrls();
    const slotWindow = this.calculateCurrentSlotWindow(refreshRateSeconds);

    let urlBatch: UrlBatchItem[] = [];

    for await (const { url, isMeteredPlatformFeed } of this.deps.userFeedRepository.iterateUrlsForRefreshRate(
      refreshRateSeconds,
      slotWindow,
    )) {
      if (!url) {
        continue;
      }

      // Reddit fetches through the owner's grant only; a reddit feed that
      // lost its lookup key (dead credential) must idle here, not fetch its
      // raw URL — reddit serves nothing anonymously anymore. With Reddit
      // connections off (BACKEND_API_ENABLE_REDDIT_ACCOUNTS), Reddit feeds
      // are plain .rss feeds and fetch like any other.
      if (this.redditAccountsEnabled() && isRedditFeedUrl(url)) {
        continue;
      }

      if (urlsToDebug.has(url)) {
        logger.info(
          `DEBUG: Schedule handler pushing url ${url} for ${refreshRateSeconds}s refresh rate`,
        );
      }

      urlBatch.push({
        url,
        usePlatformProvider: isMeteredPlatformFeed,
        saveToObjectStorage: urlsToDebug.has(url),
      });

      if (urlBatch.length === URL_BATCH_SIZE) {
        await urlsHandler(urlBatch);
        urlBatch = [];
      }
    }

    for await (const {
      url,
      isMeteredPlatformFeed,
      feedRequestLookupKey,
      workspaceId,
      users,
      workspaces,
    } of this.deps.userFeedRepository.iterateFeedsWithLookupKeysForRefreshRate(
      refreshRateSeconds,
      slotWindow,
    )) {
      let item: UrlBatchItem | null;

      try {
        item = this.resolveLookupKeyBatchItem({
          url,
          usePlatformProvider: isMeteredPlatformFeed,
          feedRequestLookupKey,
          workspaceId,
          users,
          workspaces,
          saveToObjectStorage: urlsToDebug.has(url),
        });
      } catch (err) {
        // One feed with an undecryptable credential must not kill the sweep.
        logger.warn(
          `Failed to resolve credentials for feed url ${url}, skipping`,
          { error: (err as Error).message },
        );

        continue;
      }

      if (!item) {
        continue;
      }

      urlBatch.push(item);

      if (urlBatch.length === URL_BATCH_SIZE) {
        await urlsHandler(urlBatch);
        urlBatch = [];
      }
    }

    if (urlBatch.length > 0) {
      await urlsHandler(urlBatch);
    }
  }

  /**
   * Clock branch of the scheduler loop (ADR-009): fires each scheduled-mode
   * feed once per scheduled local minute, at the URL's hash-derived delay slot
   * within the jitter window after that minute. Due feeds are selected by the
   * pure scheduled-feed-computation (timezone wall clock, catch-up bound,
   * once-per-scheduled-time guard input, hot-minute spreading), grouped by URL
   * into the same batch shape as the interval path, and stamped with a
   * scheduled trigger carrying the scheduled time.
   */
  async handleScheduledFeeds(): Promise<void> {
    const nowMs = this.deps.now ? this.deps.now() : Date.now();
    const urlsToDebug = await this.deps.userFeedRepository.findDebugFeedUrls();

    const scheduledFeeds: ScheduledFeedForClockScheduling[] = [];

    for await (const feed of this.deps.userFeedRepository.iterateScheduledFeedsForClockScheduling()) {
      scheduledFeeds.push(feed);
    }

    const dueFeeds = selectDueScheduledFeeds(scheduledFeeds, nowMs);

    if (dueFeeds.length === 0) {
      return;
    }

    const batchItems: UrlBatchItem[] = [];
    // Plain feeds sharing a URL and scheduled time collapse into one entry;
    // the fetch is the batching unit, not the feed.
    const entriesByUrl = new Map<string, UrlBatchItem>();

    for (const { feed, scheduledAt } of dueFeeds) {
      if (feed.feedRequestLookupKey) {
        let item: UrlBatchItem | null;

        try {
          item = this.resolveLookupKeyBatchItem({
            url: feed.url,
            usePlatformProvider: feed.isMeteredPlatformFeed,
            feedRequestLookupKey: feed.feedRequestLookupKey,
            workspaceId: feed.workspaceId,
            users: feed.users,
            workspaces: feed.workspaces,
            saveToObjectStorage: urlsToDebug.has(feed.url),
            trigger: { kind: "scheduled", occurredAt: scheduledAt },
          });
        } catch (err) {
          // One feed with an undecryptable credential must not kill the
          // whole clock tick.
          logger.warn(
            `Failed to resolve credentials for scheduled feed ${feed.id}, skipping`,
            { error: (err as Error).message },
          );

          continue;
        }

        if (!item) {
          continue;
        }

        batchItems.push(item);

        continue;
      }

      const mapKey = `${feed.url}|${scheduledAt}`;

      // Same credential rule as the interval path: a keyless reddit feed has
      // no usable grant, so it must idle instead of fetching its raw URL
      // (unless Reddit connections are off).
      if (this.redditAccountsEnabled() && isRedditFeedUrl(feed.url)) {
        continue;
      }

      if (!entriesByUrl.has(mapKey)) {
        entriesByUrl.set(mapKey, {
          url: feed.url,
          usePlatformProvider: feed.isMeteredPlatformFeed,
          saveToObjectStorage: urlsToDebug.has(feed.url),
          trigger: { kind: "scheduled", occurredAt: scheduledAt },
        });
      }
    }

    batchItems.push(...entriesByUrl.values());

    for (let i = 0; i < batchItems.length; i += URL_BATCH_SIZE) {
      await this.emitUrlRequestBatchEvent({
        rateSeconds: SCHEDULED_BATCH_RATE_SECONDS,
        data: batchItems.slice(i, i + URL_BATCH_SIZE),
      });
    }
  }

  private redditAccountsEnabled(): boolean {
    return this.deps.config.BACKEND_API_ENABLE_REDDIT_ACCOUNTS === true;
  }

  // Reddit feeds fetch through the redditofficial provider with the
  // credential owner's own OAuth grant: workspace feeds use only the
  // workspace connection, personal feeds only the creator's. The stored
  // access token rides the item as a Bearer header (the refresh sweep keeps
  // it fresh); the provider adapter builds the oauth listing URL from the
  // plain URL. A reddit feed without a usable credential emits nothing — the
  // feed idles until its owner connects. Non-reddit lookup-key feeds keep
  // fetching their raw URL with the stored key for request-row identity.
  private resolveLookupKeyBatchItem(input: {
    url: string;
    usePlatformProvider?: boolean;
    // Legacy rows can carry null instead of undefined for a missing key.
    feedRequestLookupKey?: string | null;
    workspaceId?: string | null;
    users?: Array<{
      externalCredentials?: FeedCredentialSource["externalCredentials"];
    }>;
    workspaces?: Array<{
      externalCredentials?: FeedCredentialSource["externalCredentials"];
    }>;
    saveToObjectStorage: boolean;
    force?: boolean;
    trigger?: UrlFetchTrigger;
  }): UrlBatchItem | null {
    let headers: Record<string, string> | undefined;

    // With Reddit connections off, a Reddit feed is a plain .rss feed: no
    // stored grant is decrypted or sent, and it keeps fetching (with its
    // lookup key, so its request history carries on). Turned back on, it
    // fetches with the grant again.
    if (this.redditAccountsEnabled() && isRedditFeedUrl(input.url)) {
      const credentials = pickFeedCredentialSource({
        feed: { workspaceId: input.workspaceId },
        user: { externalCredentials: input.users?.[0]?.externalCredentials },
        workspace: input.workspaces?.[0],
      });
      const encryptedToken = credentials.externalCredentials?.find(
        (cred) => cred.type === UserExternalCredentialType.Reddit,
      )?.data?.accessToken;
      const decryptionKey =
        this.deps.config.BACKEND_API_ENCRYPTION_KEY_HEX;

      if (!decryptionKey || !encryptedToken) {
        return null;
      }

      headers = {
        Authorization: `Bearer ${decrypt(encryptedToken, decryptionKey)}`,
      };
    }

    return {
      url: input.url,
      usePlatformProvider: input.usePlatformProvider,
      lookupKey: input.feedRequestLookupKey ?? undefined,
      headers,
      saveToObjectStorage: input.saveToObjectStorage,
      ...(input.force ? { force: true } : {}),
      ...(input.trigger ? { trigger: input.trigger } : {}),
    };
  }

  /**
   * Publishes forced (bulk-retry) fetch batches for expired feeds (ADR-011):
   * lookup-key feeds carry their stored lookup key for row identity,
   * duplicate URLs collapse to one entry, and each refresh rate gets its own
   * batch so the request worker's per-rate lock scoping stays intact.
   */
  async emitForcedFetchBatches(
    workspaceId: string,
    feeds: BulkRetryableFeed[],
  ): Promise<number> {
    const resolved = new Map<
      string,
      {
        url: string;
        lookupKey?: string;
        headers?: Record<string, string>;
        rateSeconds: number;
      }
    >();

    for (const feed of feeds) {
      const item: UrlBatchItem | null = this.resolveLookupKeyBatchItem({
        url: feed.url,
        feedRequestLookupKey: feed.feedRequestLookupKey,
        workspaceId,
        users: feed.users,
        workspaces: feed.workspaces,
        saveToObjectStorage: false,
        force: true,
      });

      if (!item) {
        continue;
      }

      const key = `${item.url}|${item.lookupKey ?? ""}`;

      if (!resolved.has(key)) {
        resolved.set(key, {
          url: item.url,
          lookupKey: item.lookupKey,
          headers: item.headers,
          // Legacy rows can lack the field; the schema default never backfilled.
          rateSeconds: feed.refreshRateSeconds ?? this.defaultRefreshRateSeconds,
        });
      }
    }

    const byRate = new Map<
      number,
      Array<{ url: string; lookupKey?: string; headers?: Record<string, string>; force: true }>
    >();

    for (const entry of resolved.values()) {
      const batch = byRate.get(entry.rateSeconds) ?? [];

      batch.push({
        url: entry.url,
        ...(entry.lookupKey ? { lookupKey: entry.lookupKey } : {}),
        ...(entry.headers ? { headers: entry.headers } : {}),
        force: true,
      });
      byRate.set(entry.rateSeconds, batch);
    }

    for (const [rateSeconds, data] of byRate) {
      await this.emitUrlRequestBatchEvent({ rateSeconds, data });
    }

    return resolved.size;
  }

  private async recalculateSlotOffsets(
    feeds: AsyncIterable<
      FeedForSlotOffsetRecalculation & { newRefreshRateSeconds: number }
    >,
  ): Promise<void> {
    const BATCH_SIZE = 1000;
    let batch: Array<{ feedId: string; slotOffsetMs: number }> = [];

    for await (const feed of feeds) {
      const effectiveRate =
        feed.userRefreshRateSeconds ?? feed.newRefreshRateSeconds;
      batch.push({
        feedId: feed.id,
        slotOffsetMs: calculateSlotOffsetMs(feed.url, effectiveRate),
      });

      if (batch.length >= BATCH_SIZE) {
        await this.deps.userFeedRepository.bulkUpdateSlotOffsets(batch);
        batch = [];
      }
    }

    if (batch.length > 0) {
      await this.deps.userFeedRepository.bulkUpdateSlotOffsets(batch);
    }
  }

  private calculateCurrentSlotWindow(refreshRateSeconds: number): SlotWindow {
    const refreshRateMs = refreshRateSeconds * 1000;
    const nowMs = this.deps.now ? this.deps.now() : Date.now();
    const cyclePositionMs = nowMs % refreshRateMs;
    const windowEndMs = cyclePositionMs + SCHEDULER_WINDOW_SIZE_MS;

    return {
      windowStartMs: cyclePositionMs,
      windowEndMs,
      wrapsAroundInterval: windowEndMs > refreshRateMs,
      refreshRateMs,
    };
  }
}
