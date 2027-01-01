import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import {
  createAppTestContext,
  type AppTestContext,
} from "../helpers/test-context";
import { generateSnowflake } from "../helpers/test-id";

interface UserResponse {
  result: {
    id: string;
    discordUserId: string;
    email?: string;
    preferences: Record<string, unknown>;
    featureFlags: Record<string, unknown>;
  };
}

describe("GET /api/v1/users/@me", { concurrency: true }, () => {
  describe("Authentication", { concurrency: true }, () => {
    let ctx: AppTestContext;

    before(async () => {
      ctx = await createAppTestContext();
    });

    after(async () => {
      await ctx.teardown();
    });

    it("returns 401 without authentication", async () => {
      const response = await ctx.fetch("/api/v1/users/@me");
      assert.strictEqual(response.status, 401);
    });
  });

  describe("Authenticated user without email", { concurrency: true }, () => {
    let ctx: AppTestContext;

    before(async () => {
      ctx = await createAppTestContext();
    });

    after(async () => {
      await ctx.teardown();
    });

    it("returns the user profile, without an email, plan or balance", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me");

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as {
        result: {
          id: string;
          discordUserId: string;
          email?: string;
          preferences: Record<string, unknown>;
          featureFlags: Record<string, unknown>;
          capabilities: { workspaces: boolean; redditAccounts: boolean; emailVerification: boolean };
          externalAccounts: Array<{ type: string; status: string }>;
        };
      };

      assert.ok(body.result);
      assert.strictEqual(body.result.discordUserId, discordUserId);
      assert.strictEqual(body.result.email, undefined);
      assert.deepStrictEqual(body.result.preferences, {});
      assert.deepStrictEqual(body.result.featureFlags, {});
      assert.deepStrictEqual(body.result.capabilities, {
        workspaces: false,
        redditAccounts: true,
        emailVerification: false,
      });
      for (const field of [
        "subscription",
        "creditBalance",
        "isOnPatreon",
        "enableBilling",
        "supporterFeatures",
      ]) {
        assert.ok(!(field in body.result), `${field} should be gone`);
      }
      assert.ok(Array.isArray(body.result.externalAccounts));
    });
  });
});

