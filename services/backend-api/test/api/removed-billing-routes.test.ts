// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import {
  createAppTestContext,
  type AppTestContext,
} from "../helpers/test-context";
import { generateSnowflake } from "../helpers/test-id";

const REMOVED_ROUTES: Array<[method: string, path: string]> = [
  ["GET", "/subscription-products"],
  ["GET", "/subscription-products/premium-feed-policy"],
  ["POST", "/subscription-products/paddle-webhook"],
  ["POST", "/workspaces/any/billing/update"],
  ["POST", "/workspaces/any/billing/cancel"],
  ["PATCH", "/workspaces/any/billing/email"],
  ["GET", "/legal-notices"],
];

describe("Removed billing routes", { concurrency: true }, () => {
  let ctx: AppTestContext;

  before(async () => {
    ctx = await createAppTestContext();
  });

  after(async () => {
    await ctx.teardown();
  });

  for (const [method, path] of REMOVED_ROUTES) {
    it(`${method} ${path} no longer exists`, async () => {
      const user = await ctx.asUser(generateSnowflake());

      const response = await user.fetch(`/api/v1${path}`, {
        method,
        ...(method === "GET"
          ? {}
          : {
              body: "{}",
              headers: { "Content-Type": "application/json" },
            }),
      });

      assert.strictEqual(response.status, 404);
      const body = (await response.json()) as { code: string };
      assert.strictEqual(body.code, "ROUTE_NOT_FOUND");
    });
  }
});
