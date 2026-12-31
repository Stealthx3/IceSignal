import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { describe, it, expect, vi } from "vitest";
import { EmojiPicker } from "./EmojiPicker";
import type { ButtonEmoji } from "../types";

vi.mock("@/features/discordServers", () => ({
  useDiscordServerEmojis: () => ({
    data: undefined,
    status: "idle",
    error: null,
    refetch: vi.fn(),
  }),
}));

const renderPicker = (props: Partial<React.ComponentProps<typeof EmojiPicker>> = {}) =>
  render(
    <ChakraProvider value={defaultSystem}>
      <EmojiPicker onChange={vi.fn()} {...props} />
    </ChakraProvider>,
  );

describe("EmojiPicker", () => {
  it("shows the selected custom emoji", () => {
    const emoji: ButtonEmoji = { id: "123456789", name: "cool", animated: false };

    renderPicker({ value: emoji });

    expect(screen.getByAltText("cool")).toHaveAttribute(
      "src",
      expect.stringContaining("123456789"),
    );
  });
});
