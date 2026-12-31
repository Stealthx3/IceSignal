import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { system } from "@/utils/theme";
import { FeedLimitBar } from "./index";
import { FeedScopeProvider } from "../../contexts/FeedScopeContext";

import { useUserFeeds } from "../../hooks";
import { useDiscordUserMe } from "../../../discordUser";

vi.mock("../../hooks", () => ({
  useUserFeeds: vi.fn(),
}));

vi.mock("../../../discordUser", () => ({
  useDiscordUserMe: vi.fn(),
}));

const renderBar = (props: { showOnlyWhenConstrained?: boolean } = {}) => {
  return render(
    <ChakraProvider value={system}>
      <FeedLimitBar {...props} />
    </ChakraProvider>,
  );
};

describe("FeedLimitBar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Normal state (12/25)", () => {
    beforeEach(() => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 12, premiumFeedCount: 0, premiumFeedLimit: 2 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);
    });

    it("shows Feed Limit: 12/25", () => {
      renderBar();

      expect(screen.getByText("Feed Limit: 12/25")).toBeInTheDocument();
    });

    it("counts only the person's own feeds", () => {
      renderBar();

      expect(useUserFeeds).toHaveBeenCalledWith({
        limit: 1,
        offset: 0,
        filters: { ownedByUser: true },
      });
    });

    it("shows Premium Feed Limit below the feed limit", () => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 12, premiumFeedCount: 2, premiumFeedLimit: 2 },
      } as never);

      renderBar();

      expect(screen.getByText("Premium Feed Limit: 2/2")).toBeInTheDocument();
    });

    it("limit count area has role status", () => {
      renderBar();

      expect(screen.getAllByRole("status")[0]).toHaveTextContent(
        "Feed Limit: 12/25",
      );
    });
  });

  describe("Boundary: 4 remaining (21/25)", () => {
    beforeEach(() => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 21, premiumFeedCount: 0, premiumFeedLimit: 2 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);
    });

    it("shows normal state without warning", () => {
      renderBar();

      expect(screen.getByText("Feed Limit: 21/25")).toBeInTheDocument();
      expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument();
    });
  });

  describe("Boundary: 3 remaining (22/25)", () => {
    beforeEach(() => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 22, premiumFeedCount: 0, premiumFeedLimit: 2 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);
    });

    it("shows warning with Warning: and remaining count", () => {
      renderBar();

      const status = screen.getAllByRole("status")[0];
      expect(status).toHaveTextContent(/warning/i);
      expect(status).toHaveTextContent("3 remaining");
    });
  });

  describe("At limit (25/25)", () => {
    beforeEach(() => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 25, premiumFeedCount: 0, premiumFeedLimit: 2 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);
    });

    it("says the limit is reached and how to make room, without selling a plan", () => {
      renderBar();

      expect(screen.getAllByRole("status")[0]).toHaveTextContent(
        "Feed limit reached (25/25). Remove a feed to add another. The person who runs this IceSignal can change the limit.",
      );
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });
  });

  describe("showOnlyWhenConstrained", () => {
    it("shows the bar when only the premium limit is reached", () => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 12, premiumFeedCount: 2, premiumFeedLimit: 2 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);

      renderBar({ showOnlyWhenConstrained: true });

      expect(screen.getByText("Premium Feed Limit: 2/2")).toBeInTheDocument();
    });

    it("hides the bar when a user with no premium allowance has regular feed headroom", () => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 12, premiumFeedCount: 0, premiumFeedLimit: 0 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);

      renderBar({ showOnlyWhenConstrained: true });

      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    it("shows bar when near limit (3 remaining)", () => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 22, premiumFeedCount: 0, premiumFeedLimit: 2 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);

      renderBar({ showOnlyWhenConstrained: true });

      expect(screen.getAllByRole("status")[0]).toHaveTextContent("3 remaining");
    });

    it("shows bar when at limit", () => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 25, premiumFeedCount: 0, premiumFeedLimit: 2 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);

      renderBar({ showOnlyWhenConstrained: true });

      expect(screen.getAllByRole("status")[0]).toHaveTextContent(
        "Feed limit reached (25/25)",
      );
    });

    it("does not show warning for small limits with plenty of headroom (0/3)", () => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 0, premiumFeedCount: 0, premiumFeedLimit: 2 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 3 },
      } as never);

      renderBar({ showOnlyWhenConstrained: true });

      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    it("shows warning for small limits when at limit (3/3)", () => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 3, premiumFeedCount: 0, premiumFeedLimit: 2 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 3 },
      } as never);

      renderBar({ showOnlyWhenConstrained: true });

      expect(screen.getAllByRole("status")[0]).toHaveTextContent(
        "Feed limit reached (3/3)",
      );
    });
  });

  describe("Loading state", () => {
    it("returns null when useUserFeeds data is undefined", () => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: undefined,
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);

      renderBar();

      expect(screen.queryByRole("status")).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("returns null when useDiscordUserMe data is undefined", () => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 12 },
      } as never);
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: undefined,
      } as never);

      renderBar();

      expect(screen.queryByRole("status")).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  describe("Workspace scope", () => {
    const renderWorkspaceBar = () =>
      render(
        <ChakraProvider value={system}>
          <FeedScopeProvider
            value={{
              workspaceId: "t1",
              workspaceSlug: "my-workspace",
              maxFeeds: 140,
            }}
          >
            <FeedLimitBar />
          </FeedScopeProvider>
        </ChakraProvider>,
      );

    beforeEach(() => {
      vi.mocked(useUserFeeds).mockReturnValue({
        data: { results: [], total: 5, premiumFeedCount: 1, premiumFeedLimit: 5 },
      } as never);
      // Personal max must be ignored in workspace scope.
      vi.mocked(useDiscordUserMe).mockReturnValue({
        data: { maxUserFeeds: 25 },
      } as never);
    });

    it("uses the workspace's feed limit, not the personal one", () => {
      renderWorkspaceBar();

      expect(screen.getByText("Feed Limit: 5/140")).toBeInTheDocument();
      expect(screen.getByText("Premium Feed Limit: 1/5")).toBeInTheDocument();
    });
  });
});
