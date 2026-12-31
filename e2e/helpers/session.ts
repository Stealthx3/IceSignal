import type { Page } from "@playwright/test";

export async function getDiscordUserIdFromPage(page: Page): Promise<string> {
  const response = await page.request.get("/api/v1/discord-users/@me");
  const data = (await response.json()) as { id: string };
  return data.id;
}
