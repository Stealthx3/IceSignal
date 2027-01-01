// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import type { Config } from "../../config";
import type { IUserFeedLimitOverrideRepository } from "../../repositories/interfaces/user-feed-limit-override.types";
import type { LimitsScope } from "./limits-scope";

export interface FeedLimits {
  // Feeds the person or workspace may have turned on.
  maxFeeds: number;
  // Articles each of their feeds may deliver per day.
  maxDailyArticles: number;
  // How often a feed is checked when nobody chose a rate for it.
  refreshRateSeconds: number;
  // The fastest rate that can be chosen for a feed.
  minimumRefreshRateSeconds: number;
}

export interface LimitsServiceDeps {
  config: Config;
  userFeedLimitOverrideRepository: IUserFeedLimitOverrideRepository;
}

// The limits an operator sets for their instance. They are the same for
// everyone, except that one person's feed limit can be raised with a row in
// `userfeedlimitoverride`.
export class LimitsService {
  readonly maxUserFeeds: number;
  readonly maxWorkspaceFeeds: number;
  readonly maxDailyArticles: number;
  readonly refreshRateSeconds: number;
  readonly minimumRefreshRateSeconds: number;

  constructor(private readonly deps: LimitsServiceDeps) {
    const { config } = deps;

    this.maxUserFeeds = config.BACKEND_API_DEFAULT_MAX_USER_FEEDS;
    this.maxWorkspaceFeeds =
      config.BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS ?? Number.MAX_SAFE_INTEGER;
    this.maxDailyArticles = config.BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT;
    this.refreshRateSeconds =
      config.BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES * 60;
    this.minimumRefreshRateSeconds =
      config.BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES === undefined
        ? this.refreshRateSeconds
        : config.BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES * 60;
  }

  async getFeedLimits(scope: LimitsScope): Promise<FeedLimits> {
    return {
      maxFeeds:
        scope.scope === "workspace"
          ? this.maxWorkspaceFeeds
          : await this.getMaxUserFeeds(scope.discordUserId),
      maxDailyArticles: this.maxDailyArticles,
      refreshRateSeconds: this.refreshRateSeconds,
      minimumRefreshRateSeconds: this.minimumRefreshRateSeconds,
    };
  }

  async getMaxUserFeeds(discordUserId: string): Promise<number> {
    const override =
      await this.deps.userFeedLimitOverrideRepository.findById(discordUserId);

    return Math.max(
      0,
      this.maxUserFeeds + (override?.additionalUserFeeds ?? 0),
    );
  }
}
