import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import { describe, expect, it } from "vitest";
import { system } from "@/utils/theme";
import { FeedLevelStateDisplay } from "./FeedLevelStateDisplay";

describe("FeedLevelStateDisplay", () => {
  // The failing-requests warning above the tabs has a "View request history"
  // button that opens this tab. Both are on the page at once, so this one,
  // which scrolls down to the table, needs a name of its own.
  it("names its button differently from the one in the failing-requests warning", () => {
    render(
      <ChakraProvider value={system}>
        <FeedLevelStateDisplay
          feedState={{ state: "fetch-error", errorType: "bad-status-code", httpStatusCode: 429 }}
        />
      </ChakraProvider>,
    );

    expect(screen.getByRole("button", { name: "Jump to request history" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /view request history/i })).not.toBeInTheDocument();
  });
});
