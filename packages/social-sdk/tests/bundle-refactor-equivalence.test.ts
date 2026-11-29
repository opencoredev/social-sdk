import { test } from "node:test";
import assert from "node:assert/strict";
import {
  connectedAccountRef,
  createSocial,
  profileRef,
  type BackendPostRef,
  type CapabilityManifest,
  type ConversationRef,
  type PlatformPostRef,
  type RetryBudget,
  type ScheduledJobRef,
  type SocialAdapter,
} from "../src/index.js";
import { postForMe } from "../src/cloud/post-for-me.js";
import { zernio } from "../src/cloud/zernio.js";

// Behavior the bundle-size refactor must keep exactly as it was: when call context is built,
// when work enters the backend limiter, when cursor scopes are read, and the declared types.

const account = connectedAccountRef({ backend: "default", platform: "x", accountId: "me" });

const target = profileRef({ ...account, profileId: "someone" });

const job: ScheduledJobRef = { ...account, kind: "scheduled-job", version: 1, jobId: "job" };

const record: BackendPostRef = { ...account, kind: "backend-post", version: 1, recordId: "record" };

const post: PlatformPostRef = { ...account, kind: "platform-post", version: 1, postId: "post" };

const conversation: ConversationRef = {
  ...account,
  kind: "conversation",
  version: 1,
  conversationId: "conversation",
};

const budgetA: RetryBudget = { maxAttempts: 2, maxElapsedMs: 1000 };

const budgetB: RetryBudget = { maxAttempts: 3, maxElapsedMs: 2000 };

const operations = [
  "graph.read",
  "graph.follow",
  "posts.list",
  "posts.get",
  "posts.cancelScheduled",
  "posts.deleteBackendRecord",
  "posts.removeFromPlatform",
  "comments.read",
  "messages.read",
  "notifications.read",
];

interface Recorder {
  readonly calls: string[];
  readonly budgets: RetryBudget[];
  /** Holds the first graph.follow open until it is released. */
  gate?: Promise<void> | undefined;
}

function recordingAdapter(recorder: Recorder): SocialAdapter {
  const capabilities: CapabilityManifest = {
    schemaVersion: 1,
    backend: "equivalence",
    apiRevision: "test",
    runtime: ["node"],
    capabilities: operations.map((operation) => ({
      operation,
      platform: "x",
      availability: "available",
    })),
  };

  const page = async (name: string) => {
    recorder.calls.push(name);

    return { items: [], nextCursor: "next" };
  };

  return {
    id: "equivalence",
    capabilities,
    graph: {
      listRelationships: () => page("graph.read"),
      async follow(profile, context) {
        recorder.calls.push("graph.follow");
        recorder.budgets.push(context.retryBudget);
        const gate = recorder.gate;
        recorder.gate = undefined;
        await gate;

        return { profile, relationship: "following" };
      },
    },
    posts: {
      prepareTarget: () => [],
      publishTarget: async () => {
        throw new Error("not used");
      },
      list: () => page("posts.list"),
      async cancelScheduled() {
        recorder.calls.push("posts.cancelScheduled");

        return { state: "cancelled", backendRecord: "deleted" };
      },
      async deleteBackendRecord() {
        recorder.calls.push("posts.deleteBackendRecord");
      },
      async removeFromPlatform() {
        recorder.calls.push("posts.removeFromPlatform");
      },
    },
    comments: {
      list: () => page("comments.read"),
      reply: async () => {
        throw new Error("not used");
      },
    },
    messages: {
      listConversations: () => page("messages.listConversations"),
      listMessages: () => page("messages.listMessages"),
      send: async () => {
        throw new Error("not used");
      },
    },
    notifications: {
      list: () => page("notifications.read"),
      markSeen: async () => undefined,
    },
  };
}

const recorder = (): Recorder => ({ calls: [], budgets: [] });

const throwingBudget = {
  get retryBudget(): RetryBudget {
    throw new RangeError("retry budget unavailable");
  },
};

test("graph mutations and lifecycle operations build their context before entering the limiter", async () => {
  const social = createSocial({ backend: recordingAdapter(recorder()) });

  for (const call of [
    () => social.graph.follow(target, throwingBudget),
    () => social.posts.cancelScheduled(job, throwingBudget),
    () => social.posts.deleteBackendRecord(record, throwingBudget),
    () => social.posts.removeFromPlatform(post, throwingBudget),
  ])
    await assert.rejects(call(), RangeError);
});

test("a queued graph mutation keeps the retry budget it was called with", async () => {
  const calls = recorder();
  let release = () => {};

  calls.gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const social = createSocial({ backend: recordingAdapter(calls), concurrency: 1 });
  const options = { retryBudget: budgetA };
  const blocker = social.graph.follow(target);
  const queued = social.graph.follow(target, options);

  await new Promise((resolve) => setTimeout(resolve, 0));
  options.retryBudget = budgetB;
  release();
  await Promise.all([blocker, queued]);

  assert.deepEqual(calls.budgets[1], budgetA);
});

