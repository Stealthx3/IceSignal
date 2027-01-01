import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { UserFeedDisabledCode } from "../../src/repositories/shared/enums";
import { FeedLimitReachedException } from "../../src/shared/exceptions/user-feeds.exceptions";
import { createUserFeedsHarness } from "../helpers/user-feeds.harness";

describe("Workspace feed limit", () => {
  const harness = createUserFeedsHarness();

  before(() => harness.setup());
  after(() => harness.teardown());

  it("blocks enabling a workspace feed via update when the workspace is at its limit", async () => {
    const ctx = await harness.createContext({ workspaceMaxFeeds: 1 });
    const workspace = await ctx.createWorkspace();

    await ctx.createWorkspaceFeed(workspace.id);
    const disabled = await ctx.createWorkspaceFeed(workspace.id);
    await ctx.setDisabledCode(disabled.id, UserFeedDisabledCode.Manual);

    await assert.rejects(
      ctx.service.updateFeedById(
        { id: disabled.id },
        { disabledCode: null },
      ),
      FeedLimitReachedException,
    );
  });
});
