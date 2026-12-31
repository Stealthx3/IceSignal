// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// GitHub releases and tags, through the GitHub REST API (ADR-013).
//
//   https://github.com/<owner>/<repo>            releases
//   https://github.com/<owner>/<repo>/releases   releases
//   https://github.com/<owner>/<repo>/tags       tags
//
// The legacy Atom URLs (…/releases.atom, …/tags.atom) don't match and keep
// the plain fetch path. Requests are conditional (If-None-Match): a 304 doesn't
// count against GitHub's rate limit, and the adapter reuses the document it
// built last time. Set FEED_REQUESTS_GITHUB_TOKEN for the authenticated limit;
// without it the unauthenticated limit applies.

import { RequestStatus } from '../../feed-fetcher/types';
import {
  PlatformProviderFetchError,
  type PlatformFeedIdentity,
} from '../../platform-providers/types';
import type { SourceAdapterDefinition } from '../registry';

const API = 'https://api.github.com';
const NAME_RE = /^[A-Za-z0-9_.-]+$/;
// Path segments under a repository that aren't feeds we serve.
const RESERVED_OWNERS = new Set([
  'about', 'apps', 'collections', 'contact', 'enterprise', 'explore', 'features',
  'login', 'marketplace', 'notifications', 'orgs', 'pricing', 'pulls', 'search',
  'settings', 'sponsors', 'topics', 'trending', 'users',
]);

type GitHubKind = 'releases' | 'tags';

export interface GitHubIdentity extends PlatformFeedIdentity {
  kind: GitHubKind;
  owner: string;
  repo: string;
}

export function matchGitHubUrl(url: string): GitHubIdentity | null {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  if (parsed.protocol !== 'https:' || (host !== 'github.com' && host !== 'www.github.com')) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  const [owner, rawRepo, section, ...rest] = segments;

  if (!owner || !rawRepo || rest.length || RESERVED_OWNERS.has(owner.toLowerCase())) {
    return null;
  }

  const repo = rawRepo.replace(/\.git$/, '');

  if (!NAME_RE.test(owner) || !NAME_RE.test(repo)) {
    return null;
  }

  let kind: GitHubKind;

  if (section === undefined || section === 'releases') {
    kind = 'releases';
  } else if (section === 'tags') {
    kind = 'tags';
  } else {
    return null;
  }

  return { platform: 'github', kind, value: `${owner}/${repo}`, owner, repo };
}

export function canonicalGitHubUrl(url: string): string | null {
  const identity = matchGitHubUrl(url);

  return identity
    ? `https://github.com/${identity.owner}/${identity.repo}/${identity.kind}`
    : null;
}

/** max-age from a Cache-Control header, in seconds. */
function freshnessFrom(headers: Map<string, string>): number | undefined {
  const cacheControl = headers.get('cache-control');

  if (!cacheControl) {
    return undefined;
  }

  if (/no-store|no-cache/i.test(cacheControl)) {
    return 0;
  }

  const maxAge = /max-age=(\d+)/i.exec(cacheControl);

  return maxAge ? Number(maxAge[1]) : undefined;
}

interface GitHubRelease {
  id: number;
  html_url: string;
  tag_name: string;
  name: string | null;
  body_html?: string | null;
  body?: string | null;
  draft: boolean;
  prerelease: boolean;
  created_at: string;
  published_at: string | null;
  author?: { login: string } | null;
}

interface GitHubTag {
  name: string;
  commit?: { sha: string };
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function releasesToJsonFeed(identity: GitHubIdentity, releases: GitHubRelease[]) {
  const repoUrl = `https://github.com/${identity.owner}/${identity.repo}`;

  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: `Releases · ${identity.owner}/${identity.repo}`,
    home_page_url: `${repoUrl}/releases`,
    items: releases
      .filter((release) => !release.draft)
      .map((release) => ({
        id: `github-release:${release.id}`,
        url: release.html_url,
        title: release.name?.trim() || release.tag_name,
        content_html:
          release.body_html ||
          (release.body ? `<pre>${escapeHtml(release.body)}</pre>` : undefined),
        date_published: release.published_at ?? release.created_at,
        authors: release.author?.login ? [{ name: release.author.login }] : undefined,
        tags: release.prerelease ? ['prerelease'] : undefined,
        _github: {
          repository: identity.value,
          tag_name: release.tag_name,
          prerelease: release.prerelease,
        },
      })),
  };
}

