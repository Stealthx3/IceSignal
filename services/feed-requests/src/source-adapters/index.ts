// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// Every pull source IceSignal ships. Adding one is a folder next to this file
// (adapter, configuration schema, fixture tests) and an entry here.

import {
  createSourceAdapterRegistry,
  type SourceAdapterDefinition,
} from './registry';

import { createGitHubAdapterDefinition } from './github';
import { createRedditAdapterDefinition } from './reddit';

export interface SourceAdapterSettings {
  /** FEED_REQUESTS_GITHUB_TOKEN: raises GitHub's API rate limit. */
  githubToken?: string;
  /** FEED_REQUESTS_REDDIT_USER_AGENT: the User-Agent Reddit asks API clients for. */
  redditUserAgent?: string;
}

export function createSourceAdapters(
  settings: SourceAdapterSettings = {},
): SourceAdapterDefinition[] {
  return [
    createGitHubAdapterDefinition({ token: settings.githubToken }),
    // Reddit uses each feed owner's own grant, sent with the feed's request.
    createRedditAdapterDefinition({ userAgent: settings.redditUserAgent }),
  ];
}

export function buildSourceAdapterRegistry(settings: SourceAdapterSettings = {}) {
  return createSourceAdapterRegistry(createSourceAdapters(settings));
}

export {
  createSourceAdapterRegistry,
  ICESIGNAL_PROVIDER,
  type SourceAdapterDefinition,
  type SourceAdapterRegistry,
} from './registry';
