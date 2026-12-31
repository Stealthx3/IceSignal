// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 IceSignal contributors
import { describe, it } from "node:test";
import assert from "node:assert";
import {
  InvalidJsonFeedError,
  looksLikeJsonFeed,
  parseJsonFeed,
} from "./json-feed";
import { parseArticlesFromXml, InvalidFeedException, ARTICLE_FIELD_DELIMITER } from ".";

const DL = ARTICLE_FIELD_DELIMITER;

// A synthetic JSON Feed 1.1 document (example.com only).
const FEED_1_1 = JSON.stringify({
  version: "https://jsonfeed.org/version/1.1",
  title: "Example Notes",
  home_page_url: "https://example.com/",
  feed_url: "https://example.com/feed.json",
  description: "Notes from an example site",
  authors: [{ name: "Example Desk" }],
  items: [
    {
      id: "https://example.com/notes/2",
      url: "https://example.com/notes/2",
      title: "Second note",
      content_html: "<p>Second <b>note</b> body</p>",
      content_text: "Second note body",
      summary: "The second note",
      image: "https://example.com/images/2.png",
      date_published: "2026-12-02T10:00:00Z",
      date_modified: "2026-12-03T08:30:00Z",
      authors: [{ name: "Ada" }, { name: "Grace" }],
      tags: ["release", "notes"],
      attachments: [
        { url: "https://example.com/audio/2.mp3", mime_type: "audio/mpeg", size_in_bytes: 1234 },
      ],
      _icesignal: { source: "example", stars: 3 },
    },
    {
      id: 1,
      external_url: "https://example.com/elsewhere/1",
      content_text: "First note, text only",
      date_published: "2026-12-01T10:00:00Z",
    },
  ],
});

// JSON Feed 1.0: a single "author" object.
const FEED_1_0 = JSON.stringify({
  version: "https://jsonfeed.org/version/1",
  title: "Old Example",
  author: { name: "Example Author" },
  items: [{ id: "a", title: "Hello", content_text: "Hi", url: "https://example.com/a" }],
});

describe("looksLikeJsonFeed", () => {
  it("accepts a JSON Feed document, with leading whitespace", () => {
    assert.strictEqual(looksLikeJsonFeed(`\n  ${FEED_1_1}`), true);
  });

  it("rejects XML and other JSON", () => {
    assert.strictEqual(looksLikeJsonFeed("<?xml version=\"1.0\"?><rss></rss>"), false);
    assert.strictEqual(looksLikeJsonFeed('{"hello":"world"}'), false);
    assert.strictEqual(looksLikeJsonFeed(""), false);
  });
});

describe("parseJsonFeed", () => {
  it("maps 1.1 items onto feedparser's item names", () => {
    const { feedTitle, items } = parseJsonFeed(FEED_1_1);
    const [second, first] = items;

    assert.strictEqual(feedTitle, "Example Notes");
    assert.strictEqual(second!.guid, "https://example.com/notes/2");
    assert.strictEqual(second!.title, "Second note");
    assert.strictEqual(second!.description, "<p>Second <b>note</b> body</p>");
    assert.strictEqual(second!.content_text, "Second note body");
    assert.strictEqual(second!.summary, "The second note");
    assert.strictEqual(second!.link, "https://example.com/notes/2");
    assert.strictEqual(second!.author, "Ada, Grace");
    assert.deepStrictEqual(second!.categories, ["release", "notes"]);
    assert.deepStrictEqual(second!.image, { url: "https://example.com/images/2.png" });
    assert.deepStrictEqual(second!.enclosures, [
      { url: "https://example.com/audio/2.mp3", type: "audio/mpeg", title: undefined, length: "1234" },
    ]);
    assert.strictEqual((second!.pubdate as Date).toISOString(), "2026-12-02T10:00:00.000Z");
    assert.strictEqual((second!.date as Date).toISOString(), "2026-12-03T08:30:00.000Z");
    assert.deepStrictEqual(second!._icesignal, { source: "example", stars: 3 });
    assert.deepStrictEqual(second!.meta, {
      title: "Example Notes",
      description: "Notes from an example site",
      link: "https://example.com/",
    });

    // Numeric IDs become strings; text-only content and external_url fill in.
    assert.strictEqual(first!.guid, "1");
    assert.strictEqual(first!.description, "First note, text only");
    assert.strictEqual(first!.content_text, undefined);
    assert.strictEqual(first!.link, "https://example.com/elsewhere/1");
    assert.strictEqual(first!.author, "Example Desk");
  });

  it("reads 1.0's single author", () => {
    const { items } = parseJsonFeed(FEED_1_0);

    assert.strictEqual(items[0]!.author, "Example Author");
  });

  it("rejects text that isn't a JSON Feed document", () => {
    assert.throws(() => parseJsonFeed("{not json"), InvalidJsonFeedError);
    assert.throws(
      () => parseJsonFeed('{"version":"https://example.com/other","items":[]}'),
      InvalidJsonFeedError
    );
    assert.throws(
      () => parseJsonFeed('{"version":"https://jsonfeed.org/version/1.1","title":"x"}'),
      InvalidJsonFeedError
    );
  });
});

