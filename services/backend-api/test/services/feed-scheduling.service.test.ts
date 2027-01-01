import { describe, it } from "node:test";
import assert from "node:assert";
import { FeedSchedulingService } from "../../src/services/feed-scheduling/feed-scheduling.service";
import type { Config } from "../../src/config";
import type { IFeedScheduleRepository } from "../../src/repositories/interfaces/feed-schedule.types";

describe("FeedSchedulingService", { concurrency: true }, () => {
  const defaultRefreshRateMinutes = 10;
  const mockConfig = {
    BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES: defaultRefreshRateMinutes,
  } as Config;

  describe("getRefreshRatesOfFeeds", () => {
    const sampleFeedDetails = [
      {
        id: "1",
        url: "https://example.com",
        guild: "guild-1",
      },
    ];

    it("returns the default refresh rate without schedules", async () => {
      const mockFeedScheduleRepository: IFeedScheduleRepository = {
        findAllExcludingDefault: async () => [],
      };

      const service = new FeedSchedulingService({
        config: mockConfig,
        feedScheduleRepository: mockFeedScheduleRepository,
      });

      const refreshRates =
        await service.getRefreshRatesOfFeeds(sampleFeedDetails);

      assert.strictEqual(refreshRates[0]!, service.defaultRefreshRateSeconds);
    });

    it("returns the refresh rate of the schedule that matches the keywords", async () => {
      const mockSchedules = [
        {
          id: "schedule-1",
          name: "test-schedule",
          keywords: [sampleFeedDetails[0]!.url],
          feeds: [],
          refreshRateMinutes: 1,
        },
      ];

      const mockFeedScheduleRepository: IFeedScheduleRepository = {
        findAllExcludingDefault: async () => mockSchedules,
      };

      const service = new FeedSchedulingService({
        config: mockConfig,
        feedScheduleRepository: mockFeedScheduleRepository,
      });

      const refreshRates =
        await service.getRefreshRatesOfFeeds(sampleFeedDetails);

      assert.strictEqual(
        refreshRates[0]!,
        mockSchedules[0]!.refreshRateMinutes * 60,
      );
    });

    it("returns the refresh rate of the schedule that matches the feed id", async () => {
      const mockSchedules = [
        {
          id: "schedule-1",
          name: "test-schedule",
          keywords: [],
          feeds: [sampleFeedDetails[0]!.id],
          refreshRateMinutes: 1,
        },
      ];

      const mockFeedScheduleRepository: IFeedScheduleRepository = {
        findAllExcludingDefault: async () => mockSchedules,
      };

      const service = new FeedSchedulingService({
        config: mockConfig,
        feedScheduleRepository: mockFeedScheduleRepository,
      });

      const refreshRates =
        await service.getRefreshRatesOfFeeds(sampleFeedDetails);

      assert.strictEqual(
        refreshRates[0]!,
        mockSchedules[0]!.refreshRateMinutes * 60,
      );
    });

    it("returns the default refresh rate if no schedules match keywords or feeds", async () => {
      const mockSchedules = [
        {
          id: "schedule-1",
          name: "test-schedule",
          keywords: ["not-a-match-for-anything"],
          feeds: [],
          refreshRateMinutes: 1,
        },
      ];

      const mockFeedScheduleRepository: IFeedScheduleRepository = {
        findAllExcludingDefault: async () => mockSchedules,
      };

      const service = new FeedSchedulingService({
        config: mockConfig,
        feedScheduleRepository: mockFeedScheduleRepository,
      });

      const refreshRates =
        await service.getRefreshRatesOfFeeds(sampleFeedDetails);

      assert.strictEqual(refreshRates[0]!, service.defaultRefreshRateSeconds);
    });
  });
});
