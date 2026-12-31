// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import "@testing-library/jest-dom/vitest";
import { ChakraProvider } from "@chakra-ui/react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { pages } from "@/constants";
import { system } from "@/utils/theme";
import { SignedOut } from "./SignedOut";

const renderPage = (path: string) =>
  render(
    <ChakraProvider value={system}>
      <MemoryRouter initialEntries={[path]}>
        <SignedOut />
      </MemoryRouter>
    </ChakraProvider>,
  );

describe("SignedOut", () => {
  it("says the visitor is signed out and offers a sign-in on this instance", () => {
    renderPage(pages.signedOut());

    expect(screen.getByRole("heading", { name: "You're signed out" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in with Discord" })).toHaveAttribute(
      "href",
      pages.userFeeds(),
    );
  });

  it("confirms an account deletion", () => {
    renderPage(pages.signedOut({ accountDeleted: true }));

    expect(screen.getByRole("heading", { name: "Your account was deleted" })).toBeInTheDocument();
  });
});
