// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// Reddit subreddits and user posts (ADR-013).
//
//   https://www.reddit.com/r/<sub>[/<sort>][/.rss|.json]       subreddit
//   https://www.reddit.com/user/<name>/submitted[/.rss|.json]   a user's posts
//
// <sub> may be a multireddit (a+b); <sort> is hot (the default), new, top,
// rising or controversial. The listing parameters in the URL carry over:
// limit (up to 100), t (top and controversial), geo_filter (hot), show, and
// sort on a user's posts. Paging parameters (after, before, count) don't: a
// feed reads the newest page. old., new., np. and m. hosts match too. Other
// Reddit URLs (a user's overview with comments, a post's comment thread,
// search) keep the plain fetch path.
//
// With the feed owner's Reddit grant (the Bearer token the backend attaches
// to the feed's request, only while BACKEND_API_ENABLE_REDDIT_ACCOUNTS is on), the adapter reads the listing from oauth.reddit.com
// with the owner's own rate limit and builds a JSON Feed document. Without a
// grant, or when Reddit rejects it (401), it fetches Reddit's public .rss for
// the same listing and passes it through unchanged: exactly what the plain
// fetch path did before, so feeds without a grant behave as they always have.
//
// Requests are conditional: the feed's If-None-Match / If-Modified-Since go
// to Reddit, a 304 comes back as not modified, and Reddit's validators are
// stored for the next fetch. The feed's other custom headers are not sent.
//
// Through the API, quarantined subreddits most likely answer 403 unless the
// grant's account has opted in, and NSFW posts aren't filtered: the article
// field _reddit__over_18 is "true" on NSFW posts and missing on others (the
// parser drops false values), so connection filters can use it.
//
// Reddit's API terms and the User-Agent it asks for: docs/sources/reddit.md.
//
// Article IDs stay stable across the switch: Reddit's Atom entries carry the
// post's fullname (t3_<id>) as their <id>, and the JSON Feed items use the
// same fullname as their id, so an existing .rss feed doesn't redeliver its
// posts. Rate-limited responses become a 429 with Retry-After (see the
// GitHub adapter), which the backoff waits out without marking the feed
// failing.

import { RequestStatus } from '../../feed-fetcher/types';
import {
  PlatformProviderFetchError,
  type PlatformFeedDocument,
  type PlatformFeedIdentity,
  type PlatformHttpResponse,
  type PlatformProviderFetchOptions,
} from '../../platform-providers/types';
import type { SourceAdapterDefinition } from '../registry';

const OAUTH_API = 'https://oauth.reddit.com';
const PUBLIC_SITE = 'https://www.reddit.com';
const HOSTS = new Set([
  'reddit.com',
  'www.reddit.com',
  'old.reddit.com',
  'new.reddit.com',
  'np.reddit.com',
  'm.reddit.com',
]);
const SUBREDDIT_RE = /^[A-Za-z0-9_]{2,21}(\+[A-Za-z0-9_]{2,21})*$/;
const USER_RE = /^[A-Za-z0-9_-]{3,20}$/;
const SORTS = new Set(['hot', 'new', 'top', 'rising', 'controversial']);
const TIME_WINDOWS = new Set(['hour', 'day', 'week', 'month', 'year', 'all']);
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

export interface RedditIdentity extends PlatformFeedIdentity {
  kind: 'subreddit' | 'user';
  /** Lower-cased subreddit (or multireddit) or user name. */
  value: string;
  sort: string;
  /**
   * The listing parameters kept from the URL (limit, t, geo_filter, show,
   * and sort for a user's posts), as an ordered query string or "".
   */
  query: string;
}

