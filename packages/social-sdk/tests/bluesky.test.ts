import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { bluesky } from "../src/platforms/bluesky.js";
import { SocialError } from "../src/core/errors.js";
import {
  connectedAccountRef,
  type AdapterOperationContext,
  type JsonObject,
  type JsonValue,
  type PreparedPublishTarget,
} from "../src/core/index.js";
import { definedFields } from "../src/core/fields.js";
import { isJsonValue, parseJson } from "../src/transport/json.js";
import { array, object } from "../src/transport/validation.js";

function response(value: JsonValue, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function context(): AdapterOperationContext {
  return {
    backendInstance: "direct",
    correlationId: "test",
    retryBudget: { maxAttempts: 1, maxElapsedMs: 10_000 },
  };
}

describe("Bluesky adapter", () => {
  it("reads the documented timeline, feed-generator, and author-feed XRPC routes", async () => {
    const requests: URL[] = [];

    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
      fetch: async (input) => {
        const url = new URL(String(input));

        requests.push(url);

        return response({ feed: [{ post: { uri: "at://post" } }], cursor: "next" });
      },
    });

    const account = connectedAccountRef({
      backend: "direct",
      platform: "bluesky",
      accountId: "did:plc:test",
    });

    const timeline = await adapter.native!.getTimeline({
      account,
      algorithm: "reverse-chronological",
      limit: 30,
      cursor: "before",
      context: context(),
    });

    const feed = await adapter.native!.getFeed({
      account,
      feed: "at://did:plc:feed/app.bsky.feed.generator/discover",
      limit: 20,
      context: context(),
    });

    const author = await adapter.native!.getAuthorFeed({
      account,
      actor: "did:plc:author",
      filter: "posts_with_media",
      context: context(),
    });

    assert.equal(timeline.feed[0]?.["post"] !== undefined, true);
    assert.equal(feed.cursor, "next");
    assert.equal(author.feed.length, 1);
    assert.equal(requests[0]?.pathname, "/xrpc/app.bsky.feed.getTimeline");
    assert.equal(requests[0]?.searchParams.get("algorithm"), "reverse-chronological");
    assert.equal(requests[0]?.searchParams.get("limit"), "30");
    assert.equal(requests[0]?.searchParams.get("cursor"), "before");
    assert.equal(requests[1]?.pathname, "/xrpc/app.bsky.feed.getFeed");
    assert.equal(requests[1]?.searchParams.get("limit"), "20");
    assert.equal(
      requests[1]?.searchParams.get("feed"),
      "at://did:plc:feed/app.bsky.feed.generator/discover",
    );
    assert.equal(requests[2]?.pathname, "/xrpc/app.bsky.feed.getAuthorFeed");
    assert.equal(requests[2]?.searchParams.get("limit"), "50");
    assert.equal(requests[2]?.searchParams.get("actor"), "did:plc:author");
    assert.equal(requests[2]?.searchParams.get("filter"), "posts_with_media");
  });

  it("rejects an empty Bluesky feed-generator URI before network access", async () => {
    let requests = 0;

    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
      fetch: async () => {
        requests++;

        return response({ feed: [] });
      },
    });

    const account = connectedAccountRef({
      backend: "direct",
      platform: "bluesky",
      accountId: "did:plc:test",
    });

    await assert.rejects(
      adapter.native!.getFeed({ account, feed: " ", context: context() }),
      /AT-URI/,
    );
    assert.equal(requests, 0);
  });

  it("labels feed input errors and rejects incomplete feed responses", async () => {
    const account = connectedAccountRef({
      backend: "direct",
      platform: "bluesky",
      accountId: "did:plc:test",
    });

    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
      fetch: async () => response({ cursor: "next" }),
    });

    let timelineError: SocialError | undefined;

    try {
      await adapter.native!.getTimeline({ account, limit: 101, context: context() });
    } catch (error) {
      if (error instanceof SocialError) timelineError = error;
    }

    assert.equal(timelineError?.operation, "bluesky.feeds.timeline");
    assert.equal(timelineError?.code, "invalid_input");
    await assert.rejects(
      adapter.native!.getFeed({
        account,
        feed: "at://did:plc:feed/app.bsky.feed.generator/discover",
        context: context(),
      }),
      /did not include a feed array/,
    );
  });

  it("searches posts with typed filters and preserves pagination metadata", async () => {
    const requests: string[] = [];

    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
      fetch: async (input) => {
        requests.push(String(input));

        return response({
          cursor: "next-cursor",
          hitsTotal: 42,
          posts: [{ uri: "at://did:plc:author/app.bsky.feed.post/p1", text: "hello" }],
        });
      },
    });

    const account = connectedAccountRef({
      backend: "direct",
      platform: "bluesky",
      accountId: "did:plc:test",
    });

    const result = await adapter.native?.searchPosts({
      account,
      query: "hello world",
      limit: 25,
      sort: "top",
      since: "2026-01-01",
      until: "2026-02-01",
      author: "alice.example",
      tags: ["news", ""],
      context: context(),
    });

    const url = new URL(requests[0]!);
    assert.equal(url.pathname, "/xrpc/app.bsky.feed.searchPosts");
    assert.equal(url.searchParams.get("q"), "hello world");
    assert.equal(url.searchParams.get("sort"), "top");
    assert.deepEqual(url.searchParams.getAll("tag"), ["news"]);
    assert.equal(result?.posts[0]?.["uri"], "at://did:plc:author/app.bsky.feed.post/p1");
    assert.equal(result?.cursor, "next-cursor");
    assert.equal(result?.hitsTotal, 42);
  });

  it("rejects empty or out-of-range Bluesky search input before network access", async () => {
    let requests = 0;

    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
      fetch: async () => {
        requests++;

        return response({ posts: [] });
      },
    });

    const account = connectedAccountRef({
      backend: "direct",
      platform: "bluesky",
      accountId: "did:plc:test",
    });

    assert.ok(adapter.native);
    await assert.rejects(
      adapter.native.searchPosts({ account, query: "   ", context: context() }),
      /search query is required/,
    );
    await assert.rejects(
      adapter.native.searchPosts({ account, query: "hello", limit: 101, context: context() }),
      /page size must be between 1 and 100/,
    );
    assert.equal(requests, 0);
  });

  it("performs typed like and unlike mutations with ownership checks", async () => {
    const requests: Array<{ url: string; body?: string; headers?: Headers }> = [];

    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
      fetch: async (input, init) => {
        requests.push({
          url: String(input),
          ...definedFields({ body: init?.body === undefined ? undefined : String(init.body) }),
          headers: new Headers(init?.headers),
        });

        return response({ uri: "at://did:plc:test/app.bsky.feed.like/r1", cid: "bafy" });
      },
    });

    const account = connectedAccountRef({
      backend: "direct",
      platform: "bluesky",
      accountId: "did:plc:test",
    });

    const like = await adapter.native?.likePost({
      account,
      post: { uri: "at://did:plc:test/app.bsky.feed.post/p1", cid: "cid" },
      context: context(),
    });

    assert.equal(like?.uri, "at://did:plc:test/app.bsky.feed.like/r1");
    assert.match(requests[0]?.url ?? "", /com\.atproto\.repo\.createRecord/);
    assert.match(requests[0]?.body ?? "", /app\.bsky\.feed\.like/);
    assert.equal(requests[0]?.headers?.get("content-type"), "application/json");
    await adapter.native?.unlikePost({ account, likeUri: like?.uri ?? "", context: context() });
    assert.match(requests[1]?.url ?? "", /com\.atproto\.repo\.deleteRecord/);
    await assert.rejects(async () =>
      adapter.native?.likePost({
        account: connectedAccountRef({
          backend: "direct",
          platform: "bluesky",
          accountId: "did:plc:other",
        }),
        post: { uri: "at://x", cid: "c" },
        context: context(),
      }),
    );
  });
  it("routes OAuthSession requests through fetchHandler without bearer extraction", async () => {
    const requests: RequestInit[] = [];

    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test" },
      session: {
        did: "did:plc:test",
        fetchHandler: async (pathname, init) => {
          assert.equal(pathname, "/xrpc/com.atproto.repo.createRecord");
          requests.push(init ?? {});

          return response({ uri: "at://did:plc:test/app.bsky.feed.post/session", cid: "cid" });
        },
      },
    });

    const account = connectedAccountRef({
      backend: "direct",
      platform: "bluesky",
      accountId: "did:plc:test",
    });

    const result = await adapter.posts?.publishTarget(
      { targetIndex: 0, targetKey: "session", account, content: { text: "hello" } },
      context(),
    );

    assert.equal(result?.state, "published");
    assert.equal(requests.length, 1);
    const headers = new Headers(requests[0]?.headers);
    assert.equal(headers.has("authorization"), false);
    assert.equal(headers.get("content-type"), "application/json");
  });

  it("lists only the configured credential-ready account", async () => {
    const adapter = bluesky({
      backend: "direct",
      auth: {
        service: "https://bsky.example",
        did: "did:plc:test",
        handle: "ada.example",
        accessJwt: "jwt",
      },
      fetch: async () => response({ did: "did:plc:test", handle: "ada.example" }),
    });

    const listed = await adapter.accounts?.list({}, context());
    assert.equal(listed?.items[0]?.ref.accountId, "did:plc:test");
    assert.equal(listed?.items[0]?.handle, "ada.example");
  });

  it("creates a text post and encodes link facets using UTF-8 byte offsets", async () => {
    let requestBody: JsonObject | undefined;

    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
      fetch: async (_input, init) => {
        const parsed: unknown = JSON.parse(String(init?.body));
        assert.ok(isJsonValue(parsed), "Request body must be JSON");
        requestBody = object(parsed);

        return response({ uri: "at://did:plc:test/app.bsky.feed.post/one", cid: "bafyreione" });
      },
    });

    const account = connectedAccountRef({
      backend: "direct",
      platform: "bluesky",
      accountId: "did:plc:test",
    });

    const target: PreparedPublishTarget = {
      targetIndex: 0,
      targetKey: "direct:bluesky:did:plc:test",
      account,
      content: { text: "Olá https://example.com" },
    };

    const outcome = await adapter.posts?.publishTarget(target, context());
    assert.equal(outcome?.state, "published");

    const facets = array(object(requestBody?.["record"])["facets"]);

    assert.deepEqual(object(facets[0])["index"], { byteStart: 5, byteEnd: 24 });
  });

  for (const [label, text, uri] of [
    ["straight double quotes", 'See "https://example.com" for details', "https://example.com"],
    ["straight single quotes", "See 'https://example.com/a' now", "https://example.com/a"],
    [
      "curly double quotes",
      "See \u201chttps://example.com\u201d for details",
      "https://example.com",
    ],
    [
      "curly single quotes",
      "See \u2018https://example.com/path\u2019.",
      "https://example.com/path",
    ],
    ["guillemets", "Voir \u00abhttps://example.com\u00bb.", "https://example.com"],
    [
      "curly quotes around a path ending in an apostrophe",
      "See \u201chttps://example.com/files/rockin'\u201d",
      "https://example.com/files/rockin'",
    ],
    [
      "curly quotes followed by a dash",
      "See \u201chttps://example.com\u201d\u2014details below",
      "https://example.com",
    ],
    [
      "straight single quotes around a path with an apostrophe",
      "See 'https://example.com/it's' now",
      "https://example.com/it's",
    ],
    [
      "curly single quotes followed by a word with an apostrophe",
      "\u2018https://example.com\u2019\u2014don\u2019t miss it",
      "https://example.com",
    ],
    [
      "a quotation that continues past a path apostrophe",
      "He wrote 'https://example.com/it's a great read'.",
      "https://example.com/it's",
    ],
    [
      "straight single quotes followed by a word with an apostrophe",
      "See 'https://example.com'\u2014it's here",
      "https://example.com",
    ],
    [
      "curly double quotes followed by Japanese text",
      "See \u201chttps://example.com\u201d\u3092\u3054\u89a7\u304f\u3060\u3055\u3044",
      "https://example.com",
    ],
    [
      "straight single quotes around a path with an apostrophe before a slash",
      "See 'https://example.com/rockin'/live' now",
      "https://example.com/rockin'/live",
    ],
    [
      "straight single quotes around a path with an apostrophe before a letter",
      "See 'https://example.com/l'\u00e9t\u00e9' now",
      "https://example.com/l'\u00e9t\u00e9",
    ],
    [
      "quotes after a closing parenthesis",
      "(see \u201chttps://example.com/a_(b)\u201d)",
      "https://example.com/a_(b)",
    ],
  ] as const) {
    it(`trims ${label} that wrap a link facet`, async () => {
      let requestBody: JsonObject | undefined;

      const adapter = bluesky({
        backend: "direct",
        auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
        fetch: async (_input, init) => {
          const parsed: unknown = JSON.parse(String(init?.body));
          assert.ok(isJsonValue(parsed), "Request body must be JSON");
          requestBody = object(parsed);

          return response({ uri: "at://did:plc:test/app.bsky.feed.post/one", cid: "bafyreione" });
        },
      });

      const target: PreparedPublishTarget = {
        targetIndex: 0,
        targetKey: "direct:bluesky:did:plc:test",
        account: connectedAccountRef({
          backend: "direct",
          platform: "bluesky",
          accountId: "did:plc:test",
        }),
        content: { text },
      };

      const outcome = await adapter.posts?.publishTarget(target, context());
      assert.equal(outcome?.state, "published");

      const facet = object(array(object(requestBody?.["record"])["facets"])[0]);
      const index = object(facet["index"]);
      const bytes = new TextEncoder().encode(text);

      const covered = new TextDecoder().decode(
        bytes.slice(Number(index["byteStart"]), Number(index["byteEnd"])),
      );

      assert.equal(covered, uri);
      assert.equal(object(array(facet["features"])[0])["uri"], uri);
    });
  }

  it("uploads images and preserves native uri/cid for a strong reply reference", async () => {
    const requests: string[] = [];
    let createCount = 0;

    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
      fetch: async (input, _init) => {
        const url = String(input);
        requests.push(url);

        if (url.includes("uploadBlob"))
          return response({
            blob: { $type: "blob", ref: { $link: "blob" }, mimeType: "image/png", size: 2 },
          });

        if (url.includes("getPosts"))
          return response({
            posts: [
              {
                uri: decodeURIComponent(new URL(url).searchParams.get("uris") ?? ""),
                cid: "bafyroot",
                record: {},
              },
            ],
          });
        createCount++;

        return response({
          uri: `at://did:plc:test/app.bsky.feed.post/${createCount}`,
          cid: "bafychild",
        });
      },
    });

    const account = connectedAccountRef({
      backend: "direct",
      platform: "bluesky",
      accountId: "did:plc:test",
    });

    const first = await adapter.posts?.publishTarget(
      {
        targetIndex: 0,
        targetKey: "root",
        account,
        content: {
          media: [
            {
              kind: "image",
              source: {
                kind: "blob",
                blob: new Blob([new Uint8Array([1, 2])], { type: "image/png" }),
                fingerprint: "img",
              },
            },
          ],
        },
      },
      context(),
    );

    assert.equal(first?.state, "published");
    assert.ok(requests.some((url) => url.includes("uploadBlob")));

    const second = await adapter.posts?.publishTarget(
      {
        targetIndex: 0,
        targetKey: "reply",
        account,
        content: { text: "Reply" },
        ...definedFields({ replyTo: first?.state === "published" ? first.post : undefined }),
      },
      context(),
    );

    assert.equal(second?.state, "published");
  });

  it("rejects a credential whose authoritative session changed and enforces text bounds", async () => {
    const adapter = bluesky({
      backend: "direct",
      auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
      fetch: async () => response({ did: "did:plc:other", handle: "other.example" }),
    });

    await assert.rejects(async () =>
      adapter.accounts?.get(
        connectedAccountRef({ backend: "direct", platform: "bluesky", accountId: "did:plc:test" }),
        context(),
      ),
    );

    const issues = adapter.posts?.prepareTarget({
      targetIndex: 0,
      targetKey: "long",
      account: connectedAccountRef({
        backend: "direct",
        platform: "bluesky",
        accountId: "did:plc:test",
      }),
      content: { text: "🙂".repeat(301) },
    });

    assert.equal(
      issues?.some((issue) => issue.code === "text.too_long"),
      true,
    );
  });
});

