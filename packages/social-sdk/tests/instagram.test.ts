import { strict as assert } from "node:assert";
import { it } from "node:test";
import { object, string } from "../src/transport/validation.js";
import {
  instagram,
  type InstagramWorkflow,
  type InstagramWorkflowStore,
} from "../src/platforms/instagram.js";
import {
  connectedAccountRef,
  createSocial,
  type AdapterOperationContext,
  type MediaAttachment,
} from "../src/core/index.js";

const context = (backend = "instagram"): AdapterOperationContext => ({
  backendInstance: backend,
  correlationId: "test",
  retryBudget: { maxAttempts: 1, maxElapsedMs: 10000 },
});

const target = (
  account: ReturnType<typeof connectedAccountRef>,
  media: readonly MediaAttachment[] = [
    {
      kind: "image",
      source: { kind: "https-url", url: "https://cdn.example/image.jpg" },
      mimeType: "image/jpeg",
      width: 1080,
      height: 1080,
    },
  ],
) => ({ targetIndex: 0, targetKey: "instagram", account, content: { text: "caption", media } });

class TestWorkflowStore implements InstagramWorkflowStore {
  readonly rows = new Map<string, InstagramWorkflow>();
  readonly claims = new Set<string>();
  private next = 1;
  async create(input: Omit<InstagramWorkflow, "id">) {
    const row = { ...input, id: `wf${this.next++}` };
    this.rows.set(row.id, row);

    return row;
  }
  async get(id: string) {
    return this.rows.get(id);
  }
  async update(id: string, update: Partial<InstagramWorkflow>) {
    const row = { ...this.rows.get(id)!, ...update, id };
    this.rows.set(id, row);

    return row;
  }
  async claim(id: string) {
    if (this.claims.has(id)) return false;
    this.claims.add(id);

    return true;
  }
  async release(id: string) {
    this.claims.delete(id);
  }
}

it("validates professional-account media and publishes an image container", async () => {
  const calls: string[] = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async (input) => {
      calls.push(String(input));

      if (String(input).endsWith("/media"))
        return new Response(JSON.stringify({ id: "container" }));

      if (String(input).includes("status_code"))
        return new Response(JSON.stringify({ status_code: "FINISHED" }));

      return new Response(JSON.stringify({ id: "post1" }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  assert.equal(adapter.posts?.prepareTarget(target(account)).length, 0);
  const result = await adapter.posts?.publishTarget(target(account), context());
  assert.equal(result?.state, "published");
  assert.ok(calls.some((call) => call.endsWith("/media")));
});

it("normalizes the authorized Instagram profile without a selector", async () => {
  const calls: string[] = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async (input) => {
      calls.push(String(input));

      return new Response(
        JSON.stringify({
          id: "ig1",
          username: "owner",
          name: "Owner",
          biography: "Bio",
          profile_picture_url: "https://cdn.example/avatar.jpg",
        }),
      );
    },
  });

  const account = connectedAccountRef({
    backend: "default",
    platform: "instagram",
    accountId: "ig1",
  });

  assert.ok(adapter.graph?.getProfile);
  const profile = await adapter.graph.getProfile(account, {}, context("default"));
  assert.equal(profile.ref.profileId, "ig1");
  assert.equal(profile.displayName, "Owner");
  assert.equal(profile.handle, "owner");
  assert.equal(calls.length, 1);
  assert.match(calls[0]!, /fields=.*username%2Cname/);
});

it("uses Facebook Login business discovery for handle profiles", async () => {
  const calls: string[] = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async (input) => {
      calls.push(String(input));

      return new Response(JSON.stringify({ business_discovery: { id: "ig2", username: "other" } }));
    },
  });

  const social = createSocial({ backend: adapter });

  const account = connectedAccountRef({
    backend: "default",
    platform: "instagram",
    accountId: "ig1",
  });

  const profile = await social.graph.getProfile(account, { handle: "other" });
  assert.equal(profile.ref.profileId, "ig2");
  assert.equal(profile.handle, "other");
  assert.match(calls[0]!, /business_discovery.username%28other%29/);
});

it("makes mentions an alias for the paginated tags reader", async () => {
  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async () =>
      new Response(
        JSON.stringify({
          data: [{ id: "media1" }],
          paging: { cursors: { after: "next" }, next: "https://graph.facebook.com/next" },
        }),
      ),
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const result = await adapter.native?.mentions({ account, context: context() });
  assert.deepEqual(result, { items: [{ id: "media1" }], nextCursor: "next" });
});

it("stops paginating ordinary replies when Graph omits paging.next", async () => {
  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async () =>
      new Response(
        JSON.stringify({ data: [{ id: "media1" }], paging: { cursors: { after: "last" } } }),
      ),
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const result = await adapter.native?.listCommentReplies({
    account,
    commentId: "comment",
    context: context(),
  });

  assert.deepEqual(result, { items: [{ id: "media1" }] });
});

