import { describe, expect, it } from "vitest";
import { getErrorMessageForArticleRequestStatus } from "./getErrorMessageForArticleRequestStatus";
import { getPreviewErrorMessage } from "../components/FeedCard/getPreviewErrorMessage";
import { UserFeedArticleRequestStatus, UserFeedRequestSchema } from "../types";
import translation from "../../../locales/en-us/translation.json";

describe("a feed over the size limit", () => {
  it("names the setting instead of a general error", () => {
    expect(
      getErrorMessageForArticleRequestStatus(UserFeedArticleRequestStatus.RefusedLargeFeed).ref,
    ).toBe("common.apiErrors.feedTooLarge");
    expect(translation.common.apiErrors.feedTooLarge).toContain("FEED_REQUESTS_MAX_FEED_SIZE_MB");
    expect(getPreviewErrorMessage("REFUSED_LARGE_FEED")).toContain(
      "FEED_REQUESTS_MAX_FEED_SIZE_MB",
    );
  });

  it("does not break the request history", async () => {
    const request = {
      id: "1",
      url: "https://example.com/feed.xml",
      status: "REFUSED_LARGE_FEED",
      createdAt: 1,
      createdAtIso: "2026-01-01T00:00:00.000Z",
      headers: null,
      response: { statusCode: null, headers: null },
    };

    await expect(UserFeedRequestSchema.validate(request)).resolves.toMatchObject({
      status: "REFUSED_LARGE_FEED",
    });
  });
});
