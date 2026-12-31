import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { system } from "@/utils/theme";
import { UserFeedDisabledAlert } from "./index";
import { UserFeedDisabledCode } from "../../types";

const { mockUserFeed } = vi.hoisted(() => ({
  mockUserFeed: vi.fn(),
}));

vi.mock("../../contexts/UserFeedContext", () => ({
  useUserFeedContext: () => ({ userFeed: mockUserFeed() }),
}));

vi.mock("../../hooks", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("../../hooks")),
  useUpdateUserFeed: () => ({ mutateAsync: vi.fn(), status: "idle" }),
  useCreateUserFeedManualRequest: () => ({ mutateAsync: vi.fn(), status: "idle" }),
}));

vi.mock("../../../../contexts/PageAlertContext", () => ({
  usePageAlertContext: () => ({
    createErrorAlert: vi.fn(),
    createSuccessAlert: vi.fn(),
    createInfoAlert: vi.fn(),
  }),
}));

const baseUserFeed = {
  id: "feed-1",
  url: "https://example.com/feed.xml",
  refreshRateSeconds: 600,
  disabledCode: UserFeedDisabledCode.FailedRequests,
};

const renderComponent = () =>
  render(
    <ChakraProvider value={system}>
      <MemoryRouter>
        <UserFeedDisabledAlert />
      </MemoryRouter>
    </ChakraProvider>,
  );

describe("UserFeedDisabledAlert", () => {
  it("shows the re-enable button for a workspace feed", () => {
    mockUserFeed.mockReturnValue({ ...baseUserFeed, isWorkspaceFeed: true });

    renderComponent();

    expect(screen.getByRole("button", { name: /Attempt to re-enable/ })).toBeInTheDocument();
  });

  it("shows the re-enable button for a personal feed", () => {
    mockUserFeed.mockReturnValue({ ...baseUserFeed, isWorkspaceFeed: false });

    renderComponent();

    expect(screen.getByRole("button", { name: /Attempt to re-enable/ })).toBeInTheDocument();
  });

  it("names the setting and offers a retry for a feed that is too large", () => {
    mockUserFeed.mockReturnValue({
      ...baseUserFeed,
      disabledCode: UserFeedDisabledCode.FeedTooLarge,
    });

    renderComponent();

    expect(screen.getByText(/FEED_REQUESTS_MAX_FEED_SIZE_MB/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Attempt to re-enable/ })).toBeInTheDocument();
  });

  it.each([true, false])(
    "gives a reason without billing and a button for a limit-disabled feed (workspace: %s)",
    (isWorkspaceFeed) => {
      mockUserFeed.mockReturnValue({
        ...baseUserFeed,
        isWorkspaceFeed,
        disabledCode: UserFeedDisabledCode.ExceededFeedLimit,
      });

      renderComponent();

      expect(screen.getByText(/turned off by an earlier limit/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Re-enable" })).toBeInTheDocument();
      expect(screen.queryByText(/supporter|subscri/i)).not.toBeInTheDocument();
    },
  );
});
