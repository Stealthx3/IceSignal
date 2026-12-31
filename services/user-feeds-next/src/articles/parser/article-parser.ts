import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";
import advancedFormat from "dayjs/plugin/advancedFormat";
import { flatten } from "flat";
import { createHash } from "crypto";
import FeedParser from "feedparser";
import { ArticleIDResolver } from "./article-id-resolver";
import {
  InvalidJsonFeedError,
  looksLikeJsonFeed,
  parseJsonFeed,
} from "./json-feed";
import {
  extractExtraInfo,
  runPreProcessRules,
  runPostProcessRules,
} from "./utils";
import {
  type Article,
  type FlattenedArticleWithoutId,
  type UserFeedFormatOptions,
  type ParseArticlesResult,
  type PostProcessParserRule,
  ARTICLE_FIELD_DELIMITER,
} from "./types";
import { logger } from "../../shared/utils";

// Setup dayjs plugins
dayjs.extend(timezone);
dayjs.extend(utc);
dayjs.extend(advancedFormat);

const sha1Base = createHash("sha1");

export class FeedParseTimeoutException extends Error {
  constructor() {
    super("Feed parse timed out");
    this.name = "FeedParseTimeoutException";
  }
}

export class InvalidFeedException extends Error {
  constructor(
    message: string,
    readonly feedText: string
  ) {
    super(message);
    this.name = "InvalidFeedException";
  }
}

/**
 * Flatten a raw feedparser item into a flat key-value record.
 */
export function flattenArticle(
  input: Record<string, unknown>,
  options: {
    formatOptions?: UserFeedFormatOptions;
    useParserRules?: PostProcessParserRule[];
  }
): FlattenedArticleWithoutId {
  const base = flattenArticleLightweight(input, options);

  return enrichFlattenedArticle(base, options);
}

/**
 * Lightweight flatten: same as flattenArticle but skips extractExtraInfo and runPostProcessRules.
 * Used for pagination/search where extracted::/processed:: fields aren't needed.
 */
export function flattenArticleLightweight(
  input: Record<string, unknown>,
  options: {
    formatOptions?: UserFeedFormatOptions;
    useParserRules?: PostProcessParserRule[];
  }
): FlattenedArticleWithoutId {
  const flattened = flatten(input, {
    delimiter: ARTICLE_FIELD_DELIMITER,
  }) as Record<string, unknown>;

  const newRecord: FlattenedArticleWithoutId = runPreProcessRules(input);

  Object.entries(flattened).forEach(([key, value]) => {
    if (!value) {
      return;
    }

    if (typeof value === "string") {
      const trimmed = value.trim();

      if (trimmed.length) {
        newRecord[key] = trimmed;
      }

      return;
    }

    if (value instanceof Date) {
      const requestedTimezone = options.formatOptions?.dateTimezone || "UTC";
      let dateVal;

      try {
        if (/[^\x00-\x7F]/.test(requestedTimezone)) {
          throw new Error("Invalid timezone");
        }
        dateVal = dayjs(value).tz(requestedTimezone);
      } catch {
        logger.debug(`Invalid timezone "${requestedTimezone}", falling back to UTC`);
        dateVal = dayjs(value).utc();
      }

      dateVal = dateVal.locale(options.formatOptions?.dateLocale || "en");
      let stringDate = dateVal.format();

      try {
        if (options.formatOptions?.dateFormat) {
          stringDate = dateVal.format(options.formatOptions.dateFormat);
        }
      } catch {
        // Ignore format errors
      }

      newRecord[key] = stringDate;

      return;
    }

    if ({}.constructor === value.constructor) {
      if (Object.keys(value as object).length) {
        throw new Error(
          "Non-empty object found in flattened record. " +
            'Check that "flatten" is working as intended'
        );
      }

      return;
    }

    if (Array.isArray(value)) {
      if (value.length) {
        throw new Error(
          "Non-empty array found in flattened record. " +
            'Check that "flatten" is working as intended'
        );
      }

      return;
    }

    newRecord[key] = String(value);
  });

  return newRecord;
}

/**
 * Enrich a lightweight-flattened article with extracted:: and processed:: fields.
 * Runs the expensive operations that flattenArticleLightweight skips.
 */