/** The listing parameters a feed URL keeps, normalized and in a fixed order. */
function listingQuery(
  params: URLSearchParams,
  kind: 'subreddit' | 'user',
  sort: string,
): string {
  const kept = new URLSearchParams();
  const limit = Number(params.get('limit'));

  if (Number.isInteger(limit) && limit > 0) {
    kept.set('limit', String(Math.min(limit, MAX_LIMIT)));
  }

  const userSort = kind === 'user' ? params.get('sort')?.toLowerCase() : undefined;

  if (userSort && ['new', 'hot', 'top', 'controversial'].includes(userSort)) {
    kept.set('sort', userSort);
  }

  const effectiveSort = userSort ?? sort;
  const t = params.get('t')?.toLowerCase();

  if ((effectiveSort === 'top' || effectiveSort === 'controversial') && t && TIME_WINDOWS.has(t)) {
    kept.set('t', t);
  }

  const geo = params.get('geo_filter');

  if (kind === 'subreddit' && sort === 'hot' && geo && /^[A-Za-z_]{2,10}$/.test(geo)) {
    kept.set('geo_filter', geo.toUpperCase());
  }

  if (params.get('show') === 'all') {
    kept.set('show', 'all');
  }

  return kept.toString();
}

/** Path segments without a trailing ".rss" / ".json" segment or suffix. */
function feedSegments(pathname: string): string[] {
  const segments = pathname.split('/').filter(Boolean);
  const last = segments[segments.length - 1];

  if (last === '.rss' || last === '.json') {
    segments.pop();
  } else if (last) {
    segments[segments.length - 1] = last.replace(/\.(rss|json)$/, '');
  }

  return segments;
}

export function matchRedditUrl(url: string): RedditIdentity | null {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || !HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }

  const segments = feedSegments(parsed.pathname);
  const [section, name, third, ...rest] = segments;

  if (!section || !name || rest.length) {
    return null;
  }

  if (section.toLowerCase() === 'r') {
    if (!SUBREDDIT_RE.test(name)) {
      return null;
    }

    const sort = (third ?? 'hot').toLowerCase();

    if (!SORTS.has(sort)) {
      return null;
    }

    return {
      platform: 'reddit',
      kind: 'subreddit',
      value: name.toLowerCase(),
      sort,
      query: listingQuery(parsed.searchParams, 'subreddit', sort),
    };
  }

  const lowerSection = section.toLowerCase();

  if (
    (lowerSection === 'user' || lowerSection === 'u') &&
    USER_RE.test(name) &&
    third?.toLowerCase() === 'submitted'
  ) {
    return {
      platform: 'reddit',
      kind: 'user',
      value: name.toLowerCase(),
      sort: 'new',
      query: listingQuery(parsed.searchParams, 'user', 'new'),
    };
  }

  return null;
}

/** The listing's path on Reddit, without host, suffix or query. */
function listingPath(identity: RedditIdentity): string {
  return identity.kind === 'user'
    ? `/user/${identity.value}/submitted`
    : `/r/${identity.value}/${identity.sort}`;
}

/** Reddit's own public .rss URL for the listing. */
export function publicRssUrl(identity: RedditIdentity): string {
  const path =
    identity.kind === 'subreddit' && identity.sort === 'hot'
      ? `/r/${identity.value}`
      : listingPath(identity);

  return `${PUBLIC_SITE}${path}/.rss${identity.query ? `?${identity.query}` : ''}`;
}

export function canonicalRedditUrl(url: string): string | null {
  const identity = matchRedditUrl(url);

  // The canonical form is a working .rss URL, so a stored feed still fetches
  // on the plain path if the adapter is ever removed.
  return identity ? publicRssUrl(identity) : null;
}

interface RedditPost {
  name: string;
  title: string;
  permalink: string;
  url?: string;
  author?: string;
  subreddit?: string;
  selftext_html?: string | null;
  is_self?: boolean;
  thumbnail?: string;
  created_utc: number;
  score?: number;
  num_comments?: number;
  over_18?: boolean;
  link_flair_text?: string | null;
  domain?: string;
}

