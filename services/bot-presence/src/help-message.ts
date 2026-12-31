// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors

export interface HelpLinks {
  controlPanelUrl?: string;
  supportUrl?: string;
}

/** An http(s) URL, or undefined for anything else. */
export function toHttpUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim();

  if (!trimmed) {
    return undefined;
  }

  try {
    return ["http:", "https:"].includes(new URL(trimmed).protocol)
      ? trimmed
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The bot's reply to /help. It names only this instance's own pages. The
 * angle brackets stop Discord from adding link previews.
 */
export function buildHelpMessage({
  controlPanelUrl,
  supportUrl,
}: HelpLinks): string {
  const lines = [
    controlPanelUrl
      ? `Add and manage feeds in the control panel: <${controlPanelUrl}>`
      : "Add and manage feeds in this bot's control panel. Ask the person who runs this bot for its address.",
  ];

  if (supportUrl) {
    lines.push(`For support: <${supportUrl}>`);
  }

  return lines.join("\n\n");
}
