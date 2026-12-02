import assert from "node:assert/strict";
import { test } from "node:test";

import { detectFacets, facetReport, facetsSnippet, postRecord } from "./facets";

const bytes = (text: string, start: number, end: number) =>
  new TextDecoder().decode(new TextEncoder().encode(text).slice(start, end));

test("finds links, hashtags, and mentions with UTF-8 byte offsets", () => {
  const text = "Shipped 🚀 thanks @bsky.app: https://example.com/a. #buildinpublic";

  const facets = detectFacets(text);

  assert.deepEqual(
    facets.map((item) => [item.kind, item.value]),
    [
      ["mention", "bsky.app"],
      ["link", "https://example.com/a"],
      ["tag", "buildinpublic"],
    ],
  );

  for (const item of facets) assert.equal(bytes(text, item.byteStart, item.byteEnd), item.text);

  const mention = facets[0];
  assert.ok(mention);
  assert.equal(mention.start, 18);
  assert.equal(mention.byteStart, 20);
});

test("only mentions a complete handle", () => {
  assert.deepEqual(
    detectFacets(
      "@bsky.app_extra @bsky.app.extra_more @bsky.app-extra_more @bsky.app- (@bsky.app) @bsky.app.",
    ).map((item) => [item.kind, item.text]),
    [
      ["mention", "@bsky.app"],
      ["mention", "@bsky.app"],
    ],
  );
});

test("trims trailing punctuation and unmatched parentheses from links", () => {
  const [link] = detectFacets("(see https://en.wikipedia.org/wiki/Foo_(bar)).");

  assert.equal(link?.value, "https://en.wikipedia.org/wiki/Foo_(bar)");
});

test("skips hashtags inside links, number-only tags, and handles that are not domains", () => {
  const facets = detectFacets("https://example.com/#anchor #2026 @alice hi@bsky.app #ok");

  assert.deepEqual(
    facets.map((item) => [item.kind, item.value]),
    [
      ["link", "https://example.com/#anchor"],
      ["tag", "ok"],
    ],
  );
});

test("counts graphemes and bytes against Bluesky's limits", () => {
  const family = "👨‍👩‍👧";

  assert.equal(facetReport(family.repeat(166)).graphemes, 166);
  assert.equal(facetReport(family.repeat(166)).bytes, 2988);
  assert.equal(facetReport(family.repeat(166)).fits, true);
  assert.equal(facetReport(family.repeat(167)).fits, false);
  assert.equal(facetReport("a".repeat(300)).fits, true);
  assert.equal(facetReport("a".repeat(301)).fits, false);
});

test("builds the post record with a DID placeholder for mentions", () => {
  const text = "hi @alice.bsky.social";

  const record = postRecord(text, detectFacets(text), "2026-12-01T12:00:00.000Z");

  assert.deepEqual(record, {
    $type: "app.bsky.feed.post",
    text,
    createdAt: "2026-12-01T12:00:00.000Z",
    facets: [
      {
        index: { byteStart: 3, byteEnd: 21 },
        features: [{ $type: "app.bsky.richtext.facet#mention", did: "<DID of alice.bsky.social>" }],
      },
    ],
  });
  assert.equal("facets" in postRecord("plain", [], "x"), false);
});

test("passes mentions to the SDK only when the text has one", () => {
  const plain = facetsSnippet("https://example.com", detectFacets("https://example.com"));

  assert.ok(!plain.includes("resolveHandle"));
  assert.ok(plain.includes("targets: [{ account }]"));

  const text = "hi @alice.bsky.social";
  const withMention = facetsSnippet(text, detectFacets(text));

  assert.ok(
    withMention.includes(
      'byteStart: 3, byteEnd: 21, did: await resolveHandle("alice.bsky.social")',
    ),
  );
  assert.ok(withMention.includes("options: { mentions }"));
});

test("ends a quoted link at its closing quote, keeping an apostrophe in the path", () => {
  for (const [text, uri] of [
    ['See "https://example.com" for details', "https://example.com"],
    ["See “https://example.com” for details", "https://example.com"],
    ["Voir «https://example.com».", "https://example.com"],
    ["See 'https://example.com/it's' now", "https://example.com/it's"],
    ["See 'https://example.com'—it's here", "https://example.com"],
    ["(see “https://example.com/a_(b)”)", "https://example.com/a_(b)"],
    ["no quotes https://example.com/rock'n'roll", "https://example.com/rock'n'roll"],
  ] as const) {
    const [link] = detectFacets(text);
    assert.equal(link?.value, uri, text);
    assert.equal(link?.text, uri, text);
  }
});
