// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
//
// JSON Feed 1.0 and 1.1 (https://www.jsonfeed.org/version/1.1/).
//
// A JSON Feed document becomes the same kind of raw item the RSS and Atom path
// gets from feedparser, so ID resolution, flattening, placeholders, filters and
// delivery work unchanged. It is also the document format IceSignal's source
// adapters hand back (docs/adr/013-source-adapter-contract.md).

const VERSION_PREFIX = "https://jsonfeed.org/version/";

export interface JsonFeedParseResult {
  feedTitle?: string;
  items: Record<string, unknown>[];
}

export class InvalidJsonFeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidJsonFeedError";
  }
}

/**
 * Cheap check on the raw response text: a JSON object that names a JSON Feed
 * version. Anything else goes to the XML parser.
 */
export function looksLikeJsonFeed(text: string): boolean {
  const start = text.search(/\S/);

  return start !== -1 && text[start] === "{" && text.includes("jsonfeed.org/version");
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const nonEmptyString = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;

function toDate(value: unknown): Date | undefined {
  const text = nonEmptyString(value);

  if (!text) {
    return undefined;
  }

  const date = new Date(text);

  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Author names from 1.1's `authors` or 1.0's `author`. */
function authorNames(item: Record<string, unknown>, feed: Record<string, unknown>): string | undefined {
  const fromList = (value: unknown) =>
    Array.isArray(value)
      ? value
          .map((author) => (isRecord(author) ? nonEmptyString(author.name) : undefined))
          .filter((name): name is string => !!name)
      : [];

  for (const source of [item, feed]) {
    const names = fromList(source.authors);

    if (names.length) {
      return names.join(", ");
    }

    if (isRecord(source.author) && nonEmptyString(source.author.name)) {
      return source.author.name as string;
    }
  }

  return undefined;
}

function toItem(item: Record<string, unknown>, feed: Record<string, unknown>): Record<string, unknown> {
  const id = item.id;
  const guid =
    typeof id === "string" ? id : typeof id === "number" ? String(id) : undefined;
  const contentHtml = nonEmptyString(item.content_html);
  const contentText = nonEmptyString(item.content_text);
  const published = toDate(item.date_published);
  const modified = toDate(item.date_modified);
  const imageUrl = nonEmptyString(item.image) ?? nonEmptyString(item.banner_image);
  const tags = Array.isArray(item.tags)
    ? item.tags.filter((tag): tag is string => typeof tag === "string" && !!tag.trim())
    : [];
  const enclosures = Array.isArray(item.attachments)
    ? item.attachments.filter(isRecord).flatMap((attachment) => {
        const url = nonEmptyString(attachment.url);

        if (!url) {
          return [];
        }

        return [
          {
            url,
            type: nonEmptyString(attachment.mime_type),
            title: nonEmptyString(attachment.title),
            length:
              typeof attachment.size_in_bytes === "number"
                ? String(attachment.size_in_bytes)
                : undefined,
          },
        ];
      })
    : [];

  const raw: Record<string, unknown> = {
    // The names feedparser gives RSS and Atom items, which placeholders use.
    guid,
    title: nonEmptyString(item.title),
    description: contentHtml ?? contentText,
    summary: nonEmptyString(item.summary),
    link: nonEmptyString(item.url) ?? nonEmptyString(item.external_url),
    pubdate: published ?? modified,
    date: modified ?? published,
    author: authorNames(item, feed),
    categories: tags,
    image: imageUrl ? { url: imageUrl } : undefined,
    enclosures,
    // JSON Feed's own fields, where they add something.
    external_url: nonEmptyString(item.external_url),
    banner_image: nonEmptyString(item.banner_image),
    content_text: contentHtml ? contentText : undefined,
    language: nonEmptyString(item.language),
    // feedparser puts the feed's own details on every item as "meta".
    meta: {
      title: nonEmptyString(feed.title),
      description: nonEmptyString(feed.description),
      link: nonEmptyString(feed.home_page_url),
    },
  };

  // Extensions (keys starting with "_") pass through, so adapters can carry
  // source-specific fields that placeholders can then use.
  for (const [key, value] of Object.entries(item)) {
    if (key.startsWith("_") && value !== undefined && value !== null) {
      raw[key] = value;
    }
  }

  return raw;
}

/**
 * Parses a JSON Feed document. Throws InvalidJsonFeedError when the text isn't
 * JSON, or isn't a JSON Feed document.
 */
export function parseJsonFeed(text: string): JsonFeedParseResult {
  let doc: unknown;

  try {
    doc = JSON.parse(text);
  } catch {
    throw new InvalidJsonFeedError("Not valid JSON");
  }

  if (!isRecord(doc) || typeof doc.version !== "string" || !doc.version.startsWith(VERSION_PREFIX)) {
    throw new InvalidJsonFeedError("Not a JSON Feed document");
  }

  if (!Array.isArray(doc.items)) {
    throw new InvalidJsonFeedError("JSON Feed has no items array");
  }

  return {
    feedTitle: nonEmptyString(doc.title),
    items: doc.items.filter(isRecord).map((item) => toItem(item, doc as Record<string, unknown>)),
  };
}
