import { test, expect, type Page } from "../../fixtures/test-fixtures";
import type { Locator } from "@playwright/test";
import { getDiscordUserIdFromPage } from "../../helpers/paddle-db";
import {
  enableWorkspacesFeatureInDb,
  setVerifiedEmailInDb,
  getUserMongoIdFromDiscordId,
  seedWorkspaceWithMembershipsInDb,
  seedWorkspaceFeedsInDb,
} from "../../helpers/workspaces-db";
import { MOCK_RSS_FEED_URL } from "../../helpers/constants";

// The feed limit refuses the next feed and never turns a feed off or on by
// itself. Turned-off feeds hold no slot, so the feeds are seeded directly: the
// API would refuse to add more than the limit. The stack runs with
// BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS=5 (docker-compose.e2e.yml).

const WORKSPACE_FEED_LIMIT = 5;

async function waitForAuthenticatedApp(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: "Account settings" })).toBeVisible({
    timeout: 15000,
  });
}

async function clickFeedCheckbox(page: Page, feedTitle: string) {
  // Chakra v3 renders a visual control over the checkbox input; force-click the
  // input layer (same idiom as bulk-toggle-feeds.spec.ts). A table refetch can
  // re-render the row and drop the selection, so verify it registered (an
  // unselected feed silently disables the menu action under test).
  const checkbox = page.getByRole("checkbox", {
    name: `Check feed ${feedTitle} for bulk actions`,
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await checkbox.scrollIntoViewIfNeeded();
    await checkbox.click({ force: true });
    try {
      await expect(checkbox).toBeChecked({ timeout: 2000 });
      return;
    } catch {
      // re-click — the row re-rendered underneath the click
    }
  }
  await expect(checkbox).toBeChecked();
}

function feedRow(page: Page, feedTitle: string): Locator {
  return page.getByRole("row").filter({
    has: page.getByRole("link", { name: feedTitle, exact: true }),
  });
}

// Pointer clicks on Ark menu items flake while the menu is animating/repositioning
// ("element is not stable"); keyboard navigation is the reliable idiom (see
// bulk-toggle-feeds.spec.ts keyboard test). Opens the Feed Actions menu, walks the
// highlight to the target item with ArrowDown, and activates it with Enter.
async function chooseFeedAction(page: Page, itemText: string) {
  const trigger = page.getByRole("button", { name: "Feed Actions" });
  const menu = page.getByRole("menu");

  // A just-opened menu can be closed underneath us by a page re-render (e.g.
  // the feed-list refetch right after navigation), and until Ark moves focus
  // onto the menu content, Enter hits the trigger and toggles it shut. Re-open
  // until the menu is open AND focused, then it's safe to drive with keys.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await trigger.focus();
    await page.keyboard.press("Enter");
    try {
      await expect(menu).toBeVisible({ timeout: 5000 });
      await expect(menu).toBeFocused({ timeout: 3000 });
      break;
    } catch {
      await page.keyboard.press("Escape");
    }
  }
  await expect(menu).toBeFocused();

  // Ark highlights the first enabled item on open; wait for that before walking,
  // or an early ArrowDown skips past it.
  await expect(page.locator('[role="menuitem"][data-highlighted]')).toBeVisible({
    timeout: 10000,
  });

  const item = page.getByRole("menuitem").filter({ hasText: itemText });
  for (let i = 0; i < 12; i += 1) {
    if ((await item.getAttribute("data-highlighted")) !== null) break;
    await page.keyboard.press("ArrowDown");
  }
  await expect(item).toHaveAttribute("data-highlighted", "", { timeout: 5000 });
  await page.keyboard.press("Enter");
}