describe("PATCH /api/v1/users/@me", { concurrency: true }, () => {
  describe("Authentication", { concurrency: true }, () => {
    let ctx: AppTestContext;

    before(async () => {
      ctx = await createAppTestContext();
    });

    after(async () => {
      await ctx.teardown();
    });

    it("returns 401 without authentication", async () => {
      const response = await ctx.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({ preferences: { alertOnDisabledFeeds: true } }),
        headers: { "Content-Type": "application/json" },
      });
      assert.strictEqual(response.status, 401);
    });
  });

  describe("Validation", { concurrency: true }, () => {
    let ctx: AppTestContext;

    before(async () => {
      ctx = await createAppTestContext({
        configOverrides: {
          BACKEND_API_ENABLE_SUPPORTERS: true,
        },
      });
    });

    after(async () => {
      await ctx.teardown();
    });

    it("strips unknown preference fields and succeeds", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { unknownField: "value" },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
    });

    it("strips unknown nested fields in feedListSort and succeeds", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: {
            feedListSort: { key: "title", direction: "asc", unknownField: "x" },
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
    });

    it("returns 400 for invalid timezone", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { dateTimezone: "Invalid/Timezone" },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 400);
    });

    it("returns 400 for invalid locale", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { dateLocale: "invalid-locale-xyz" },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 400);
    });

    it("treats an empty lastActiveWorkspaceSlug as clearing it (AJV coerces '' to null)", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { lastActiveWorkspaceSlug: "" },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      assert.strictEqual(
        body.result.preferences.lastActiveWorkspaceSlug,
        undefined,
      );
    });

    it("returns 400 for invalid feedListSort.key", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: {
            feedListSort: { key: "invalidKey", direction: "asc" },
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 400);
    });

    it("returns 400 for invalid feedListSort.direction", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { feedListSort: { key: "title", direction: "invalid" } },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 400);
    });

    it("returns 400 with descriptive message when all columns are hidden", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: {
            feedListColumnVisibility: {
              computedStatus: false,
              title: false,
              url: false,
              createdAt: false,
              ownedByUser: false,
              refreshRateSeconds: false,
            },
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 400);
      const body = (await response.json()) as {
        code: string;
        errors: Array<{ message: string }>;
      };
      assert.strictEqual(body.code, "VALIDATION_FAILED");
      assert.ok(body.errors.length > 0);
      assert.ok(
        body.errors.some((e) =>
          e.message.includes("At least one column must be visible"),
        ),
      );
    });

    it("returns 400 for invalid status filter value", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: {
            feedListStatusFilters: { statuses: ["INVALID_STATUS"] },
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 400);
    });
  });

  describe("Success cases", { concurrency: true }, () => {
    let ctx: AppTestContext;

    before(async () => {
      ctx = await createAppTestContext({
        configOverrides: {
          BACKEND_API_ENABLE_SUPPORTERS: true,
        },
      });
    });

    after(async () => {
      await ctx.teardown();
    });

    it("updates alertOnDisabledFeeds preference", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { alertOnDisabledFeeds: true },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      assert.strictEqual(body.result.preferences.alertOnDisabledFeeds, true);
    });

    it("updates dateFormat preference", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { dateFormat: "YYYY-MM-DD HH:mm" },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      assert.strictEqual(
        body.result.preferences.dateFormat,
        "YYYY-MM-DD HH:mm",
      );
    });

    it("updates dateTimezone preference with valid timezone", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { dateTimezone: "America/New_York" },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      assert.strictEqual(
        body.result.preferences.dateTimezone,
        "America/New_York",
      );
    });

    it("updates dateLocale preference with valid locale", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { dateLocale: "en-gb" },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      assert.strictEqual(body.result.preferences.dateLocale, "en-gb");
    });

    it("updates and clears lastActiveWorkspaceSlug preference", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const setResponse = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { lastActiveWorkspaceSlug: "acme-team" },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(setResponse.status, 200);
      const setBody = (await setResponse.json()) as UserResponse;
      assert.strictEqual(
        setBody.result.preferences.lastActiveWorkspaceSlug,
        "acme-team",
      );

      const clearResponse = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { lastActiveWorkspaceSlug: null },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(clearResponse.status, 200);
      const clearBody = (await clearResponse.json()) as UserResponse;
      assert.strictEqual(
        clearBody.result.preferences.lastActiveWorkspaceSlug,
        undefined,
      );
    });

    it("updates feedListSort preference", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { feedListSort: { key: "title", direction: "desc" } },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      const sort = body.result.preferences.feedListSort as {
        key: string;
        direction: string;
      };
      assert.strictEqual(sort.key, "title");
      assert.strictEqual(sort.direction, "desc");
    });

    it("clears feedListSort preference with null", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { feedListSort: { key: "title", direction: "asc" } },
        }),
        headers: { "Content-Type": "application/json" },
      });

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { feedListSort: null },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      assert.strictEqual(body.result.preferences.feedListSort, undefined);
    });

    it("updates feedListColumnVisibility preference", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: {
            feedListColumnVisibility: {
              title: true,
              url: false,
              computedStatus: true,
            },
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      const visibility = body.result.preferences.feedListColumnVisibility as {
        title: boolean;
        url: boolean;
        computedStatus: boolean;
      };
      assert.strictEqual(visibility.title, true);
      assert.strictEqual(visibility.url, false);
      assert.strictEqual(visibility.computedStatus, true);
    });

    it("updates feedListColumnOrder preference", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: {
            feedListColumnOrder: {
              columns: ["title", "url", "createdAt"],
            },
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      const order = body.result.preferences.feedListColumnOrder as {
        columns: string[];
      };
      assert.deepStrictEqual(order.columns, ["title", "url", "createdAt"]);
    });

    it("updates feedListStatusFilters preference", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: {
            feedListStatusFilters: {
              statuses: ["OK", "REQUIRES_ATTENTION"],
            },
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      const filters = body.result.preferences.feedListStatusFilters as {
        statuses: string[];
      };
      assert.deepStrictEqual(filters.statuses, ["OK", "REQUIRES_ATTENTION"]);
    });

    it("updates feedListCompactView preference", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { feedListCompactView: true },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      assert.strictEqual(body.result.preferences.feedListCompactView, true);
    });

    it("updates feedListPageSize preference", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { feedListPageSize: 100 },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      assert.strictEqual(body.result.preferences.feedListPageSize, 100);
    });

    it("updates multiple preferences at once", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: {
            alertOnDisabledFeeds: true,
            dateFormat: "DD/MM/YYYY",
            dateTimezone: "Europe/London",
            dateLocale: "en-gb",
          },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;
      assert.strictEqual(body.result.preferences.alertOnDisabledFeeds, true);
      assert.strictEqual(body.result.preferences.dateFormat, "DD/MM/YYYY");
      assert.strictEqual(body.result.preferences.dateTimezone, "Europe/London");
      assert.strictEqual(body.result.preferences.dateLocale, "en-gb");
    });

    it("returns full user response format after update", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { alertOnDisabledFeeds: true },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as UserResponse;

      assert.ok(body.result.id);
      assert.strictEqual(body.result.discordUserId, discordUserId);
      assert.ok(body.result.featureFlags);
    });
  });
});