it("OAuth account discovery checks authenticated account status through the session audience", async () => {
  const session = {
    did: "did:plc:oauth",
    async fetchHandler(pathname: string) {
      assert.equal(this.did, "did:plc:oauth");
      assert.equal(pathname, "/xrpc/com.atproto.server.checkAccountStatus");

      return Response.json({ activated: true, validDid: true });
    },
  };

  const adapter = bluesky({
    auth: { did: session.did, service: "https://untrusted-configured-service.example" },
    session,
  });

  const page = await adapter.accounts!.list(
    {},
    {
      backendInstance: "default",
      correlationId: "oauth",
      retryBudget: { maxAttempts: 1, maxElapsedMs: 1000 },
    },
  );

  assert.equal(page.items[0]?.ref.accountId, session.did);
  assert.equal(page.items[0]?.status, "connected");
});

it("Bluesky reactions validate owned like URIs and never replay ambiguous writes", async () => {
  const account = connectedAccountRef({
    backend: "direct",
    platform: "bluesky",
    accountId: "did:plc:test",
  });

  let calls = 0;

  const adapter = bluesky({
    backend: "direct",
    auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
    fetch: async () => {
      calls++;
      throw new TypeError("lost response");
    },
  });

  for (const likeUri of [
    "at://did:plc:other/app.bsky.feed.like/r1",
    "at://did:plc:test/app.bsky.feed.post/r1",
    "at://did:plc:test/app.bsky.feed.like/r1?token=bad",
    "at://did:plc:test/app.bsky.feed.like/..",
  ])
    await assert.rejects(adapter.native!.unlikePost({ account, likeUri, context: context() }));
  await assert.rejects(
    adapter.native!.likePost({
      account,
      post: { uri: "https://wrong.example", cid: "cid" },
      context: context(),
    }),
  );
  assert.equal(calls, 0);
  await assert.rejects(
    adapter.native!.likePost({
      account,
      post: { uri: "at://did:plc:someone/app.bsky.feed.post/r1", cid: "cid" },
      context: { ...context(), retryBudget: { maxAttempts: 5, maxElapsedMs: 1000 } },
    }),
    { code: "ambiguous_outcome" },
  );
  assert.equal(
    calls,
    1,
    "liking another author's post is allowed, but an uncertain write must not repeat",
  );
});

