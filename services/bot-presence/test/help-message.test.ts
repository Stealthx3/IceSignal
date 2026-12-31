// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { describe, it } from "node:test";
import assert from "node:assert";
import { buildHelpMessage, toHttpUrl } from "../src/help-message.ts";

describe("buildHelpMessage", () => {
  it("points to the instance's control panel and support page", () => {
    assert.strictEqual(
      buildHelpMessage({
        controlPanelUrl: "https://signal.example.com",
        supportUrl: "https://example.com/support",
      }),
      "Add and manage feeds in the control panel: <https://signal.example.com>\n\nFor support: <https://example.com/support>",
    );
  });

  it("leaves support out when it isn't set", () => {
    assert.strictEqual(
      buildHelpMessage({ controlPanelUrl: "https://signal.example.com" }),
      "Add and manage feeds in the control panel: <https://signal.example.com>",
    );
  });

  it("never falls back to upstream's service", () => {
    const message = buildHelpMessage({});

    assert.match(message, /Ask the person who runs this bot/);
    assert.doesNotMatch(message, /monitorss|discord\.gg/i);
  });
});

describe("toHttpUrl", () => {
  it("accepts http(s) URLs only", () => {
    assert.strictEqual(toHttpUrl(" https://example.com "), "https://example.com");
    assert.strictEqual(toHttpUrl("http://localhost:8000"), "http://localhost:8000");

    for (const value of [undefined, "", "example.com", "javascript:alert(1)"]) {
      assert.strictEqual(toHttpUrl(value), undefined);
    }
  });
});