test.describe("Workspace feed limit", () => {
  test("refuses to turn feeds on at the limit, changes no other feed, and lets a person turn one on when there is room", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    await page.goto("/feeds");
    await waitForAuthenticatedApp(page);

    const discordUserId = await getDiscordUserIdFromPage(page);

    await enableWorkspacesFeatureInDb(discordUserId);
    await setVerifiedEmailInDb(discordUserId, `verified-${discordUserId}@example.com`);

    const selfUserId = await getUserMongoIdFromDiscordId(discordUserId);
    const workspaceName = `E2E Limit WS ${Date.now()}`;
    const { workspaceId, slug } = await seedWorkspaceWithMembershipsInDb({
      workspaceName,
      selfUserId,
      selfRole: "owner",
    });

    // 5 feeds on (the limit), one a person turned off and one an earlier limit
    // turned off.
    await seedWorkspaceFeedsInDb({
      workspaceId,
      userId: selfUserId,
      discordUserId,
      feeds: [
        { title: "Oldest Feed", url: MOCK_RSS_FEED_URL },
        ...Array.from({ length: WORKSPACE_FEED_LIMIT - 1 }, (_, i) => ({
          title: `Filler Feed ${i + 1}`,
          url: MOCK_RSS_FEED_URL,
        })),
        { title: "Paused Feed", url: MOCK_RSS_FEED_URL, disabledCode: "MANUAL" },
        { title: "Limited Feed", url: MOCK_RSS_FEED_URL, disabledCode: "EXCEEDED_FEED_LIMIT" },
      ],
    });

    // Enter the workspace through the switcher and anchor on the committed scope.
    await page.reload();
    await waitForAuthenticatedApp(page);
    await page.getByRole("button", { name: /Switch workspace/ }).click();
    await page.getByRole("menuitemradio", { name: workspaceName }).click();
    await expect(page).toHaveURL(new RegExp(`/workspaces/${slug}/feeds$`), { timeout: 15000 });
    await expect(
      page.getByRole("button", { name: `Switch workspace, current: ${workspaceName}` }),
    ).toBeVisible({ timeout: 15000 });

    await expect(page.getByRole("table")).toBeVisible({ timeout: 15000 });
    await expect(feedRow(page, "Paused Feed").getByLabel("Manually disabled")).toBeVisible({
      timeout: 10000,
    });
    await expect(
      feedRow(page, "Limited Feed").getByLabel("Turned off by an earlier limit"),
    ).toBeVisible();

    // Neither fits, so the whole action is refused and names both feeds.
    await clickFeedCheckbox(page, "Paused Feed");
    await clickFeedCheckbox(page, "Limited Feed");
    await chooseFeedAction(page, "Enable");

    const confirmDialog = page.getByRole("alertdialog");
    await expect(confirmDialog).toBeVisible({ timeout: 10000 });
    await confirmDialog.getByRole("button", { name: "Confirm", exact: true }).click();

    const refusal = page.getByRole("alert").filter({ hasText: "Failed to enable feeds." });
    await expect(refusal).toContainText("The limit is 5 feeds, and 5 are in use.", {
      timeout: 30000,
    });
    await expect(refusal).toContainText("Paused Feed");
    await expect(refusal).toContainText("Limited Feed");

    // Reload so the rows come from the server, not from a stale list.
    await page.reload();
    await expect(page.getByRole("table")).toBeVisible({ timeout: 15000 });
    await expect(feedRow(page, "Oldest Feed").getByLabel("Ok")).toBeVisible({ timeout: 10000 });
    await expect(feedRow(page, "Paused Feed").getByLabel("Manually disabled")).toBeVisible();

    // Room appears, and the limited feed still stays off until a person acts.
    await clickFeedCheckbox(page, "Filler Feed 1");
    await chooseFeedAction(page, "Delete");

    const deleteDialog = page.getByRole("alertdialog");
    await expect(deleteDialog).toBeVisible({ timeout: 10000 });
    await deleteDialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Successfully deleted 1 feed." }),
    ).toBeVisible({ timeout: 30000 });

    await page.reload();
    await expect(page.getByRole("table")).toBeVisible({ timeout: 15000 });
    await expect(
      feedRow(page, "Limited Feed").getByLabel("Turned off by an earlier limit"),
    ).toBeVisible({ timeout: 10000 });

    // The feed's own page gives the reason and the way back on. (Chakra v3
    // Alert.Root renders without role=alert, so match the copy itself.)
    await page.getByRole("link", { name: "Limited Feed", exact: true }).click();
    await expect(page.getByText("This feed was turned off by an earlier limit")).toBeVisible({
      timeout: 15000,
    });
    await page.getByRole("button", { name: "Re-enable", exact: true }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Successfully re-enabled feed" }),
    ).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("This feed was turned off by an earlier limit")).toHaveCount(0);
  });
});