it("serializes language tags and explicit DID mentions at UTF-8 boundaries without lookups", async () => {
  const account = connectedAccountRef({
    backend: "direct",
    platform: "bluesky",
    accountId: "did:plc:test",
  });

  const requests: { url: string; body: JsonObject }[] = [];

  const adapter = bluesky({
    backend: "direct",
    auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
    fetch: async (url, init) => {
      requests.push({ url: String(url), body: object(parseJson(String(init?.body))) });

      return response({ uri: "at://did:plc:test/app.bsky.feed.post/result", cid: "cid" });
    },
  });

  const target: PreparedPublishTarget = {
    account,
    targetIndex: 0,
    targetKey: "mention",
    content: { text: "🙂 @alice.example https://example.com" },
    options: {
      languages: ["en-us"],
      mentions: [{ byteStart: 5, byteEnd: 19, did: "did:plc:alice" }],
    },
  };

  assert.deepEqual(adapter.posts!.prepareTarget(target), []);
  assert.equal(requests.length, 0);
  assert.equal((await adapter.posts!.publishTarget(target, context())).state, "published");
  assert.equal(requests.length, 1);
  assert.match(requests[0]!.url, /createRecord$/);
  const record = object(requests[0]?.body["record"]);
  const facets = array(record["facets"]);
  assert.deepEqual(record["langs"], ["en-US"]);
  assert.deepEqual(facets[0], {
    index: { byteStart: 5, byteEnd: 19 },
    features: [{ $type: "app.bsky.richtext.facet#mention", did: "did:plc:alice" }],
  });
  assert.equal(
    object(array(object(facets[1])["features"])[0])["$type"],
    "app.bsky.richtext.facet#link",
  );

  for (const options of [
    { languages: ["not a tag"] },
    { languages: ["en", "fr", "de", "es"] },
    { mentions: [{ byteStart: 1, byteEnd: 3, did: "did:plc:alice" }] },
    { mentions: [{ byteStart: 5, byteEnd: 19, did: "alice.example" }] },
    {
      mentions: [
        { byteStart: 5, byteEnd: 19, did: "did:plc:alice" },
        { byteStart: 5, byteEnd: 19, did: "did:plc:other" },
      ],
    },
  ]) {
    const invalid = { ...target, options };
    assert.ok(adapter.posts!.prepareTarget(invalid).length > 0);
    await assert.rejects(adapter.posts!.publishTarget(invalid, context()));
  }

  assert.equal(requests.length, 1);
});

