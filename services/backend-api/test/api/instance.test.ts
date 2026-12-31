// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { after, before, describe, it } from "node:test";
import assert from "node:assert";
import {
  createAppTestContext,
  type AppTestContext,
} from "../helpers/test-context";

describe("GET /api/v1/instance", () => {
  let ctx: AppTestContext;

  before(async () => {
    ctx = await createAppTestContext();
  });

  after(async () => {
    await ctx.teardown();
  });

  it("gives signed-out visitors only the source link when the operator set none", async () => {
    const response = await ctx.fetch("/api/v1/instance");

    assert.strictEqual(response.status, 200);
    assert.deepStrictEqual(await response.json(), {
      result: {
        sourceUrl: "https://github.com/Stealthx3/IceSignal",
        privacyPolicyUrl: null,
        termsUrl: null,
        supportUrl: null,
      },
    });
  });
});

describe("GET /api/v1/instance with the operator's links", () => {
  let ctx: AppTestContext;

  before(async () => {
    ctx = await createAppTestContext({
      configOverrides: {
        BACKEND_API_PRIVACY_POLICY_URL: "https://example.com/privacy",
        BACKEND_API_TERMS_URL: "https://example.com/terms",
        BACKEND_API_SUPPORT_URL: "https://example.com/support",
        BACKEND_API_SOURCE_URL: "https://example.com/source",
      },
    });
  });

  after(async () => {
    await ctx.teardown();
  });

  it("returns them", async () => {
    const response = await ctx.fetch("/api/v1/instance");

    assert.deepStrictEqual(await response.json(), {
      result: {
        sourceUrl: "https://example.com/source",
        privacyPolicyUrl: "https://example.com/privacy",
        termsUrl: "https://example.com/terms",
        supportUrl: "https://example.com/support",
      },
    });
  });
});
