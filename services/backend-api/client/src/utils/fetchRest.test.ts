import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fetchRest from "./fetchRest";

const okResponse = () => new Response(null, { status: 204 });

const getSentHeaders = (mock: ReturnType<typeof vi.fn>): Record<string, string> => {
  const [, init] = mock.mock.calls[0];

  return (init?.headers ?? {}) as Record<string, string>;
};

describe("fetchRest", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not set a JSON content type on a bodiless POST", async () => {
    // A bodiless POST with Content-Type: application/json is rejected by Fastify's
    // JSON parser ("Body cannot be empty"), which previously broke billing cancel/resume.
    await fetchRest("/api/v1/workspaces/foo/billing/cancel", {
      requestOptions: { method: "POST" },
      skipJsonParse: true,
    });

    expect(getSentHeaders(fetchMock)["Content-Type"]).toBeUndefined();
  });

  it("sets a JSON content type on a POST with a body", async () => {
    await fetchRest("/api/v1/workspaces/foo/billing/update", {
      requestOptions: { method: "POST", body: JSON.stringify({ prices: [] }) },
      skipJsonParse: true,
    });

    expect(getSentHeaders(fetchMock)["Content-Type"]).toBe("application/json");
  });

  it("reports the retry time for a premium lookup budget response", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      isStandardized: true,
      code: "PREMIUM_LOOKUP_LIMIT_REACHED",
      retryAfterSeconds: 61,
    }), { status: 429, headers: { "Content-Type": "application/json" } }));
    await expect(fetchRest("/api/v1/user-feeds/url-validation", {
      requestOptions: { method: "POST", body: "{}" },
    })).rejects.toMatchObject({
      errorCode: "PREMIUM_LOOKUP_LIMIT_REACHED",
      message: "Premium lookup limit reached. Try again in 2 minutes.",
    });
  });

  it("shows the server's own text when a feed limit refuses a request", async () => {
    const message = "Can't add this feed. The limit is 5 feeds, and there are already 5.";
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ isStandardized: true, code: "FEED_LIMIT_REACHED", message }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      fetchRest("/api/v1/user-feeds", { requestOptions: { method: "POST", body: "{}" } }),
    ).rejects.toMatchObject({ errorCode: "FEED_LIMIT_REACHED", message });
  });

  it("shows the server's own text when the database isn't set up for workspaces", async () => {
    const message = "This IceSignal's database isn't set up for workspaces yet.";
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ isStandardized: true, code: "WORKSPACES_NOT_SET_UP", message }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      fetchRest("/api/v1/workspaces", { requestOptions: { method: "POST", body: "{}" } }),
    ).rejects.toMatchObject({ errorCode: "WORKSPACES_NOT_SET_UP", message });
  });
});
