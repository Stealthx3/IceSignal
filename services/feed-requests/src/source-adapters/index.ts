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

export interface SourceAdapterSettings {
  /** FEED_REQUESTS_GITHUB_TOKEN: raises GitHub's API rate limit. */
  githubToken?: string;
}

export function createSourceAdapters(
  settings: SourceAdapterSettings = {},
): SourceAdapterDefinition[] {
  return [createGitHubAdapterDefinition({ token: settings.githubToken })];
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