export function enrichFlattenedArticle(
  flattened: FlattenedArticleWithoutId,
  options: { useParserRules?: PostProcessParserRule[] }
): FlattenedArticleWithoutId {
  const enriched = { ...flattened };

  const entries = Object.entries(flattened);

  for (let i = 0; i < entries.length; i++) {
    const [key, value] = entries[i]!;

    const { images: imageList, anchors: anchorList } = extractExtraInfo(value);

    if (imageList.length) {
      for (let j = 0; j < imageList.length; j++) {
        enriched[`extracted::${key}::image${j + 1}`] = imageList[j]!;
      }
    }

    if (anchorList.length) {
      for (let j = 0; j < anchorList.length; j++) {
        enriched[`extracted::${key}::anchor${j + 1}`] = anchorList[j]!;
      }
    }
  }

  return runPostProcessRules(enriched, options.useParserRules);
}

type ParseOptions = {
  timeout?: number;
  formatOptions?: UserFeedFormatOptions;
  useParserRules?: PostProcessParserRule[];
  lightweight?: boolean;
};

type RawItem = Record<string, unknown> & { date?: Date | null; pubdate?: Date | null };

/**
 * Turns raw items (from feedparser, or from a JSON Feed document) into
 * articles: picks the ID type, flattens each item and checks the ID hashes.
 */
function buildParseResult(
  rawArticles: RawItem[],
  feedTitle: string | undefined,
  options: ParseOptions
): ParseArticlesResult {
  if (rawArticles.length === 0) {
    return { articles: [], feed: { title: feedTitle } };
  }

  const idResolver = new ArticleIDResolver();

  for (const item of rawArticles) {
    idResolver.recordArticle(item as never);
  }

  const idType = idResolver.getIDType();

  if (!idType) {
    throw new Error("No ID type found when parsing articles for feed");
  }

  const mappedArticles: Article[] = rawArticles.map((rawArticle) => {
    const id = ArticleIDResolver.getIDTypeValue(rawArticle as never, idType);

    const flattenFn = options.lightweight
      ? flattenArticleLightweight
      : flattenArticle;
    const flattened = flattenFn(rawArticle as never, {
      formatOptions: options.formatOptions,
      useParserRules: options.useParserRules,
    });

    return {
      flattened: {
        ...flattened,
        id,
        idHash: sha1Base.copy().update(id).digest("hex"),
      },
      raw: {
        date:
          !!rawArticle.date && dayjs(rawArticle.date).isValid()
            ? rawArticle.date.toISOString()
            : undefined,
        pubdate:
          !!rawArticle.pubdate && dayjs(rawArticle.pubdate).isValid()
            ? rawArticle.pubdate.toISOString()
            : undefined,
      },
    };
  });

  // Check for duplicate id hashes
  const idHashes = new Set<string>();

  for (const article of mappedArticles) {
    const idHash = article.flattened.idHash;

    if (!idHash) {
      throw new Error("Some articles are missing id hash");
    }

    if (idHashes.has(idHash)) {
      logger.warn(
        `Feed has duplicate article id hash: ${article.flattened.idHash}`,
        {
          id: article.flattened.id,
          idHash,
        }
      );
    }

    idHashes.add(idHash);
  }

  return { feed: { title: feedTitle }, articles: mappedArticles };
}

/**
 * Parse a feed document into articles: RSS or Atom XML, or JSON Feed 1.0 and
 * 1.1 (detected from the text, whatever the content type).
 */
export async function parseArticlesFromXml(
  xml: string,
  options: ParseOptions = {}
): Promise<ParseArticlesResult> {
  if (looksLikeJsonFeed(xml)) {
    let parsed;

    try {
      parsed = parseJsonFeed(xml);
    } catch (err) {
      if (err instanceof InvalidJsonFeedError) {
        throw new InvalidFeedException("Invalid feed", xml);
      }

      throw err;
    }

    return buildParseResult(parsed.items as RawItem[], parsed.feedTitle, options);
  }

  const feedparser = new FeedParser({});
  const rawArticles: FeedParser.Item[] = [];

  const promise = new Promise<ParseArticlesResult>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new FeedParseTimeoutException());
    }, options?.timeout || 10000);

    feedparser.on("error", (err: Error) => {
      clearTimeout(timeout);

      if (
        err.message === "Not a feed" ||
        err.message.startsWith("Unexpected end")
      ) {
        reject(new InvalidFeedException("Invalid feed", xml));
      } else {
        reject(err);
      }
    });

    feedparser.on("readable", function (this: FeedParser) {
      let item;

      do {
        item = this.read();

        if (item) {
          rawArticles.push(item);
        }
      } while (item);
    });

    feedparser.on("end", () => {
      clearTimeout(timeout);

      try {
        resolve(
          buildParseResult(
            rawArticles as unknown as RawItem[],
            feedparser.meta?.title,
            options
          )
        );
      } catch (err) {
        reject(err);
      }
    });
  });

  feedparser.write(xml);
  feedparser.end();

  return promise;
}