export function tagsToJsonFeed(identity: GitHubIdentity, tags: GitHubTag[]) {
  const repoUrl = `https://github.com/${identity.owner}/${identity.repo}`;

  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: `Tags · ${identity.owner}/${identity.repo}`,
    home_page_url: `${repoUrl}/tags`,
    items: tags.map((tag) => ({
      id: `github-tag:${tag.name}`,
      url: `${repoUrl}/releases/tag/${encodeURIComponent(tag.name)}`,
      title: tag.name,
      _github: {
        repository: identity.value,
        tag_name: tag.name,
        sha: tag.commit?.sha,
      },
    })),
  };
}

interface CachedDocument {
  etag: string;
  document: string;
}

export function createGitHubAdapterDefinition(
  options: { token?: string; cacheSize?: number } = {},
): SourceAdapterDefinition {
  const token = options.token?.trim() || undefined;
  const cacheSize = options.cacheSize ?? 2000;

  return {
    kind: 'github',
    match: matchGitHubUrl,
    canonicalUrl: canonicalGitHubUrl,
    create({ httpGet, userAgent }) {
      // Last document per API URL, for conditional requests. Insertion order
      // gives a simple LRU when re-inserted on use.
      const cache = new Map<string, CachedDocument>();

      const get = async (apiUrl: string) => {
        const cached = cache.get(apiUrl);
        const headers: Record<string, string> = {
          accept: 'application/vnd.github.html+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': userAgent || 'IceSignal',
        };

        if (token) {
          headers.authorization = `Bearer ${token}`;
        }

        if (cached) {
          headers['if-none-match'] = cached.etag;
        }

        const res = await httpGet(apiUrl, { headers });

        return { res, cached };
      };

      return {
        async fetchFeedDocument(rawIdentity) {
          const identity = rawIdentity as GitHubIdentity;
          const path =
            identity.kind === 'tags'
              ? `/repos/${identity.owner}/${identity.repo}/tags?per_page=30`
              : `/repos/${identity.owner}/${identity.repo}/releases?per_page=30`;
          const apiUrl = `${API}${path}`;
          const { res, cached } = await get(apiUrl);
          const freshnessSeconds = freshnessFrom(res.headers);

          if (res.status === 304 && cached) {
            cache.delete(apiUrl);
            cache.set(apiUrl, cached);

            return { document: cached.document, freshnessSeconds };
          }

          if (!res.ok) {
            throw new PlatformProviderFetchError(
              `GitHub API returned ${res.status} for ${identity.value} ${identity.kind}`,
              RequestStatus.BAD_STATUS_CODE,
              res.status,
            );
          }

          let body: unknown;

          try {
            body = JSON.parse(await res.text());
          } catch {
            throw new PlatformProviderFetchError(
              `GitHub API returned invalid JSON for ${identity.value}`,
              RequestStatus.PARSE_ERROR,
            );
          }

          if (!Array.isArray(body)) {
            throw new PlatformProviderFetchError(
              `GitHub API returned an unexpected response for ${identity.value}`,
              RequestStatus.PARSE_ERROR,
            );
          }

          const feed =
            identity.kind === 'tags'
              ? tagsToJsonFeed(identity, body as GitHubTag[])
              : releasesToJsonFeed(identity, body as GitHubRelease[]);
          const document = JSON.stringify(feed);
          const etag = res.headers.get('etag');

          if (etag) {
            cache.delete(apiUrl);
            cache.set(apiUrl, { etag, document });

            if (cache.size > cacheSize) {
              cache.delete(cache.keys().next().value as string);
            }
          }

          return { document, freshnessSeconds };
        },
      };
    },
  };
}
