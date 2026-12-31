// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import "@testing-library/jest-dom/vitest";
import { ChakraProvider } from "@chakra-ui/react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useInstanceLinks } from "@/features/instance";
import { system } from "@/utils/theme";
import { AppFooter } from "./AppFooter";

vi.mock("@/features/instance", () => ({ useInstanceLinks: vi.fn() }));

const renderFooter = (path = "/feeds") =>
  render(
    <ChakraProvider value={system}>
      <MemoryRouter initialEntries={[path]}>
        <AppFooter />
      </MemoryRouter>
    </ChakraProvider>,
  );

describe("AppFooter", () => {
  beforeEach(() => {
    vi.mocked(useInstanceLinks).mockReturnValue({
      sourceUrl: "https://github.com/Stealthx3/IceSignal",
      privacyPolicyUrl: undefined,
      termsUrl: undefined,
      supportUrl: undefined,
    });
  });

  it("shows only the credit and the source code when the operator set no links", () => {
    renderFooter();

    expect(screen.getByRole("contentinfo")).toHaveTextContent("IceSignal is a fork of MonitoRSS");

    const links = screen.getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["MonitoRSS", "https://github.com/synzen/MonitoRSS"],
      ["Source code", "https://github.com/Stealthx3/IceSignal"],
    ]);
  });

  it("shows the operator's own links when set", () => {
    vi.mocked(useInstanceLinks).mockReturnValue({
      sourceUrl: "https://example.com/source",
      privacyPolicyUrl: "https://example.com/privacy",
      termsUrl: "https://example.com/terms",
      supportUrl: "https://example.com/support",
    });
    renderFooter();

    for (const [name, href] of [
      ["Source code", "https://example.com/source"],
      ["Terms", "https://example.com/terms"],
      ["Privacy", "https://example.com/privacy"],
      ["Support", "https://example.com/support"],
    ]) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("does not render on the full-screen message builder", () => {
    renderFooter("/feeds/123/discord-channel-connections/456/message-builder");

    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
  });
});
