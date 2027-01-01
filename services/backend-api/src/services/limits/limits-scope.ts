export type LimitsScope =
  | { scope: "personal"; discordUserId: string }
  | { scope: "workspace"; workspaceId: string };

export function getLimitsScope(
  workspaceId: string | undefined,
  discordUserId: string,
): LimitsScope {
  return workspaceId
    ? { scope: "workspace", workspaceId }
    : { scope: "personal", discordUserId };
}