interface RedditListing {
  kind?: string;
  data?: { children?: Array<{ kind?: string; data?: RedditPost }> };
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const isHttpUrl = (value?: string): value is string =>
  !!value && /^https?:\/\//i.test(value);

/**
 * Item HTML in the shape of Reddit's own Atom content: the self text or the
 * thumbnail, then "submitted by /u/<name> [link] [comments]".
 */
function contentHtml(post: RedditPost, permalink: string): string {
  const parts: string[] = [];

  if (post.is_self && post.selftext_html) {
    parts.push(post.selftext_html);
  } else if (isHttpUrl(post.thumbnail)) {
    parts.push(
      `<a href="${escapeHtml(permalink)}"><img src="${escapeHtml(post.thumbnail)}" ` +
        `alt="${escapeHtml(post.title)}" title="${escapeHtml(post.title)}" /></a>`,
    );
  }

  const linkUrl = !post.is_self && isHttpUrl(post.url) ? post.url : permalink;
  const author = post.author
    ? ` submitted by <a href="${PUBLIC_SITE}/user/${encodeURIComponent(post.author)}">` +
      `/u/${escapeHtml(post.author)}</a>`
    : '';

  parts.push(
    `${author} <br/> <span><a href="${escapeHtml(linkUrl)}">[link]</a></span> ` +
      `<span><a href="${escapeHtml(permalink)}">[comments]</a></span>`,
  );

  return parts.join(' ');
}

export function listingToJsonFeed(identity: RedditIdentity, listing: RedditListing) {
  const label = identity.kind === 'user' ? `u/${identity.value}` : `r/${identity.value}`;
  const posts = (listing.data?.children ?? [])
    .filter((child) => child.kind === 't3' && child.data?.name)
    .map((child) => child.data!);

  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: identity.kind === 'subreddit' && identity.sort !== 'hot'
      ? `${label} (${identity.sort})`
      : label,
    home_page_url: `${PUBLIC_SITE}${listingPath(identity)}`,
    items: posts.map((post) => {
      const permalink = `${PUBLIC_SITE}${post.permalink}`;

      return {
        // The fullname, which Reddit's Atom feed also uses as each entry's id.
        id: post.name,
        url: permalink,
        external_url:
          !post.is_self && isHttpUrl(post.url) && post.url !== permalink ? post.url : undefined,
        title: post.title,
        content_html: contentHtml(post, permalink),
        image: isHttpUrl(post.thumbnail) ? post.thumbnail : undefined,
        date_published: new Date(post.created_utc * 1000).toISOString(),
        // Reddit's Atom feed names authors "/u/<name>"; keep that for templates.
        authors: post.author ? [{ name: `/u/${post.author}` }] : undefined,
        tags: post.subreddit ? [post.subreddit] : undefined,
        _reddit: {
          subreddit: post.subreddit,
          score: post.score,
          num_comments: post.num_comments,
          over_18: post.over_18,
          is_self: post.is_self,
          flair: post.link_flair_text ?? undefined,
          domain: post.domain,
        },
      };
    }),
  };
}

/**
 * Seconds until Reddit lifts a rate limit, when a response is one (a 429, or
 * no requests remaining): Retry-After, else x-ratelimit-reset (Reddit sends
 * seconds until reset, not a timestamp), else a minute.
 */
export function redditRateLimitRetryAfter(
  status: number,
  headers: Map<string, string>,
): number | undefined {
  const remaining = Number(headers.get('x-ratelimit-remaining'));
  const exhausted = headers.has('x-ratelimit-remaining') && remaining < 1;

  if (status !== 429 && !(exhausted && !(status >= 200 && status < 300))) {
    return undefined;
  }

  const retryAfter = headers.get('retry-after')?.trim();

  if (retryAfter && /^\d+$/.test(retryAfter)) {
    return Math.max(1, Number(retryAfter));
  }

  const reset = Number(headers.get('x-ratelimit-reset'));

  return Number.isFinite(reset) && reset > 0 ? Math.max(1, Math.ceil(reset)) : 60;
}

