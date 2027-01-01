import type { Config } from "../../config";
import type {
  IFeedSchedule,
  IFeedScheduleRepository,
} from "../../repositories/interfaces/feed-schedule.types";
import type { FeedDetails } from "./types";

export interface FeedSchedulingServiceDeps {
  config: Config;
  feedScheduleRepository: IFeedScheduleRepository;
}

export class FeedSchedulingService {
  readonly defaultRefreshRateSeconds: number;

  constructor(private readonly deps: FeedSchedulingServiceDeps) {
    this.defaultRefreshRateSeconds =
      deps.config.BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES * 60;
  }

  async getRefreshRatesOfFeeds(feeds: FeedDetails[]): Promise<number[]> {
    const schedules =
      await this.deps.feedScheduleRepository.findAllExcludingDefault();

    return feeds.map((feed) =>
      this.getRefreshRateOfFeedFromSchedules(feed, schedules),
    );
  }

  private getRefreshRateOfFeedFromSchedules(
    feed: FeedDetails,
    schedules: IFeedSchedule[],
  ): number {
    for (const schedule of schedules) {
      if (schedule.feeds?.includes(feed.id)) {
        return schedule.refreshRateMinutes * 60;
      }

      const someKeywordMatch = schedule.keywords?.some((word) =>
        feed.url.includes(word),
      );

      if (someKeywordMatch) {
        return schedule.refreshRateMinutes * 60;
      }
    }

    return this.defaultRefreshRateSeconds;
  }
}
