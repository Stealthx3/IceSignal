// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { describe, it } from "node:test";
import assert from "node:assert";
import {
  sessionSaltSchema,
  sessionSecretSchema,
} from "../../src/shared/utils/session-secrets";

// The values .env.example shipped, split so that secret scanners don't report
// them here again.
const PUBLISHED_SECRET = [
  "xQ8XtBTLbc7iGtMG9nWZxdfLp8iUjFtX",
  "7F5tmQAy3QH26ixh8VcpqDR4G3bdFibe",
].join("");
const PUBLISHED_SALT = ["aq9iDxBV", "DdsrDR6m"].join("");

const messageFor = (
  schema: typeof sessionSecretSchema | typeof sessionSaltSchema,
  value: string | undefined,
) => {
  const result = schema.safeParse(value);

  return result.success ? null : result.error.issues[0]!.message;
};

describe("the session secret", () => {
  it("accepts what the suggested command makes, and the shortest the library takes", () => {
    assert.strictEqual(messageFor(sessionSecretSchema, "a1".repeat(32)), null);
    assert.strictEqual(messageFor(sessionSecretSchema, "x".repeat(32)), null);
  });

  for (const [name, value, reason] of [
    ["missing", undefined, /is not set/],
    ["empty", "", /is not set/],
    ["too short", "x".repeat(31), /too short/],
    ["the published example", PUBLISHED_SECRET, /anyone can forge sign-ins/],
    ["the published example in quotes", `"${PUBLISHED_SECRET}"`, /forge/],
  ] as Array<[string, string | undefined, RegExp]>) {
    it(`refuses a value that is ${name}, and says how to make one`, () => {
      const message = messageFor(sessionSecretSchema, value);

      assert.match(message ?? "", reason);
      assert.match(message ?? "", /openssl rand -hex 32/);
      assert.match(message ?? "", /signs in again once/);
    });
  }
});

describe("the session salt", () => {
  it("accepts what the suggested command makes", () => {
    assert.strictEqual(messageFor(sessionSaltSchema, "0123456789abcdef"), null);
  });

  for (const [name, value, reason] of [
    ["missing", undefined, /is not set/],
    ["too short", "x".repeat(15), /exactly 16/],
    ["too long", "x".repeat(17), /exactly 16/],
    ["the published example", PUBLISHED_SALT, /published/],
  ] as Array<[string, string | undefined, RegExp]>) {
    it(`refuses a value that is ${name}, and says how to make one`, () => {
      const message = messageFor(sessionSaltSchema, value);

      assert.match(message ?? "", reason);
      assert.match(message ?? "", /openssl rand -hex 8/);
    });
  }
});