describe("parseArticlesFromXml with JSON Feed", () => {
  it("returns articles with IDs, flattened fields and dates", async () => {
    const result = await parseArticlesFromXml(FEED_1_1);

    assert.strictEqual(result.feed.title, "Example Notes");
    assert.strictEqual(result.articles.length, 2);

    const [second, first] = result.articles;

    assert.strictEqual(second!.flattened.id, "https://example.com/notes/2");
    assert.strictEqual(first!.flattened.id, "1");
    assert.ok(second!.flattened.idHash);
    assert.notStrictEqual(second!.flattened.idHash, first!.flattened.idHash);
    assert.strictEqual(second!.flattened.title, "Second note");
    assert.strictEqual(second!.flattened.link, "https://example.com/notes/2");
    assert.strictEqual(second!.flattened[`categories${DL}0`], "release");
    assert.strictEqual(second!.flattened[`image${DL}url`], "https://example.com/images/2.png");
    assert.strictEqual(second!.flattened[`_icesignal${DL}source`], "example");
    assert.strictEqual(second!.flattened[`meta${DL}title`], "Example Notes");
    assert.strictEqual(second!.raw.pubdate, "2026-12-02T10:00:00.000Z");
    assert.strictEqual(second!.raw.date, "2026-12-03T08:30:00.000Z");
  });

  it("returns no articles for an empty items array", async () => {
    const result = await parseArticlesFromXml(
      JSON.stringify({ version: "https://jsonfeed.org/version/1.1", title: "Empty", items: [] })
    );

    assert.deepStrictEqual(result, { articles: [], feed: { title: "Empty" } });
  });

  it("reports a broken JSON Feed document as an invalid feed", async () => {
    await assert.rejects(
      parseArticlesFromXml('{"version":"https://jsonfeed.org/version/1.1", "items": ['),
      InvalidFeedException
    );
  });

  it("still parses RSS", async () => {
    const result = await parseArticlesFromXml(`<?xml version="1.0"?>
<rss version="2.0"><channel><title>RSS</title>
<item><title>One</title><guid>one</guid><link>https://example.com/1</link></item>
</channel></rss>`);

    assert.strictEqual(result.feed.title, "RSS");
    assert.strictEqual(result.articles[0]!.flattened.id, "one");
  });
});

