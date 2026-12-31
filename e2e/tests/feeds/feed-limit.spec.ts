import { test, expect } from "../../fixtures/test-fixtures";
import { getDiscordUserIdFromPage } from "../../helpers/paddle-db";
import {
  getUserMongoIdFromDiscordId,
  seedPersonalFeedsInDb,
} from "../../helpers/workspaces-db";
import { MOCK_RSS_FEED_URL } from "../../helpers/constants";

test("names the feed limit when it is reached and offers no plan", async ({
  page,
}) => {
  await page.goto("/feeds");
  const discordUserId = await getDiscordUserIdFromPage(page);
  const userId = await getUserMongoIdFromDiscordId(discordUserId);
  await seedPersonalFeedsInDb({
    userId,
    discordUserId,
    feeds: Array.from({ length: 5 }, (_, index) => ({
      title: `Feed ${index + 1}`,
      url: MOCK_RSS_FEED_URL,
    })),
  });
  await page.reload();

  await page.getByRole("button", { name: "Add Feed", exact: true }).click();
  await expect(
    page.getByRole("status").filter({
      hasText: /feed limit reached \(\d+\/5\)\. remove a feed to add another/i,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /increase limits|plans|upgrade/i }),
  ).toHaveCount(0);
});