function throwForStatus(res: PlatformHttpResponse, identity: RedditIdentity, via: string) {
  const retryAfterSeconds = redditRateLimitRetryAfter(res.status, res.headers);

  if (retryAfterSeconds !== undefined) {
    throw new PlatformProviderFetchError(
      `Reddit rate limit reached for ${identity.kind} ${identity.value} (${via}); ` +
        `retry in ${retryAfterSeconds}s`,
      RequestStatus.BAD_STATUS_CODE,
      429,
      { retryAfterSeconds },
    );
  }

  throw new PlatformProviderFetchError(
    `Reddit returned ${res.status} for ${identity.kind} ${identity.value} (${via})`,
    RequestStatus.BAD_STATUS_CODE,
    res.status,
  );
}

export function createRedditAdapterDefinition(
  options: { userAgent?: string } = {},
): SourceAdapterDefinition {
  const redditUserAgent = options.userAgent?.trim() || undefined;

  return {
    kind: 'reddit',
    match: matchRedditUrl,
    canonicalUrl: canonicalRedditUrl,
    create({ httpGet, userAgent }) {
      const ua = redditUserAgent || userAgent || 'IceSignal';

      const conditionalHeaders = (
        conditional: PlatformProviderFetchOptions['conditional'],
      ): Record<string, string> => ({
        ...(conditional?.ifNoneMatch ? { 'if-none-match': conditional.ifNoneMatch } : {}),
        ...(conditional?.ifModifiedSince
          ? { 'if-modified-since': conditional.ifModifiedSince }
          : {}),
      });

      const validators = (res: PlatformHttpResponse) => ({
        etag: res.headers.get('etag') || undefined,
        lastModified: res.headers.get('last-modified') || undefined,
      });

      const fetchPublicRss = async (
        identity: RedditIdentity,
        conditional: PlatformProviderFetchOptions['conditional'],
      ): Promise<PlatformFeedDocument> => {
        const res = await httpGet(publicRssUrl(identity), {
          headers: {
            accept: 'application/atom+xml,application/rss+xml,application/xml;q=0.9,*/*;q=0.8',
            'user-agent': ua,
            ...conditionalHeaders(conditional),
          },
        });

        if (res.status === 304) {
          return { document: '', notModified: true, ...validators(res) };
        }

        if (!res.ok) {
          throwForStatus(res, identity, 'public feed');
        }

        return { document: await res.text(), ...validators(res) };
      };

      return {
        async fetchFeedDocument(rawIdentity, options) {
          const identity = rawIdentity as RedditIdentity;
          const token = options?.bearerToken;
          const conditional = options?.conditional;

          if (!token) {
            return fetchPublicRss(identity, conditional);
          }

          const query = new URLSearchParams(identity.query);

          if (!query.has('limit')) {
            query.set('limit', String(DEFAULT_LIMIT));
          }

          query.set('raw_json', '1');

          const res = await httpGet(`${OAUTH_API}${listingPath(identity)}?${query}`, {
            headers: {
              accept: 'application/json',
              authorization: `Bearer ${token}`,
              'user-agent': ua,
              ...conditionalHeaders(conditional),
            },
          });

          // An expired or revoked grant: the backend refreshes grants on its
          // own schedule, so fall back to the public feed meanwhile.
          if (res.status === 401) {
            return fetchPublicRss(identity, conditional);
          }

          if (res.status === 304) {
            return { document: '', notModified: true, ...validators(res) };
          }

          if (!res.ok) {
            throwForStatus(res, identity, 'oauth');
          }

          let listing: RedditListing;

          try {
            listing = JSON.parse(await res.text()) as RedditListing;
          } catch {
            throw new PlatformProviderFetchError(
              `Reddit returned invalid JSON for ${identity.kind} ${identity.value}`,
              RequestStatus.PARSE_ERROR,
            );
          }

          if (listing?.kind !== 'Listing') {
            throw new PlatformProviderFetchError(
              `Reddit returned an unexpected response for ${identity.kind} ${identity.value}`,
              RequestStatus.PARSE_ERROR,
            );
          }

          return {
            document: JSON.stringify(listingToJsonFeed(identity, listing)),
            ...validators(res),
          };
        },
      };
    },
  };
}
