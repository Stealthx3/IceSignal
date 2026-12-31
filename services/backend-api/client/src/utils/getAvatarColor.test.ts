import { describe, expect, it } from "vitest";
import { AVATAR_COLORS } from "./getAvatarColor";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;

    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe("AVATAR_COLORS", () => {
  it.each(AVATAR_COLORS)("%s is readable under white text", (color) => {
    expect((luminance("#ffffff") + 0.05) / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});
