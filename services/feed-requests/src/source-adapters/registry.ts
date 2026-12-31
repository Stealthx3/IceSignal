// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// IceSignal's in-repo source adapter registry (docs/adr/013-source-adapter-contract.md).
// It fills the slot upstream's private @synzen/platform-adapters package used
// to fill behind the platform-providers seam: the router, httpGet, error
// mapping and freshness window in ../platform-providers stay as they are.

import type {
  PlatformFeedIdentity,
  PlatformProviderAdapter,
  PlatformProviderAdapterFactoryDeps,
  PlatformProviderRegistry,
} from '../platform-providers/types';
import logger from '../utils/logger';

/** The provider name every in-repo adapter registers under. */
export const ICESIGNAL_PROVIDER = 'icesignal';

/**
 * One pull source. `kind` is the source kind (ADR-013) and becomes the
 * identity's `platform`, which the router keys on.
 */
export interface SourceAdapterDefinition {
  kind: string;
  /**
   * The identity a URL carries for this source, or null. For sources fully
   * identified by their URL, this is how a feed gets its source kind.
   */
  match(url: string): PlatformFeedIdentity | null;
  /** The one URL to store for a source, so dedup sees a single feed. */
  canonicalUrl?(url: string): string | null;
  create(deps: PlatformProviderAdapterFactoryDeps): PlatformProviderAdapter;
}

export interface SourceAdapterRegistry {
  registry: PlatformProviderRegistry;
  matchUrl(url: string): PlatformFeedIdentity | null;
  canonicalUrl(url: string): string | null;
  kinds: string[];
}

/** A URL safe to log: no user info, query or fragment. */
export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);

    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return '<unparseable URL>';
  }
}

export function createSourceAdapterRegistry(
  definitions: SourceAdapterDefinition[],
): SourceAdapterRegistry {
  const kinds = definitions.map((definition) => definition.kind);
  const duplicate = kinds.find((kind, index) => kinds.indexOf(kind) !== index);

  if (duplicate) {
    throw new Error(`Source adapter kind "${duplicate}" is registered twice`);
  }

  // A match() that throws on an odd URL must not break every other feed's
  // routing: count it as no match and log it, without the URL's credentials
  // or query.
  const safeMatch = (
    definition: SourceAdapterDefinition,
    url: string,
  ): PlatformFeedIdentity | null => {
    try {
      return definition.match(url);
    } catch (error) {
      logger.warn(`Source adapter "${definition.kind}" failed to match a URL`, {
        url: redactUrl(url),
        error: (error as Error).message,
      });

      return null;
    }
  };

  const matchUrl = (url: string): PlatformFeedIdentity | null => {
    for (const definition of definitions) {
      const identity = safeMatch(definition, url);

      if (identity) {
        // The router keys on platform; it always equals the source kind.
        return { ...identity, platform: definition.kind };
      }
    }

    return null;
  };

  const registry: PlatformProviderRegistry = {
    findMatchingPlatform: matchUrl,
    adapters: Object.fromEntries(
      definitions.map((definition) => [
        definition.kind,
        { [ICESIGNAL_PROVIDER]: (deps) => definition.create(deps) },
      ]),
    ),
    defaults: Object.fromEntries(
      definitions.map((definition) => [definition.kind, ICESIGNAL_PROVIDER]),
    ),
  };

  return {
    registry,
    matchUrl,
    canonicalUrl(url) {
      for (const definition of definitions) {
        if (safeMatch(definition, url)) {
          try {
            return definition.canonicalUrl?.(url) ?? null;
          } catch (error) {
            logger.warn(
              `Source adapter "${definition.kind}" failed to canonicalize a URL`,
              { url: redactUrl(url), error: (error as Error).message },
            );

            return null;
          }
        }
      }

      return null;
    },
    kinds,
  };
}
