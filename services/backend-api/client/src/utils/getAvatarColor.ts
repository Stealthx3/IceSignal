// Each has at least 4.5:1 contrast with white text (WCAG AA).
export const AVATAR_COLORS = [
  "#7c3aed",
  "#0f766e",
  "#c2410c",
  "#be185d",
  "#0e7490",
  "#a16207",
  "#15803d",
  "#b91c1c",
];

export function getAvatarColor(text: string): string {
  return AVATAR_COLORS[
    Array.from(text).reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length
  ];
}
