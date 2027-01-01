// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import {
  createAppTestContext,
  type AppTestContext,
} from "../helpers/test-context";
import { generateSnowflake } from "../helpers/test-id";
import logger from "../../src/infra/logger";
import { BillingRecordsMongooseRepository } from "../../src/repositories/mongoose/billing-records.mongoose.repository";
import { warnAboutOldBillingSettings } from "../../src/shared/utils/old-billing";

// What an instance that took payments through Paddle still has.
describe("What paid plans left behind", () => {
  let ctx: AppTestContext;

  const paddleCustomer = {
    customerId: "customer-1",
    email: "billing@example.com",
    subscription: { id: "subscription-1", status: "ACTIVE" },
  };
  const loggedIds = {
    paddleCustomerId: "customer-1",
    paddleSubscriptionId: "subscription-1",
  };

  before(async () => {
    ctx = await createAppTestContext();
  });

  after(async () => {
    await ctx.teardown();
  });

  async function seedUser() {
    const discordUserId = generateSnowflake();
    await ctx.container.userRepository.create({
      discordUserId,
      email: `${discordUserId}@example.com`,
    });

    return { discordUserId, user: await ctx.asUser(discordUserId) };
  }

  async function seedWorkspace() {
    const { discordUserId, user } = await seedUser();
    await ctx.connection.collection("users").updateOne(
      { discordUserId },
      {
        $set: {
          "featureFlags.workspaces": true,
          verifiedEmail: `verified-${discordUserId}@example.com`,
          verifiedEmailVerifiedAt: new Date(),
        },
      },
    );
    const slug = `ws-${randomUUID().slice(0, 18)}`;
    const res = await user.fetch("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: "Workspace", slug }),
    });
    const body = (await res.json()) as { result: { id: string } };
    assert.strictEqual(res.status, 201, JSON.stringify(body));

    return { user, slug, id: body.result.id };
  }

  // Runs the action and returns what it logged as a warning with Paddle IDs.
  async function collectPaddleWarnings(action: () => Promise<void>) {
    const warn = mock.method(logger, "warn", () => undefined);

    try {
      await action();

      return warn.mock.calls
        .map((call) => call.arguments[1])
        .filter((meta) => meta && "paddleCustomerId" in meta);
    } finally {
      warn.mock.restore();
    }
  }

  // Runs the action and returns the warnings' texts.
  function collectWarningTexts(action: () => void) {
    const warn = mock.method(logger, "warn", () => undefined);

    try {
      action();

      return warn.mock.calls.map((call) => String(call.arguments[0]));
    } finally {
      warn.mock.restore();
    }
  }

  it("refuses to delete records without a Discord ID", async () => {
    const patrons = ctx.connection.collection("patrons");
    const { insertedId } = await patrons.insertOne({ name: "no Discord ID" });

    for (const id of ["", undefined as unknown as string]) {
      await assert.rejects(
        new BillingRecordsMongooseRepository(ctx.connection).deleteAllForUser(
          id,
        ),
        /A Discord ID is needed/,
      );
    }

    assert.ok(await patrons.findOne({ _id: insertedId }));
  });

  it("logs a workspace's Paddle IDs, and nothing else, when it is deleted", async () => {
    const { user, slug, id } = await seedWorkspace();
    await ctx.connection
      .collection("workspaces")
      .updateOne({ _id: new Types.ObjectId(id) }, { $set: { paddleCustomer } });

    const warnings = await collectPaddleWarnings(async () => {
      const res = await user.fetch(`/api/v1/workspaces/${slug}`, {
        method: "DELETE",
      });
      assert.strictEqual(res.status, 204);
    });

    assert.deepStrictEqual(warnings, [loggedIds]);
    assert.strictEqual(
      await ctx.connection
        .collection("workspaces")
        .findOne({ _id: new Types.ObjectId(id) }),
      null,
    );
  });

  it("logs no Paddle IDs when a workspace without them is deleted", async () => {
    const { user, slug } = await seedWorkspace();

    const warnings = await collectPaddleWarnings(async () => {
      const res = await user.fetch(`/api/v1/workspaces/${slug}`, {
        method: "DELETE",
      });
      assert.strictEqual(res.status, 204);
    });

    assert.deepStrictEqual(warnings, []);
  });

  it("deletes an account with an active subscription and its supporter record, and logs the IDs", async () => {
    const { discordUserId, user } = await seedUser();
    const supporters = ctx.connection.collection<{ _id: string }>("supporters");
    await supporters.insertOne({
      _id: discordUserId,
      paddleCustomer,
    } as { _id: string });

    const warnings = await collectPaddleWarnings(async () => {
      const res = await user.fetch("/api/v1/account/@me", {
        method: "DELETE",
        body: JSON.stringify({}),
      });
      assert.strictEqual(res.status, 204, await res.text());
    });

    assert.deepStrictEqual(warnings, [loggedIds]);
    assert.strictEqual(
      await ctx.container.userRepository.findByDiscordId(discordUserId),
      null,
    );
    assert.strictEqual(await supporters.findOne({ _id: discordUserId }), null);
  });

  it("names the old settings once at startup, without their values", () => {
    const texts = collectWarningTexts(() =>
      warnAboutOldBillingSettings({
        BACKEND_API_ENABLE_SUPPORTERS: "true",
        BACKEND_API_PADDLE_KEY: "test-paddle-key",
      }),
    );

    assert.strictEqual(texts.length, 1);
    assert.match(
      texts[0]!,
      /BACKEND_API_ENABLE_SUPPORTERS, BACKEND_API_PADDLE_KEY\./,
    );
    assert.doesNotMatch(texts[0]!, /test-paddle-key/);
  });

  it("says nothing at startup when the old settings are absent, empty or off", () => {
    assert.deepStrictEqual(
      collectWarningTexts(() => {
        warnAboutOldBillingSettings({});
        warnAboutOldBillingSettings({
          BACKEND_API_ENABLE_SUPPORTERS: "false",
          BACKEND_API_PADDLE_KEY: "",
        });
      }),
      [],
    );
  });
});