describe(
  "capabilities.workspaces reflects the per-user feature flag",
  { concurrency: true },
  () => {
    let ctx: AppTestContext;

    before(async () => {
      ctx = await createAppTestContext();
    });

    after(async () => {
      await ctx.teardown();
    });

    async function enableWorkspacesFlag(discordUserId: string): Promise<void> {
      await ctx.connection
        .collection("users")
        .updateOne(
          { discordUserId },
          { $set: { "featureFlags.workspaces": true } },
        );
    }

    it("GET /users/@me returns capabilities.workspaces=true when the user has the flag", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);
      await enableWorkspacesFlag(discordUserId);

      const response = await user.fetch("/api/v1/users/@me");

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as {
        result: { capabilities: { workspaces: boolean; redditAccounts: boolean; emailVerification: boolean } };
      };
      assert.deepStrictEqual(body.result.capabilities, {
        workspaces: true,
        redditAccounts: true,
        emailVerification: false,
      });
    });

    it("GET /users/@me returns capabilities.workspaces=false without the flag", async () => {
      const user = await ctx.asUser(generateSnowflake());

      const response = await user.fetch("/api/v1/users/@me");

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as {
        result: { capabilities: { workspaces: boolean; redditAccounts: boolean; emailVerification: boolean } };
      };
      assert.deepStrictEqual(body.result.capabilities, {
        workspaces: false,
        redditAccounts: true,
        emailVerification: false,
      });
    });

    it("PATCH /users/@me also returns capabilities.workspaces=true when the user has the flag", async () => {
      const discordUserId = generateSnowflake();
      const user = await ctx.asUser(discordUserId);
      await enableWorkspacesFlag(discordUserId);

      const response = await user.fetch("/api/v1/users/@me", {
        method: "PATCH",
        body: JSON.stringify({
          preferences: { alertOnDisabledFeeds: true },
        }),
        headers: { "Content-Type": "application/json" },
      });

      assert.strictEqual(response.status, 200);
      const body = (await response.json()) as {
        result: { capabilities: { workspaces: boolean; redditAccounts: boolean; emailVerification: boolean } };
      };
      assert.deepStrictEqual(body.result.capabilities, {
        workspaces: true,
        redditAccounts: true,
        emailVerification: false,
      });
    });
  },
);
