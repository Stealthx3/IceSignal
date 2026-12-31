// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// Every pull source IceSignal ships. Adding one is a folder next to this file
// (adapter, configuration schema, fixture tests) and an entry here.

import {
  createSourceAdapterRegistry,
  type SourceAdapterDefinition,
} from './registry';

export const SOURCE_ADAPTERS: SourceAdapterDefinition[] = [];

export const sourceAdapterRegistry = createSourceAdapterRegistry(SOURCE_ADAPTERS);

export {
  createSourceAdapterRegistry,
  ICESIGNAL_PROVIDER,
  type SourceAdapterDefinition,
  type SourceAdapterRegistry,
} from './registry';
