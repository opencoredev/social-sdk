import assert from "node:assert/strict";
import { test } from "node:test";
import {
  connectedAccountRef,
  createSocial,
  defineAdapter,
  fingerprint,
  platformPostRef,
  stableSerialize,
} from "../src/index.js";
import { MemoryIdempotencyStore } from "../src/testing/index.js";
import { outcomeRecovery } from "../src/server/index.js";

test("distinct Unicode keys that collate equally have a stable order", async () => {
  const composed = "é";
  const decomposed = "e\u0301";
  const first = { labels: { [composed]: 0, [decomposed]: 1 } };
  const reversed = { labels: { [decomposed]: 1, [composed]: 0 } };

  assert.equal(stableSerialize(first), stableSerialize(reversed));
  assert.equal(await fingerprint(first), await fingerprint(reversed));
  assert.notEqual(await fingerprint(first), await fingerprint({ labels: { [composed]: 0 } }));
});

test("replays a legacy Unicode claim and retains the provider key without a store", async () => {
  const account = connectedAccountRef({ backend: "default", platform: "x", accountId: "a" });

  const parent = platformPostRef({
    backend: "default",
    platform: "x",
    accountId: "a",
    postId: "parent",
  });

  const request = {
    targets: [{ account }],
    content: { text: "hello" },
    idempotencyKey: "logical-1",
    replyTo: { ...parent, native: { é: 0, "e\u0301": 1 } },
  };

  // Captured from the previous SDK with the exact same request.
  const store = new MemoryIdempotencyStore();

  const claim = await store.claim({
    scope: '["credential-ready","posts.publish"]',
    key: request.idempotencyKey,
    fingerprint: "78a44850bcaa75a370949632d96722451d1afda58dd995c8a7892727948de02c",
    targetKeys: ['["default","x","a"]'],
  });

  assert.equal(claim.kind, "new");

  const outcome = {
    state: "published" as const,
    targetIndex: 0,
    account,
    observedAt: "2026-01-01T00:00:00.000Z",
    post: parent,
  };

  await store.saveOutcome({ claimId: claim.claimId, targetKey: '["default","x","a"]', outcome });
  const keys: (string | undefined)[] = [];

  const backend = defineAdapter({
    id: "test",
    capabilities: {
      schemaVersion: 1,
      backend: "test",
      apiRevision: "test-v1",
      runtime: ["node"],
      capabilities: [{ operation: "posts.publish", platform: "*", availability: "available" }],
    },
    posts: {
      prepareTarget: () => [],
      async publishTarget(_, context) {
        keys.push(context.targetIdempotencyKey);

        return outcome;
      },
    },
  });

  const social = createSocial({ backend, idempotencyStore: store, recovery: outcomeRecovery() });
  assert.deepEqual((await social.posts.publish(request)).outcomes, [outcome]);
  assert.deepEqual((await social.posts.reconcile(request)).outcomes, [outcome]);
  assert.deepEqual(keys, []);
  await createSocial({ backend }).posts.publish(request);
  assert.deepEqual(keys, [
    "social-56a1af9caa8a369805ab1200526b78d2ce941e5553ae99b8217809f76d27aa6c",
  ]);

  const fresh = createSocial({ backend, idempotencyStore: new MemoryIdempotencyStore() });
  await fresh.posts.publish(request);
  await fresh.posts.publish({ ...request, replyTo: { ...parent, native: { "e\u0301": 1, é: 0 } } });
  await assert.rejects(
    fresh.posts.publish({ ...request, content: { text: "different payload" } }),
    { code: "idempotency_conflict" },
  );
  assert.equal(keys.length, 2);
});
