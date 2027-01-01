// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors

/** The API sends this number for a workspace on an instance that sets no feed limit. */
export const isUnlimited = (maxFeeds: number) => maxFeeds >= Number.MAX_SAFE_INTEGER;

export const formatFeedLimit = (feedCount: number, maxFeeds: number) =>
  isUnlimited(maxFeeds) ? `${feedCount} (no limit)` : `${feedCount}/${maxFeeds}`;
