// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert";
import { loadConfig, type Config } from "../../src/config";
import { LimitsService } from "../../src/services/limits/limits.service";
import { getLimitsScope } from "../../src/services/limits/limits-scope";

const DISCORD_USER_ID = "user-1";

function createService(
  config: Partial<Config> = {},
  additionalUserFeeds?: number,
) {
  return new LimitsService({
    config: {
      BACKEND_API_DEFAULT_MAX_USER_FEEDS: 20,
      BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT: 300,
      BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES: 10,
      ...config,
    } as Config,
    userFeedLimitOverrideRepository: {
      findById: async (id: string) =>
        additionalUserFeeds === undefined ? null : { id, additionalUserFeeds },
    } as never,
  });
}

describe("LimitsService", () => {
  it("gives a person the instance's limits", async () => {
    assert.deepStrictEqual(
      await createService().getFeedLimits(
        getLimitsScope(undefined, DISCORD_USER_ID),
      ),
      {
        maxFeeds: 20,
        maxDailyArticles: 300,
        refreshRateSeconds: 600,
        minimumRefreshRateSeconds: 600,
      },
    );
  });

  it("adds a person's override, and never goes below zero", async () => {
    assert.strictEqual(
      await createService({}, 5).getMaxUserFeeds(DISCORD_USER_ID),
      25,
    );
    assert.strictEqual(
      await createService({}, -50).getMaxUserFeeds(DISCORD_USER_ID),
      0,
    );
  });

  it("does not limit a workspace's feeds unless a limit is set", async () => {
    const scope = getLimitsScope("workspace-1", DISCORD_USER_ID);

    assert.strictEqual(
      (await createService({}, 5).getFeedLimits(scope)).maxFeeds,
      Number.MAX_SAFE_INTEGER,
    );
    assert.strictEqual(
      (
        await createService({
          BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS: 3,
        }).getFeedLimits(scope)
      ).maxFeeds,
      3,
    );
  });

  it("uses the fastest allowed rate when one is set", async () => {
    const service = createService({
      BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES: 2,
    });

    assert.strictEqual(service.refreshRateSeconds, 600);
    assert.strictEqual(service.minimumRefreshRateSeconds, 120);
  });
});

describe("the limit settings", () => {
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
  const limits = [
    "BACKEND_API_DEFAULT_MAX_USER_FEEDS",
    "BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS",
    "BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT",
    "BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES",
    "BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES",
  ];

  beforeEach(() => {
    for (const name of limits) {
      delete process.env[name];
    }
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

  it("has high limits when nothing is set", () => {
    const config = loadConfig();

    assert.strictEqual(config.BACKEND_API_DEFAULT_MAX_USER_FEEDS, 10000);
    assert.strictEqual(
      config.BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS,
      undefined,
    );
    assert.strictEqual(config.BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT, 100000);
    assert.strictEqual(
      config.BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES,
      undefined,
    );
  });

  it("treats an empty limit as unset", () => {
    process.env.BACKEND_API_DEFAULT_MAX_USER_FEEDS = "";
    process.env.BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT = "";
    process.env.BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS = "";
    process.env.BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES = "";

    const config = loadConfig();

    assert.strictEqual(config.BACKEND_API_DEFAULT_MAX_USER_FEEDS, 10000);
    assert.strictEqual(config.BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT, 100000);
    assert.strictEqual(
      config.BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS,
      undefined,
    );
    assert.strictEqual(
      config.BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES,
      undefined,
    );
  });

  it("refuses a limit that would allow nothing or isn't a whole number", () => {
    for (const name of [
      "BACKEND_API_DEFAULT_MAX_USER_FEEDS",
      "BACKEND_API_DEFAULT_MAX_WORKSPACE_FEEDS",
      "BACKEND_API_MAX_DAILY_ARTICLES_DEFAULT",
    ]) {
      for (const value of ["0", "-1", "1.5", "many"]) {
        process.env[name] = value;

        assert.throws(
          () => loadConfig(),
          new RegExp(`${name}: must be `),
          `${name}=${value}`,
        );
      }

      process.env[name] = "1";
      assert.doesNotThrow(() => loadConfig());
      delete process.env[name];
    }
  });

  it("refuses a fastest rate that is slower than the default", () => {
    process.env.BACKEND_API_DEFAULT_REFRESH_RATE_MINUTES = "10";
    process.env.BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES = "20";

    assert.throws(
      () => loadConfig(),
      /BACKEND_API_MINIMUM_REFRESH_RATE_MINUTES: must not be longer/,
    );
  });

  it("ignores the settings of the removed paid plans", () => {
    process.env.BACKEND_API_ENABLE_SUPPORTERS = "true";
    process.env.BACKEND_API_PADDLE_URL = "https://paddle.example.com";
    process.env.BACKEND_API_SUBSCRIPTIONS_ENABLED = "true";

    assert.doesNotThrow(() => loadConfig());
  });
});