it("returns processing for a continuation handle and rejects cross-account references", async () => {
  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async (input) =>
      String(input).includes("status_code")
        ? new Response(JSON.stringify({ status_code: "IN_PROGRESS" }))
        : new Response(JSON.stringify({ id: "x" })),
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const result = await adapter.native?.publishContainer(account, "container", context());
  assert.equal(result?.state, "processing");
  await assert.rejects(async () =>
    adapter.posts?.get?.(
      {
        kind: "platform-post",
        version: 1,
        backend: "instagram",
        platform: "instagram",
        accountId: "other",
        postId: "p",
      },
      context(),
    ),
  );
});

it("does not treat a PUBLISHED container ID as the native media ID", async () => {
  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async () => new Response(JSON.stringify({ status_code: "PUBLISHED" })),
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const result = await adapter.native?.publishContainer(account, "container", context());
  assert.equal(result?.state, "unknown");
});

it("treats ERROR and EXPIRED containers as terminal failures without publishing", async () => {
  for (const status of ["ERROR", "EXPIRED"] as const) {
    let publishCalls = 0;

    const adapter = instagram({
      auth: { accessToken: "token", accountId: "ig1" },
      fetch: async (_input, init) => {
        if (init?.method === "POST") publishCalls++;

        return new Response(JSON.stringify({ status_code: status }));
      },
    });

    const account = connectedAccountRef({
      backend: "instagram",
      platform: "instagram",
      accountId: "ig1",
    });

    const result = await adapter.native?.publishContainer(account, "container", context());
    assert.equal(result?.state, "failed");
    assert.equal(publishCalls, 0);
  }
});

it("reconstructs a carousel workflow and resumes without recreating children", async () => {
  const store = new TestWorkflowStore();
  let ready = false;
  const calls: string[] = [];

  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);

    if (init?.method === "POST" && url.endsWith("/media")) {
      const count = calls.filter((x) => x.includes("POST") && x.endsWith("/media")).length;

      return new Response(
        JSON.stringify({ id: count === 1 ? "c1" : count === 2 ? "c2" : "parent" }),
      );
    }

    if (init?.method !== "POST")
      return new Response(JSON.stringify({ status_code: ready ? "FINISHED" : "IN_PROGRESS" }));

    return new Response(JSON.stringify({ id: "post" }));
  };

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const media = [
    {
      kind: "image" as const,
      source: { kind: "https-url" as const, url: "https://cdn.example/1.jpg" },
      mimeType: "image/jpeg",
      width: 100,
      height: 100,
    },
    {
      kind: "image" as const,
      source: { kind: "https-url" as const, url: "https://cdn.example/2.jpg" },
      mimeType: "image/jpeg",
      width: 100,
      height: 100,
    },
  ];

  const first = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch,
    workflowStore: store,
  });

  const pending = await first.posts?.publishTarget(target(account, media), context());
  assert.equal(pending?.state, "processing");
  const workflowId = pending?.delivery?.deliveryId;
  assert.ok(workflowId);
  assert.deepEqual([...store.rows.keys()], [workflowId]);
  ready = true;

  const second = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch,
    workflowStore: store,
  });

  const resumed = await second.posts?.getDelivery?.(
    {
      kind: "delivery",
      version: 1,
      backend: "instagram",
      platform: "instagram",
      accountId: "ig1",
      deliveryId: workflowId,
    },
    context(),
  );

  assert.equal(resumed?.state, "published");
  assert.equal(calls.filter((x) => x.includes("POST") && x.endsWith("/media")).length, 3);
});

