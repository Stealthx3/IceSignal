// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert";
import { loadConfig, type Config } from "../../src/config";
import { getInstanceLinks } from "../../src/shared/utils/instance-links";

describe("getInstanceLinks", () => {
  const links = (config: Partial<Config>) => getInstanceLinks(config as Config);

  it("returns only the source link when nothing is set", () => {
    assert.deepStrictEqual(links({}), {
      sourceUrl: "https://github.com/Stealthx3/IceSignal",
      privacyPolicyUrl: undefined,
      termsUrl: undefined,
      supportUrl: undefined,
    });
  });

  it("links to the running release's source", () => {
    const repository = "https://github.com/Stealthx3/IceSignal";

    for (const [version, expected] of [
      ["0.1.0", `${repository}/tree/v0.1.0`],
      ["1.2.3-rc.1", `${repository}/tree/v1.2.3-rc.1`],
      ["dev", repository],
      ["main", repository],
      ["", repository],
    ]) {
      assert.strictEqual(
        links({ ICESIGNAL_VERSION: version }).sourceUrl,
        expected,
      );
    }
  });

  it("links to the operator's own source when set", () => {
    assert.strictEqual(
      links({
        ICESIGNAL_VERSION: "0.1.0",
        BACKEND_API_SOURCE_URL: "https://example.com/source",
      }).sourceUrl,
      "https://example.com/source",
    );
  });

  it("falls back to the older email privacy setting", () => {
    assert.strictEqual(
      links({ BACKEND_API_EMAIL_PRIVACY_POLICY_URL: "https://example.com/old" })
        .privacyPolicyUrl,
      "https://example.com/old",
    );
    assert.strictEqual(
      links({
        BACKEND_API_EMAIL_PRIVACY_POLICY_URL: "https://example.com/old",
        BACKEND_API_PRIVACY_POLICY_URL: "https://example.com/new",
      }).privacyPolicyUrl,
      "https://example.com/new",
    );
    assert.strictEqual(
      links({ BACKEND_API_EMAIL_PRIVACY_POLICY_URL: "javascript:alert(1)" })
        .privacyPolicyUrl,
      undefined,
    );
  });
});

describe("the instance link settings", () => {
  const saved = { ...process.env };
  const required = {
    BACKEND_API_DISCORD_BOT_TOKEN: "token",
    BACKEND_API_DISCORD_CLIENT_ID: "id",
    BACKEND_API_DISCORD_CLIENT_SECRET: "secret",
    BACKEND_API_DISCORD_REDIRECT_URI: "http://localhost/callback",
    BACKEND_API_LOGIN_REDIRECT_URI: "http://localhost",
    BACKEND_API_MONGODB_URI: "mongodb://localhost/test",
    BACKEND_API_SESSION_SECRET: "test-secret-key-32-chars-long!!!",
    BACKEND_API_SESSION_SALT: "test-salt-16-ch!",
    BACKEND_API_RABBITMQ_BROKER_URL: "amqp://localhost",
    BACKEND_API_FEED_REQUESTS_API_HOST: "http://localhost",
    BACKEND_API_FEED_REQUESTS_API_KEY: "key",
    BACKEND_API_USER_FEEDS_API_HOST: "http://localhost",
    BACKEND_API_USER_FEEDS_API_KEY: "key",
  };

  beforeEach(() => {
    Object.assign(process.env, required);
  });

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in saved)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, saved);
  });

  it("treats a missing or empty value as unset", () => {
    process.env.BACKEND_API_TERMS_URL = "";
    process.env.BACKEND_API_SOURCE_URL = "";
    delete process.env.BACKEND_API_SUPPORT_URL;

    const config = loadConfig();

    assert.strictEqual(config.BACKEND_API_TERMS_URL, undefined);
    assert.strictEqual(config.BACKEND_API_SUPPORT_URL, undefined);
    assert.match(getInstanceLinks(config).sourceUrl, /Stealthx3\/IceSignal/);
  });

  it("refuses to start with a link that isn't http(s), and names it", () => {
    process.env.BACKEND_API_SUPPORT_URL = "javascript:alert(1)";

    assert.throws(
      () => loadConfig(),
      /BACKEND_API_SUPPORT_URL: must start with http/,
    );
  });
});
