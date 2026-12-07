import assert from "node:assert/strict";
import { test } from "node:test";

import { measureForTarget, splitThread, THREAD_LIMITS, threadSnippet } from "./split";
import { renderThreadSplitter, SAMPLE_THREAD } from "./thread-splitter";
import { threadSplitter } from "./tools";

test("returns no posts for empty or whitespace-only input", () => {
  assert.deepEqual(splitThread("   \n\n  ", { target: "all", numbering: "slash" }).posts, []);
});

test("keeps a short post as one post without adding a 1/1 suffix", () => {
  const result = splitThread("Hello world.", { target: "x", numbering: "slash" });

  assert.equal(result.posts.length, 1);
  assert.equal(result.posts[0]?.text, "Hello world.");
  assert.equal(result.posts[0]?.metrics.fits, true);
});

test("counts URLs as 23 weighted chars on X but full length on Bluesky", () => {
  const url = "https://example.com/" + "a".repeat(80);
  const draft = `${"w ".repeat(115)}${url}`;

  const xResult = splitThread(draft, { target: "x", numbering: "none" });
  assert.equal(xResult.posts.length, 1);
  assert.equal(xResult.posts[0]?.metrics.fits, true);
  assert.ok((xResult.posts[0]?.metrics.xWeighted ?? 999) <= THREAD_LIMITS.xWeighted);

  const bskyResult = splitThread(draft, { target: "bluesky", numbering: "none" });
  assert.equal(bskyResult.posts.length, 2);

  for (const post of bskyResult.posts) {
    assert.equal(post.metrics.fits, true);
    assert.ok(post.metrics.blueskyGraphemes <= THREAD_LIMITS.blueskyGraphemes);
  }

  assert.ok(
    bskyResult.posts.some((post) => post.text.includes(url)),
    "URL stays intact",
  );
});

test("splits sample thread for all three platforms and every post satisfies all limits", () => {
  const result = splitThread(SAMPLE_THREAD, { target: "all", numbering: "slash" });

  assert.ok(result.posts.length >= 3);

  for (const [idx, post] of result.posts.entries()) {
    assert.equal(post.index, idx + 1);
    assert.equal(post.total, result.posts.length);
    assert.ok(post.text.endsWith(` ${idx + 1}/${result.posts.length}`));
    assert.equal(post.metrics.fits, true);
    assert.ok(post.metrics.xWeighted <= THREAD_LIMITS.xWeighted);
    assert.ok(post.metrics.blueskyGraphemes <= THREAD_LIMITS.blueskyGraphemes);
    assert.ok(post.metrics.blueskyBytes <= THREAD_LIMITS.blueskyBytes);
    assert.ok(post.metrics.threadsGraphemes <= THREAD_LIMITS.threadsGraphemes);
  }
});

test("re-computes suffix budget when crossing from 9 to 10+ posts", () => {
  const sentence = "This sentence is sixty characters long for thread testing. ";
  const draft = sentence.repeat(48);
  const result = splitThread(draft, { target: "x", numbering: "parens" });

  assert.ok(result.posts.length >= 10);

  for (const post of result.posts) {
    assert.equal(post.metrics.fits, true);
    assert.ok(post.metrics.xWeighted <= THREAD_LIMITS.xWeighted);
    assert.ok(post.text.endsWith(` (${post.index}/${result.posts.length})`));
  }
});

test("respects Bluesky 3,000 UTF-8 byte cap for multi-byte family emoji", () => {
  // Each family emoji is 1 grapheme but 25 UTF-8 bytes; 150 graphemes = 3,750 bytes.
  const family = "👨‍👩‍👧‍👦";
  const draft = Array.from({ length: 150 }, () => family).join("");
  const result = splitThread(draft, { target: "bluesky", numbering: "none" });

  assert.ok(result.posts.length >= 2);

  for (const post of result.posts) {
    assert.equal(post.metrics.fits, true);
    assert.ok(post.metrics.blueskyBytes <= THREAD_LIMITS.blueskyBytes);
    assert.equal(post.hardBroken, true);
    // Re-measuring verifies no family emoji was torn mid-cluster.
    assert.equal(measureForTarget(post.text, "bluesky").fits, true);
  }
});

test("honors explicit --- manual breaks", () => {
  const result = splitThread("First part.\n---\nSecond part.", {
    target: "threads",
    numbering: "slash",
  });

  assert.equal(result.posts.length, 2);
  assert.equal(result.posts[0]?.text, "First part. 1/2");
  assert.equal(result.posts[1]?.text, "Second part. 2/2");
});

test("generates Social SDK publishSequence snippets for each target", () => {
  const allResult = splitThread(SAMPLE_THREAD, { target: "all", numbering: "slash" });
  const allCode = threadSnippet(allResult.posts, "all");

  assert.ok(allCode.includes("@opencoredev/social-sdk/x"));
  assert.ok(allCode.includes("@opencoredev/social-sdk/bluesky"));
  assert.ok(allCode.includes("@opencoredev/social-sdk/threads"));
  assert.ok(allCode.includes("social.posts.publishSequence"));
  assert.ok(allCode.includes("replyToPrevious: true"));
  assert.ok(allCode.includes("stopOnFailure: false"));

  const xOnly = splitThread(SAMPLE_THREAD, { target: "x", numbering: "slash" });
  const xCode = threadSnippet(xOnly.posts, "x");

  assert.ok(xCode.includes("stopOnFailure: true"));

  const singleResult = splitThread("One short post.", { target: "x", numbering: "slash" });
  const singleCode = threadSnippet(singleResult.posts, "x");
  assert.ok(singleCode.includes("social.posts.publish("));
  assert.ok(!singleCode.includes("publishSequence"));
});

test("keeps a 310-char tracking URL intact and flags overflow on Bluesky and All", () => {
  const longUrl = `https://example.com/launch?utm_source=newsletter&token=${"a".repeat(255)}`;

  assert.ok(longUrl.length >= 310);

  const bsky = splitThread(`Read more: ${longUrl}`, { target: "bluesky", numbering: "slash" });

  assert.equal(bsky.hasOverflow, true);
  assert.ok(
    bsky.posts.some((post) => post.text.includes(longUrl)),
    "URL kept intact on Bluesky",
  );
  assert.ok(bsky.posts.some((post) => post.oversizedUrl && !post.metrics.fits));

  const all = splitThread(`Read more: ${longUrl}`, { target: "all", numbering: "slash" });

  assert.equal(all.hasOverflow, true);
  assert.ok(
    all.posts.some((post) => post.text.includes(longUrl)),
    "URL kept intact in All mode",
  );
  assert.ok(threadSnippet(all.posts, "all").includes("Over limit:"));

  const xOnly = splitThread(`Read more: ${longUrl}`, { target: "x", numbering: "slash" });

  assert.equal(xOnly.hasOverflow, false);
  assert.equal(xOnly.posts.length, 1);
  assert.equal(xOnly.posts[0]?.metrics.fits, true);
});

test("renders /tools/thread-splitter HTML with title <= 47 chars and JSON-LD", () => {
  assert.ok(threadSplitter.title.length <= 47);

  const html = renderThreadSplitter();
  assert.ok(html.includes(`"@type":"SoftwareApplication"`));
  assert.ok(html.includes(`"@type":"BreadcrumbList"`));
  assert.ok(html.includes(`"@type":"FAQPage"`));
  assert.ok(html.includes('id="posts-list"'));
  assert.ok(html.includes('id="snippet"'));
});
