// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { after, before, describe, it } from "node:test";
import assert from "node:assert";
import {
  createAppTestContext,
  type AppTestContext,
} from "../helpers/test-context";
import { generateSnowflake, generateTestId } from "../helpers/test-id";
import { FeedConnectionDisabledCode } from "../../src/repositories/shared/enums";

// The enforce-limits script on a self-hosted instance: supporters are off, so
// the supporter list it enforces from is empty.
describe("enforce-limits with supporters off", () => {
  let ctx: AppTestContext;

  before(async () => {
    ctx = await createAppTestContext({
      configOverrides: { BACKEND_API_ENABLE_SUPPORTERS: false },
    });
  });

  after(async () => {
    await ctx.teardown();
  });

  const createFeedWithWebhook = () =>
    ctx.container.userFeedRepository.create({
      title: "Feed with a webhook",
      url: `https://example.com/feed-${generateTestId()}.xml`,
      user: { id: generateTestId(), discordUserId: generateSnowflake() },
      connections: {
        discordChannels: [
          {
            id: generateTestId(),
            name: "webhook-connection",
            details: {
              webhook: { id: "webhook-1", token: "token", guildId: "guild-1" },
              embeds: [],
              formatter: {},
            },
          } as never,
        ],
      },
    });

  const getDisabledCode = async (feedId: string) => {
    const feed = await ctx.container.userFeedRepository.findById(feedId);

    return feed?.connections.discordChannels[0]?.disabledCode;
  };

  it("leaves webhook connections on, where enforcing the empty list turns them off", async () => {
    const feed = await createFeedWithWebhook();

    await assert.rejects(
      ctx.container.scheduleHandlerService.enforceUserFeedLimits(),
      /BACKEND_API_ENABLE_SUPPORTERS is off/,
    );
    assert.strictEqual(await getDisabledCode(feed.id), undefined);

    // What the script did before it refused: the danger the guard prevents.
    const benefits =
      await ctx.container.supportersService.getBenefitsOfAllDiscordUsers();
    assert.deepStrictEqual(benefits, []);
    await ctx.container.userFeedsService.enforceAllUserFeedLimits([]);
    assert.strictEqual(
      await getDisabledCode(feed.id),
      FeedConnectionDisabledCode.NotPaidSubscriber,
    );
  });
});