it("retains a pending video delivery after a lost release acknowledgement and publishes after FINISHED", async () => {
  const store = new TestWorkflowStore();
  let statusCode = "IN_PROGRESS";

  store.release = async (id) => {
    store.claims.delete(id);

    if (statusCode === "IN_PROGRESS") throw new Error("release acknowledgement lost");
  };

  const calls: Array<{ method: string; body: string }> = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    workflowStore: store,
    fetch: async (input, init) => {
      calls.push({ method: init?.method ?? "GET", body: String(init?.body ?? "") });

      if (init?.method === "POST" && String(input).endsWith("/media"))
        return new Response(JSON.stringify({ id: "video-container" }));

      if (init?.method === "POST") return new Response(JSON.stringify({ id: "published-media" }));

      return new Response(JSON.stringify({ status_code: statusCode }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const pending = await adapter.posts?.publishTarget(
    target(account, [
      {
        kind: "video",
        source: { kind: "https-url", url: "https://cdn.example/video.mp4" },
        mimeType: "video/mp4",
        width: 1080,
        height: 1920,
      },
    ]),
    context(),
  );

  const deliveryId = pending?.delivery?.deliveryId;
  assert.equal(pending?.state, "processing");
  assert.equal(pending.issues?.[0]?.code, "workflow.claim_release_failed");
  assert.ok(deliveryId);
  assert.equal(deliveryId, [...store.rows.keys()][0]);
  statusCode = "FINISHED";

  const result = await adapter.posts?.getDelivery?.(
    {
      kind: "delivery",
      version: 1,
      backend: "instagram",
      platform: "instagram",
      accountId: "ig1",
      deliveryId,
    },
    context(),
  );

  assert.equal(result?.state, "published");
  assert.equal(result?.post?.postId, "published-media");
  assert.ok(
    calls.some(({ method, body }) => method === "POST" && body.includes("video-container")),
  );
});

it("does not publish a legacy carousel until its requested size is verified", async () => {
  const store = new TestWorkflowStore();
  let requests = 0;

  const posts = publishingWorkflow(store, async () => {
    requests++;

    return Response.json({ status_code: "FINISHED" });
  });

  const row = await store.create({
    backend: workflowAccount.backend,
    accountId: workflowAccount.accountId,
    childIds: ["c1", "c2"],
    caption: "three photos",
    stage: "children",
  });

  const delivery = { ...workflowAccount, kind: "delivery" as const, deliveryId: row.id };
  const result = await posts.getDelivery?.(delivery, context());
  assert.equal(result?.state, "unknown");
  assert.equal(result?.delivery?.deliveryId, row.id);
  assert.equal(requests, 0);
});

it("serializes concurrent carousel resumes and rejects unauthorized handles", async () => {
  const store = new TestWorkflowStore();

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    workflowStore: store,
    fetch: async (_input, init) =>
      init?.method === "POST"
        ? new Response(JSON.stringify({ id: "parent" }))
        : new Response(JSON.stringify({ status_code: "FINISHED" })),
  });

  const workflow = await store.create({
    backend: "instagram",
    accountId: "ig1",
    childIds: ["c1", "c2"],
    expectedChildCount: 2,
    caption: "x",
    stage: "children",
  });

  const [a, b] = await Promise.all([
    adapter.native?.resumePublication(account, workflow.id, context()),
    adapter.native?.resumePublication(account, workflow.id, context()),
  ]);

  assert.equal([a?.state, b?.state].filter((state) => state === "published").length, 1);
  assert.equal([a?.state, b?.state].filter((state) => state === "processing").length, 1);
  await assert.rejects(async () =>
    adapter.native?.resumePublication(
      connectedAccountRef({ backend: "instagram", platform: "instagram", accountId: "other" }),
      workflow.id,
      context(),
    ),
  );
});

it("reconstructs a single media workflow and never replays an uncertain publish", async () => {
  const store = new TestWorkflowStore();

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  let publishes = 0;

  const fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      publishes++;

      if (publishes === 1) return new Response(JSON.stringify({ id: "container" }));

      if (publishes === 2) throw new Error("connection lost after publish");

      return new Response(JSON.stringify({ id: "should-not-replay" }));
    }

    return new Response(JSON.stringify({ status_code: "FINISHED" }));
  };

  const first = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch,
    workflowStore: store,
  });

  await assert.rejects(async () => first.posts?.publishTarget(target(account), context()));
  const workflowId = [...store.rows.keys()][0];
  assert.ok(workflowId);

  const second = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch,
    workflowStore: store,
  });

  const resumed = await second.native?.resumePublication(account, workflowId, context());
  assert.equal(resumed?.state, "unknown");
  assert.equal(publishes, 2);
});

it("keeps an ambiguous marker when persistence fails after accepted publish", async () => {
  const store = new TestWorkflowStore();
  let failNativePersist = true;
  const originalUpdate = store.update.bind(store);
  store.update = async (id, update) => {
    if (failNativePersist && update.nativeId) {
      failNativePersist = false;
      throw new Error("persistence unavailable");
    }

    return originalUpdate(id, update);
  };

  let postCalls = 0;

  const fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      postCalls++;

      return new Response(JSON.stringify({ id: postCalls === 1 ? "container" : "native" }));
    }

    return new Response(JSON.stringify({ status_code: "FINISHED" }));
  };

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch,
    workflowStore: store,
  });

  const outcome = await adapter.posts?.publishTarget(target(account), context());
  assert.ok(outcome?.state === "published");
  assert.equal(outcome.post.postId, "native");
  assert.equal(outcome.backendState, "PUBLISHED_WORKFLOW_SAVE_FAILED");
  const id = [...store.rows.keys()][0];
  assert.ok(id);
  const resumed = await adapter.native?.resumePublication(account, id, context());
  assert.equal(resumed?.state, "unknown");
  assert.equal(postCalls, 2);
});