it("exposes Bluesky notifications through the normalized paged adapter", async () => {
  const requests: Array<{ url: string; body?: string }> = [];

  const adapter = bluesky({
    backend: "direct",
    auth: { service: "https://bsky.example", did: "did:plc:test", accessJwt: "jwt" },
    fetch: async (input, init) => {
      requests.push({
        url: String(input),
        ...definedFields({ body: init?.body === undefined ? undefined : String(init.body) }),
      });

      return response({
        cursor: "next",
        notifications: [{ reason: "like", author: { did: "did:plc:author" } }],
      });
    },
  });

  const account = connectedAccountRef({
    backend: "direct",
    platform: "bluesky",
    accountId: "did:plc:test",
  });

  const page = await adapter.notifications!.list(account, { limit: 10 }, context());
  assert.equal(page.nextCursor, "next");
  assert.equal(page.items[0]?.["reason"], "like");
  assert.match(requests[0]!.url, /app\.bsky\.notification\.listNotifications/);

  await adapter.notifications!.markSeen(account, { seenAt: "2026-09-22T00:00:00.000Z" }, context());
  assert.match(requests[1]!.url, /app\.bsky\.notification\.updateSeen/);
  assert.match(requests[1]!.body ?? "", /2026-09-22T00:00:00.000Z/);
});
