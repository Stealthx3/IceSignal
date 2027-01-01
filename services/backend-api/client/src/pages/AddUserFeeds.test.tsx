import { ChakraProvider } from "@chakra-ui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { useDiscordUserMe } from "../features/discordUser";
import { FeedScopeProvider, useUserFeeds } from "../features/feed";
import type { FeedScope } from "../features/feed/contexts/FeedScopeContext";
import { system } from "../utils/theme";
import AddUserFeeds from "./AddUserFeeds";

vi.mock("../features/discordUser", () => ({
  useDiscordUserMe: vi.fn(),
  useUserMe: vi.fn(),
}));

vi.mock("../features/feed", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../features/feed")>()),
  useUserFeeds: vi.fn(),
}));

const renderPage = (scope: FeedScope = {}) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ChakraProvider value={system}>
        <MemoryRouter>
          <FeedScopeProvider value={scope}>
            <AddUserFeeds />
          </FeedScopeProvider>
        </MemoryRouter>
      </ChakraProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  vi.mocked(useDiscordUserMe).mockReturnValue({
    data: { maxUserFeeds: 3, maxDailyArticles: 250 },
  } as never);
});

it("shows the workspace's limits in workspace scope", () => {
  vi.mocked(useUserFeeds).mockReturnValue({ data: { total: 16 } } as never);

  renderPage({
    workspaceId: "workspace-id",
    workspaceSlug: "my-workspace",
    maxFeeds: 70,
    maxDailyArticles: 1000,
  });

  expect(screen.getByText("16/70")).toBeVisible();
  expect(screen.getByText("1000", { exact: true })).toBeVisible();
});

it("shows the person's own limits in personal scope", () => {
  vi.mocked(useUserFeeds).mockReturnValue({ data: { total: 1 } } as never);

  renderPage();

  expect(screen.getByText("1/3")).toBeVisible();
  expect(screen.getByText("250", { exact: true })).toBeVisible();
});

it("says so when a workspace has no feed limit", () => {
  vi.mocked(useUserFeeds).mockReturnValue({ data: { total: 16 } } as never);

  renderPage({
    workspaceId: "workspace-id",
    workspaceSlug: "my-workspace",
    maxFeeds: Number.MAX_SAFE_INTEGER,
    maxDailyArticles: 1000,
  });

  expect(screen.getByText("16 (no limit)")).toBeVisible();
});