test("lifecycle writes reach the limiter one turn after an equally authorized graph mutation", async () => {
  for (const lifecycle of [
    (social: ReturnType<typeof createSocial>) => social.posts.cancelScheduled(job),
    (social: ReturnType<typeof createSocial>) => social.posts.deleteBackendRecord(record),
    (social: ReturnType<typeof createSocial>) => social.posts.removeFromPlatform(post),
  ]) {
    const calls = recorder();
    const social = createSocial({ backend: recordingAdapter(calls), concurrency: 1 });

    await Promise.all([lifecycle(social), social.graph.follow(target)]);

    assert.equal(calls.calls[0], "graph.follow");
  }
});

interface ListOptions {
  readonly kind: "following";
  limit: number;
  readonly cursor?: string;
}

type ListCall = (
  social: ReturnType<typeof createSocial>,
  options: ListOptions,
) => Promise<{ readonly nextCursor?: string }>;

test("list cursor scopes read the call options after authorization", async () => {
  const lists = {
    "posts.list": (social, options) => social.posts.list(account, options),
    "graph.listRelationships": (social, options) =>
      social.graph.listRelationships(account, options),
    "comments.list": (social, options) => social.comments.list(post, options),
    "messages.listConversations": (social, options) =>
      social.messages.listConversations(account, options),
    "messages.listMessages": (social, options) =>
      social.messages.listMessages(conversation, options),
    "notifications.list": (social, options) => social.notifications.list(account, options),
  } satisfies Record<string, ListCall>;

  for (const [name, list] of Object.entries(lists)) {
    const options: ListOptions = { kind: "following", limit: 5 };

    const social = createSocial({
      backend: recordingAdapter(recorder()),
      authorization: {
        async authorizeTargets({ accounts }) {
          await Promise.resolve();
          options.limit = 7;

          return accounts.map((candidate) => ({ account: candidate, allowed: true }));
        },
      },
    });

    const first = await list(social, options);
    assert.ok(first.nextCursor, name);
    await list(social, { ...options, cursor: first.nextCursor });
  }
});

const scheduledAt = "2027-01-01T00:00:00Z";

function abortingClock(controller: AbortController, armed: () => boolean) {
  return () => {
    if (armed()) queueMicrotask(() => controller.abort());

    return new Date("2026-01-01T00:00:00Z");
  };
}

const neverSettles = () => new Promise<Response>(() => {});

test("Zernio sends the schedule DELETE in the same turn as its schedule check", async () => {
  const controller = new AbortController();
  const methods: string[] = [];
  let armed = false;

  const social = createSocial({
    backend: zernio({
      apiKey: "fixture",
      clock: abortingClock(controller, () => armed),
      fetch: async (_url, init) => {
        const method = init?.method ?? "GET";
        methods.push(method);

        if (method !== "GET") return neverSettles();
        armed = true;

        return Response.json({
          post: {
            _id: "job",
            status: "scheduled",
            scheduledFor: scheduledAt,
            platforms: [{ platform: "x", accountId: "me", status: "pending" }],
          },
        });
      },
    }),
  });

  await assert.rejects(social.posts.cancelScheduled(job, { signal: controller.signal }), {
    code: "ambiguous_outcome",
  });
  assert.deepEqual(methods, ["GET", "DELETE"]);
});

test("Post for Me sends the draft PUT in the same turn as its schedule check", async () => {
  const controller = new AbortController();
  const methods: string[] = [];
  let armed = false;

  const social = createSocial({
    backend: postForMe({
      apiKey: "fixture",
      clock: abortingClock(controller, () => armed),
      fetch: async (_url, init) => {
        const method = init?.method ?? "GET";
        methods.push(method);

        if (method !== "GET") return neverSettles();
        armed = true;

        return Response.json({
          id: "job",
          status: "scheduled",
          scheduled_at: scheduledAt,
          caption: "caption",
          social_accounts: [{ id: "me", platform: "x" }],
        });
      },
    }),
  });

  await assert.rejects(social.posts.cancelScheduled(job, { signal: controller.signal }), {
    code: "ambiguous_outcome",
  });
  assert.deepEqual(methods, ["GET", "PUT"]);
});

type ZernioPosts = ReturnType<typeof zernio>["posts"];

type PostForMePosts = ReturnType<typeof postForMe>["posts"];

test("managed adapters declare posts.removeFromPlatform as optional", () => {
  const zernioRemoval: ZernioPosts["removeFromPlatform"] = undefined;
  const postForMeRemoval: PostForMePosts["removeFromPlatform"] = undefined;

  assert.equal(zernioRemoval, postForMeRemoval);
  assert.notEqual(zernio({ apiKey: "fixture" }).posts.removeFromPlatform, undefined);
  assert.equal(postForMe({ apiKey: "fixture" }).posts.removeFromPlatform, undefined);
});

test("createSocial rejects an empty registry before reading concurrency", () => {
  assert.throws(
    () =>
      createSocial({
        backends: {},
        get concurrency(): number {
          throw new RangeError("concurrency read");
        },
      }),
    { name: "SocialError", code: "invalid_config", message: "Configure at least one backend" },
  );
});