describe("switching a Reddit .rss feed to the Reddit source adapter", () => {
  // A synthetic feed in the shape of Reddit's Atom listing: each entry's id
  // is the post's fullname. The adapter's JSON Feed uses the same fullname as
  // each item's id, so the switch must not change any article's ID.
  const ATOM = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>example</title>
  <id>/r/example/.rss</id>
  <updated>2026-12-30T10:00:00+00:00</updated>
  <entry>
    <author><name>/u/example_poster</name><uri>https://www.reddit.com/user/example_poster</uri></author>
    <category term="example" label="r/example"/>
    <content type="html">&lt;div class="md"&gt;&lt;p&gt;Body&lt;/p&gt;&lt;/div&gt;</content>
    <id>t3_abc123</id>
    <link href="https://www.reddit.com/r/example/comments/abc123/first_post/" />
    <updated>2026-12-30T09:00:00+00:00</updated>
    <published>2026-12-30T09:00:00+00:00</published>
    <title>First post</title>
  </entry>
  <entry>
    <author><name>/u/example_poster</name><uri>https://www.reddit.com/user/example_poster</uri></author>
    <category term="example" label="r/example"/>
    <content type="html">&lt;a href="https://example.com/article"&gt;[link]&lt;/a&gt;</content>
    <id>t3_def456</id>
    <link href="https://www.reddit.com/r/example/comments/def456/second_post/" />
    <updated>2026-12-30T08:00:00+00:00</updated>
    <published>2026-12-30T08:00:00+00:00</published>
    <title>Second post</title>
  </entry>
</feed>`;

  const JSON_FEED = JSON.stringify({
    version: "https://jsonfeed.org/version/1.1",
    title: "r/example",
    items: [
      {
        id: "t3_abc123",
        url: "https://www.reddit.com/r/example/comments/abc123/first_post/",
        title: "First post",
        content_html: '<div class="md"><p>Body</p></div>',
        date_published: "2026-12-30T09:00:00.000Z",
        authors: [{ name: "/u/example_poster" }],
        tags: ["example"],
      },
      {
        id: "t3_def456",
        url: "https://www.reddit.com/r/example/comments/def456/second_post/",
        external_url: "https://example.com/article",
        title: "Second post",
        content_html: '<a href="https://example.com/article">[link]</a>',
        date_published: "2026-12-30T08:00:00.000Z",
        authors: [{ name: "/u/example_poster" }],
        tags: ["example"],
      },
    ],
  });

  it("keeps every article's ID, title, link and author", async () => {
    const fromAtom = await parseArticlesFromXml(ATOM);
    const fromJson = await parseArticlesFromXml(JSON_FEED);
    const pick = (result: typeof fromAtom) =>
      result.articles.map((a) => ({
        id: a.flattened.id,
        idHash: a.flattened.idHash,
        title: a.flattened.title,
        link: a.flattened.link,
        author: a.flattened.author,
      }));

    assert.deepStrictEqual(pick(fromJson), pick(fromAtom));
    assert.deepStrictEqual(
      fromJson.articles.map((a) => a.flattened.id),
      ["t3_abc123", "t3_def456"]
    );
  });
});

describe("filtering on a source extension (_reddit.over_18)", () => {
  it("leaves NSFW posts out with \"_reddit__over_18 does not contain true\"", async () => {
    const {
      getArticleFilterResults,
      ExpressionType,
      LogicalExpressionOperator,
      RelationalExpressionLeft,
      RelationalExpressionOperator,
      RelationalExpressionRight,
    } = await import("../filters");
    const feed = JSON.stringify({
      version: "https://jsonfeed.org/version/1.1",
      title: "r/example",
      items: [
        {
          id: "t3_nsfw",
          url: "https://www.reddit.com/r/example/comments/nsfw/",
          title: "NSFW post",
          _reddit: { over_18: true },
        },
        {
          id: "t3_sfw",
          url: "https://www.reddit.com/r/example/comments/sfw/",
          title: "Other post",
          _reddit: { over_18: false },
        },
      ],
    });
    const { articles } = await parseArticlesFromXml(feed);
    const byId = Object.fromEntries(articles.map((a) => [a.flattened.id, a]));

    // The parser flattens the extension with the field delimiter and drops
    // false values: the field is "true" on NSFW posts and missing otherwise.
    assert.strictEqual(byId.t3_nsfw!.flattened[`_reddit${DL}over_18`], "true");
    assert.strictEqual(byId.t3_sfw!.flattened[`_reddit${DL}over_18`], undefined);

    const expression = {
      type: ExpressionType.Logical,
      op: LogicalExpressionOperator.And,
      children: [
        {
          type: ExpressionType.Relational,
          op: RelationalExpressionOperator.Contains,
          not: true,
          left: { type: RelationalExpressionLeft.Article, value: `_reddit${DL}over_18` },
          right: { type: RelationalExpressionRight.String, value: "true" },
        },
      ],
    } as const;

    assert.strictEqual(getArticleFilterResults(expression as never, byId.t3_nsfw!).result, false);
    assert.strictEqual(getArticleFilterResults(expression as never, byId.t3_sfw!).result, true);
  });
});