it("moderates comments, toggles media comments, and deletes comments with Graph mutations", async () => {
  const calls: Array<{ method: string; url: URL }> = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async (input, init) => {
      calls.push({ method: init?.method ?? "GET", url: new URL(String(input)) });

      return new Response(JSON.stringify({ success: true }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  await adapter.native?.moderateComment({
    account,
    commentId: "comment-1",
    hidden: true,
    context: context(),
  });
  await adapter.native?.moderateComment({
    account,
    commentId: "comment-1",
    hidden: false,
    context: context(),
  });
  await adapter.native?.setCommentsEnabled({
    account,
    mediaId: "media-1",
    enabled: false,
    context: context(),
  });
  await adapter.native?.deleteComment({ account, commentId: "comment-1", context: context() });

  assert.deepEqual(
    calls.map(({ method, url }) => [method, url.pathname, Object.fromEntries(url.searchParams)]),
    [
      ["POST", "/v27.0/comment-1", { hide: "true" }],
      ["POST", "/v27.0/comment-1", { hide: "false" }],
      ["POST", "/v27.0/media-1", { comment_enabled: "false" }],
      ["DELETE", "/v27.0/comment-1", {}],
    ],
  );
});

it("lists comment replies across cursors and keeps an empty page empty", async () => {
  const urls: URL[] = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async (input) => {
      const url = new URL(String(input));
      urls.push(url);

      return urls.length === 1
        ? new Response(
            JSON.stringify({
              data: [{ id: "reply-1", text: "first" }],
              paging: {
                cursors: { after: "reply-cursor" },
                next: "https://graph.instagram.com/next",
              },
            }),
          )
        : new Response(JSON.stringify({ data: [] }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const first = await adapter.native?.listCommentReplies({
    account,
    commentId: "comment-1",
    limit: 10,
    context: context(),
  });

  assert.ok(first?.nextCursor);

  const second = await adapter.native?.listCommentReplies({
    account,
    commentId: "comment-1",
    cursor: first?.nextCursor,
    limit: 10,
    context: context(),
  });

  assert.deepEqual(first?.items, [{ id: "reply-1", text: "first" }]);
  assert.equal(first?.nextCursor, "reply-cursor");
  assert.deepEqual(second, { items: [] });
  assert.equal(urls[1]?.searchParams.get("after"), "reply-cursor");
});

it("lists tagged media mentions with cursor pagination and handles an empty data array", async () => {
  const urls: URL[] = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async (input) => {
      const url = new URL(String(input));
      urls.push(url);

      return urls.length === 1
        ? new Response(
            JSON.stringify({
              data: [{ id: "media-1", caption: "hello" }],
              paging: {
                cursors: { after: "mention-cursor" },
                next: "https://graph.instagram.com/next",
              },
            }),
          )
        : new Response(JSON.stringify({ data: [] }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const first = await adapter.native?.listTaggedMedia({
    account,
    limit: 5,
    context: context(),
  });

  assert.ok(first?.nextCursor);

  const second = await adapter.native?.listTaggedMedia({
    account,
    cursor: first?.nextCursor,
    limit: 5,
    context: context(),
  });

  assert.deepEqual(first?.items, [{ id: "media-1", caption: "hello" }]);
  assert.equal(first?.nextCursor, "mention-cursor");
  assert.deepEqual(second, { items: [] });
  assert.equal(urls[0]?.host, "graph.facebook.com");
  assert.equal(urls[0]?.pathname, "/v27.0/ig1/tags");
  assert.equal(urls[1]?.searchParams.get("after"), "mention-cursor");
});

it("requires Facebook Login for business discovery and specific mention lookups", async () => {
  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async () => new Response(JSON.stringify({ data: [] })),
  });

  await assert.rejects(
    async () =>
      adapter.native?.businessDiscovery({
        account,
        username: "other",
        context: context(),
      }),
    /Facebook Login/,
  );
  await assert.rejects(
    async () => adapter.native?.mentionedMedia({ account, mediaId: "media-1", context: context() }),
    /Facebook Login/,
  );
});

it("uses ID-scoped field expansions for Facebook mention lookups", async () => {
  const urls: URL[] = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async (input) => {
      urls.push(new URL(String(input)));

      return new Response(JSON.stringify({ mentioned_media: { id: "media-1" }, id: "ig1" }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  await adapter.native?.mentionedMedia({ account, mediaId: "media-1", context: context() });
  await adapter.native?.mentionedComment({ account, commentId: "comment-1", context: context() });

  assert.match(urls[0]?.searchParams.get("fields") ?? "", /mentioned_media\.media_id\(media-1\)/);
  assert.match(
    urls[1]?.searchParams.get("fields") ?? "",
    /mentioned_comment\.comment_id\(comment-1\)/,
  );
});

it("reads tags mentions with Instagram Login on graph.instagram.com", async () => {
  const urls: URL[] = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async (input) => {
      const url = new URL(String(input));
      urls.push(url);

      return urls.length === 1
        ? new Response(
            JSON.stringify({
              data: [{ id: "mention-1", username: "fan", access_token: "leak" }],
              paging: {
                cursors: { before: "b1", after: "a1" },
                next: "https://graph.instagram.com/v27.0/ig1/tags?after=a1",
              },
            }),
          )
        : new Response(JSON.stringify({ data: [], paging: { cursors: { before: "b2" } } }));
    },
  });

  const social = createSocial({ backend: adapter });

  const account = connectedAccountRef({
    backend: "default",
    platform: "instagram",
    accountId: "ig1",
  });

  const native = social.native("default", { acknowledgeUnsafe: true });
  const first = await native?.listMentions({ account, limit: 10, context: context("default") });
  const cursor = first?.nextCursor;

  if (cursor === undefined) throw new Error("Expected a next cursor from the first mentions page.");

  const second = await native?.mentions({ account, cursor, context: context("default") });

  assert.deepEqual(first, { items: [{ id: "mention-1", username: "fan" }], nextCursor: "a1" });
  assert.deepEqual(second, { items: [] });
  assert.equal(urls[0]?.host, "graph.instagram.com");
  assert.equal(urls[0]?.pathname, "/v27.0/ig1/tags");
  assert.equal(urls[0]?.searchParams.get("limit"), "10");
  assert.match(urls[0]?.searchParams.get("fields") ?? "", /^id,caption,media_type/);
  assert.equal(urls[0]?.searchParams.get("after"), null);
  assert.equal(urls[1]?.searchParams.get("after"), "a1");
});

it("declares mentions.read for both login flavors with flavor-specific scopes", () => {
  const read = (flavor: "instagram-login" | "facebook-login") =>
    instagram({
      auth: { accessToken: "token", accountId: "ig1", flavor },
    }).capabilities.capabilities.find((entry) => entry.operation === "mentions.read");

  const igLogin = read("instagram-login");
  const fbLogin = read("facebook-login");
  assert.equal(igLogin?.availability, "available");
  assert.deepEqual(igLogin?.requiredScopes, [
    "instagram_business_basic",
    "instagram_business_manage_comments",
  ]);
  assert.match(igLogin?.notes ?? "", /require Facebook Login/);
  assert.equal(fbLogin?.availability, "available");
  assert.deepEqual(fbLogin?.requiredScopes, [
    "instagram_basic",
    "instagram_manage_comments",
    "pages_read_engagement",
  ]);
});

it("rejects mentioned_media and mentioned_comment lookups with Instagram Login before any request", async () => {
  let requests = 0;

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async () => {
      requests++;

      return new Response(JSON.stringify({ id: "ig1" }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  await assert.rejects(
    async () => adapter.native?.mentionedMedia({ account, mediaId: "media-1", context: context() }),
    {
      code: "unsupported_capability",
      operation: "instagram.mentions.read",
      message: /mentioned_media lookups require a Facebook Login/,
    },
  );
  await assert.rejects(
    async () =>
      adapter.native?.mentionedComment({ account, commentId: "comment-1", context: context() }),
    {
      code: "unsupported_capability",
      operation: "instagram.mentions.read",
      message: /mentioned_comment lookups require a Facebook Login/,
    },
  );
  assert.equal(requests, 0);
});

it("rejects Instagram Login tags mentions for a foreign account reference", async () => {
  let requests = 0;

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async () => {
      requests++;

      return new Response(JSON.stringify({ data: [] }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig2",
  });

  await assert.rejects(async () => adapter.native?.listMentions({ account, context: context() }), {
    code: "unauthorized",
  });
  assert.equal(requests, 0);
});

it("uses user_id for an Instagram Login own-profile response", async () => {
  let url: URL | undefined;

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "user-1" },
    fetch: async (input) => {
      url = new URL(String(input));

      return new Response(
        JSON.stringify({ user_id: "user-1", id: "app-scoped", username: "owner", name: "Owner" }),
      );
    },
  });

  const social = createSocial({ backend: adapter });

  const account = connectedAccountRef({
    backend: "default",
    platform: "instagram",
    accountId: "user-1",
  });

  const profile = await social.graph.getProfile(account, {});
  assert.equal(profile.ref.profileId, "user-1");
  assert.match(url?.searchParams.get("fields") ?? "", /user_id/);
});

it("searches hashtags, validates identifiers, and rejects empty names", async () => {
  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async () => new Response(JSON.stringify({ data: [{ id: "tag-1" }] })),
  });

  const social = createSocial({ backend: adapter });

  const account = connectedAccountRef({
    backend: "default",
    platform: "instagram",
    accountId: "ig1",
  });

  const native = social.native("default", { acknowledgeUnsafe: true });
  assert.deepEqual(
    await native?.hashtagSearch({ account, hashtag: "#coffee", context: context("default") }),
    { data: [{ id: "tag-1" }] },
  );
  await assert.rejects(
    async () => native?.hashtagSearch({ account, hashtag: "#", context: context("default") }),
    /non-empty hashtag/,
  );
});

it("maps malformed Instagram responses to an upstream SocialError", async () => {
  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async () => new Response(JSON.stringify(null)),
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  await assert.rejects(
    async () => adapter.native?.listMentions({ account, context: context("instagram") }),
    { code: "upstream_failure" },
  );
});

it("deletes media with Facebook Login and confirms Meta's success response", async () => {
  const calls: Array<{ method: string; url: URL }> = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async (input, init) => {
      calls.push({ method: init?.method ?? "GET", url: new URL(String(input)) });

      return new Response(JSON.stringify({ success: true, deleted_id: "media/1" }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  await adapter.posts!.removeFromPlatform!(
    { ...account, kind: "platform-post", postId: "media/1" },
    context(),
  );
  await adapter.native?.deletePost({ account, postId: "media-2", context: context() });

  assert.deepEqual(
    calls.map(({ method, url }) => [method, url.origin, url.pathname]),
    [
      ["DELETE", "https://graph.facebook.com", "/v27.0/media%2F1"],
      ["DELETE", "https://graph.facebook.com", "/v27.0/media-2"],
    ],
  );

  for (const operation of ["posts.delete", "posts.removeFromPlatform"])
    assert.deepEqual(
      adapter.capabilities.capabilities.find((entry) => entry.operation === operation)
        ?.requiredScopes,
      ["instagram_basic", "instagram_manage_contents"],
    );
});

it("treats an unconfirmed Instagram media deletion as ambiguous", async () => {
  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async () => new Response(JSON.stringify({ success: false })),
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  await assert.rejects(
    () => adapter.native!.deletePost({ account, postId: "media-1", context: context() }),
    {
      code: "ambiguous_outcome",
      operation: "instagram.posts.delete",
      retryDisposition: { kind: "reconcile-first" },
    },
  );
});

it("rejects media deletion on Instagram Login without a network request", async () => {
  let fetches = 0;

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async () => {
      fetches++;

      return new Response(JSON.stringify({ success: true }));
    },
  });

  const account = connectedAccountRef({
    backend: "instagram",
    platform: "instagram",
    accountId: "ig1",
  });

  await assert.rejects(
    () =>
      adapter.posts!.removeFromPlatform!(
        { ...account, kind: "platform-post", postId: "media-1" },
        context(),
      ),
    { code: "unsupported_capability", operation: "instagram.posts.removeFromPlatform" },
  );
  await assert.rejects(
    () => adapter.native!.deletePost({ account, postId: "media-1", context: context() }),
    { code: "unsupported_capability", operation: "instagram.posts.delete" },
  );
  assert.equal(fetches, 0);

  for (const operation of ["posts.delete", "posts.removeFromPlatform"])
    assert.equal(
      adapter.capabilities.capabilities.find((entry) => entry.operation === operation)
        ?.availability,
      "unsupported-by-platform",
    );
});

it("supports Instagram Login conversation reads and native text replies", async () => {
  const requests: { url: URL; method: string; body: string | undefined }[] = [];

  const adapter = instagram({
    auth: { accessToken: "token", accountId: "ig1" },
    fetch: async (input, init) => {
      const url = new URL(String(input));
      requests.push({ url, method: init?.method ?? "GET", body: init?.body?.toString() });

      if (url.pathname.endsWith("/conversations"))
        return Response.json({
          data: [{ id: "conversation-1", updated_time: "2026-10-11T12:00:00Z" }],
          paging: { cursors: { after: "next" } },
        });

      if (url.pathname.endsWith("/conversation-1"))
        return Response.json({
          id: "conversation-1",
          messages: {
            data: url.searchParams.get("fields")?.includes("after(messages-next)")
              ? [{ id: "message-2", created_time: "2026-10-11T12:02:00Z" }]
              : [{ id: "message-1", created_time: "2026-10-11T12:01:00Z" }],
            paging: url.searchParams.get("fields")?.includes("after(messages-next)")
              ? {}
              : { cursors: { after: "messages-next" } },
          },
        });

      return Response.json({ recipient_id: "customer-1", message_id: "message-2" });
    },
  });

  const social = createSocial({ backend: adapter });

  const account = connectedAccountRef({
    backend: "default",
    platform: "instagram",
    accountId: "ig1",
  });

  const conversation = {
    kind: "conversation" as const,
    version: 1 as const,
    backend: "default",
    platform: "instagram" as const,
    accountId: "ig1",
    conversationId: "conversation-1",
  };

  const conversations = await social.messages.listConversations(account, { limit: 10 });
  assert.deepEqual(
    conversations.items.map(({ id, updated_time }) => ({ id, updated_time })),
    [{ id: "conversation-1", updated_time: "2026-10-11T12:00:00Z" }],
  );
  assert.match(conversations.nextCursor ?? "", /next/);
  const messages = await social.messages.listMessages(conversation, { limit: 10 });
  assert.deepEqual(
    messages.items.map(({ id, created_time }) => ({ id, created_time })),
    [{ id: "message-1", created_time: "2026-10-11T12:01:00Z" }],
  );
  assert.match(messages.nextCursor ?? "", /messages-next/);
  assert.ok(messages.nextCursor);

  const nextMessages = await social.messages.listMessages(conversation, {
    limit: 10,
    cursor: messages.nextCursor,
  });

  assert.deepEqual(
    nextMessages.items.map(({ id, created_time }) => ({ id, created_time })),
    [{ id: "message-2", created_time: "2026-10-11T12:02:00Z" }],
  );
  assert.deepEqual(
    await adapter.native!.sendMessage({
      account,
      recipientId: "customer-1",
      text: "Thanks!",
      context: context("default"),
    }),
    {
      recipient_id: "customer-1",
      message_id: "message-2",
    },
  );

  assert.equal(requests[0]?.url.origin, "https://graph.instagram.com");
  assert.equal(requests[0]?.url.searchParams.get("platform"), "instagram");
  assert.equal(
    requests[1]?.url.searchParams.get("fields"),
    "messages.limit(10){id,message,from,to,created_time,attachments}",
  );
  assert.equal(
    requests[2]?.url.searchParams.get("fields"),
    "messages.limit(10).after(messages-next){id,message,from,to,created_time,attachments}",
  );
  assert.equal(requests[3]?.method, "POST");
  assert.deepEqual(JSON.parse(requests[3]?.body ?? "{}"), {
    recipient: { id: "customer-1" },
    message: { text: "Thanks!" },
  });
});

it("sends Unified Login messaging to graph.facebook.com/{ig-user-id} [feature:instagram.messaging.facebook_hosted_tokens]", async () => {
  const requests: { url: URL; method: string; body: string | undefined }[] = [];

  const adapter = instagram({
    auth: { accessToken: "system-user-token", accountId: "ig1", flavor: "facebook-login" },
    fetch: async (input, init) => {
      const url = new URL(String(input));

      requests.push({
        url,
        method: init?.method ?? "GET",
        body:
          init?.body === undefined || init.body === null
            ? undefined
            : await new Response(init.body).text(),
      });

      if (url.pathname.endsWith("/messages"))
        return Response.json({ recipient_id: "customer-1", message_id: "mid-1" });

      if (url.pathname.endsWith("/messenger_profile")) return Response.json({ success: true });

      return Response.json({
        data: [{ id: "conversation-1", updated_time: "2026-11-04T10:00:00+0000" }],
      });
    },
  });

  const social = createSocial({ backend: adapter });

  const account = connectedAccountRef({
    backend: "default",
    platform: "instagram",
    accountId: "ig1",
  });

  const conversations = await social.messages.listConversations(account);

  assert.equal(conversations.items.length, 1);

  const instagramNative = adapter.native;

  assert.ok(instagramNative);

  await instagramNative.sendMessage({
    account,
    recipientId: "customer-1",
    text: "Thanks!",
    context: {
      backendInstance: "default",
      correlationId: "test",
      retryBudget: { maxAttempts: 1, maxElapsedMs: 10_000 },
    },
  });

  await instagramNative.deleteIceBreakers({
    account,
    context: {
      backendInstance: "default",
      correlationId: "test",
      retryBudget: { maxAttempts: 1, maxElapsedMs: 10_000 },
    },
  });

  assert.deepEqual(
    requests.map((request) => `${request.method} ${request.url.origin}${request.url.pathname}`),
    [
      "GET https://graph.facebook.com/v27.0/ig1/conversations",
      "POST https://graph.facebook.com/v27.0/ig1/messages",
      "DELETE https://graph.facebook.com/v27.0/ig1/messenger_profile",
    ],
  );
  assert.deepEqual(JSON.parse(requests[1]?.body ?? "null"), {
    recipient: { id: "customer-1" },
    message: { text: "Thanks!" },
  });
  assert.equal(
    adapter.capabilities.capabilities.find((entry) => entry.operation === "messages.write")
      ?.availability,
    "available",
  );
});

const workflowAccount = connectedAccountRef({
  backend: "instagram",
  platform: "instagram",
  accountId: "ig1",
});

function publishingWorkflow(store: TestWorkflowStore, fetch: typeof globalThis.fetch) {
  const adapter = instagram({
    auth: { accessToken: "fixture", accountId: workflowAccount.accountId },
    workflowStore: store,
    fetch,
  });

  const posts = adapter.posts;
  assert.ok(posts);

  return posts;
}

function workflowTarget(count: number) {
  return target(
    workflowAccount,
    Array.from({ length: count }, (_, i) => ({
      kind: "image",
      source: { kind: "https-url", url: `https://cdn.example/${i}.jpg` },
      mimeType: "image/jpeg",
      width: 1080,
      height: 1080,
    })),
  );
}

it("waits for all requested Instagram carousel children before a worker creates the parent", async () => {
  const store = new TestWorkflowStore();
  const parents: string[] = [];
  let children = 0;
  let publishes = 0;

  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/media")) {
      const body = object(await new Response(init?.body).json());

      if (body["media_type"] === "CAROUSEL") {
        parents.push(string(body["children"]));

        return Response.json({ id: "parent" });
      }

      return Response.json({ id: `c${++children}` });
    }

    if (String(input).endsWith("/media_publish")) {
      publishes++;

      return Response.json({ id: "confirmed" });
    }

    return Response.json({ status_code: "FINISHED" });
  };

  const worker = publishingWorkflow(store, fetcher);
  const update = store.update.bind(store);
  let resumed: string | undefined;

  store.update = async (id, patch) => {
    const row = await update(id, patch);

    if (patch.childIds?.length === 2) {
      const outcome = await worker.getDelivery?.(
        { ...workflowAccount, kind: "delivery", deliveryId: id },
        context(),
      );

      resumed = outcome?.state;
    }

    return row;
  };

  const creator = publishingWorkflow(store, fetcher);
  const result = await creator.publishTarget(workflowTarget(3), context());
  assert.deepEqual(parents, ["c1,c2,c3"]);
  assert.equal(resumed, "processing");
  assert.equal(result.state, "published");
  assert.equal(publishes, 1);
});

it("serializes the first Instagram single-image publish with delivery recovery", async () => {
  const store = new TestWorkflowStore();
  let reads = 0;
  let publishes = 0;
  let resumed: string | undefined;

  const fetcher: typeof fetch = async (input) => {
    if (String(input).endsWith("/media")) return Response.json({ id: "container" });

    if (String(input).endsWith("/media_publish")) {
      publishes++;

      return Response.json({ id: "confirmed" });
    }

    if (++reads === 1) {
      const [deliveryId] = store.rows.keys();
      assert.ok(deliveryId);

      const outcome = await worker.getDelivery?.(
        { ...workflowAccount, kind: "delivery", deliveryId },
        context(),
      );

      resumed = outcome?.backendState;
    }

    return Response.json({ status_code: "FINISHED" });
  };

  const worker = publishingWorkflow(store, fetcher);
  const creator = publishingWorkflow(store, fetcher);
  const result = await creator.publishTarget(workflowTarget(1), context());
  assert.equal(publishes, 1);
  assert.equal(resumed, "CLAIMED");
  assert.equal(result.state, "published");
  assert.equal(store.claims.size, 0);
});

for (const status of ["ERROR", "EXPIRED"]) {
  it(`fails an Instagram carousel when a child reports ${status}`, async () => {
    let writes = 0;

    const posts = publishingWorkflow(new TestWorkflowStore(), async (input, init) => {
      if (init?.method === "POST") return Response.json({ id: `c${++writes}` });

      const isSecondChild = new URL(String(input)).pathname.endsWith("/c2");

      return Response.json({ status_code: isSecondChild ? status : "FINISHED" });
    });

    const result = await posts.publishTarget(workflowTarget(2), context());
    assert.ok(result.state === "failed");
    assert.equal(result.code, "media_error");
    assert.equal(result.backendState, status);
    assert.equal(result.retryDisposition.kind, "never");
    assert.ok(result.delivery);
    assert.equal(writes, 2);
  });
}

it("keeps the confirmed Instagram post and provider warnings when claim release fails", async () => {
  const store = new TestWorkflowStore();

  store.release = async (id) => {
    store.claims.delete(id);
    throw new Error("release acknowledgement lost");
  };

  const posts = publishingWorkflow(store, async (input, init) => {
    if (String(input).endsWith("/media_publish"))
      return Response.json({ id: "confirmed", config_issue: "CAPTION_NOT_ATTACHED" });

    if (init?.method === "POST") return Response.json({ id: "container" });

    return Response.json({ status_code: "FINISHED" });
  });

  const result = await posts.publishTarget(workflowTarget(2), context());
  assert.ok(result.state === "published");
  assert.equal(result.post.postId, "confirmed");
  assert.ok(result.delivery);
  assert.deepEqual(
    result.issues?.map((issue) => issue.code),
    ["CAPTION_NOT_ATTACHED", "workflow.claim_release_failed"],
  );
  assert.equal((await posts.getDelivery?.(result.delivery, context()))?.state, "published");
});
