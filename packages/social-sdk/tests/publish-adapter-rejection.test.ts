import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SocialError,
  connectedAccountRef,
  createSocial,
  defineAdapter,
  type PostsAdapter,
} from "../src/index.js";
import { outcomeRecovery } from "../src/server/index.js";
import { MemoryIdempotencyStore } from "../src/testing/index.js";

const account = connectedAccountRef({ backend: "default", platform: "x", accountId: "a1" });

const request = { targets: [{ account }], content: { text: "hello" }, idempotencyKey: "post-1" };

function client(publishTarget: PostsAdapter["publishTarget"]) {
  const backend = defineAdapter({
    id: "test",
    capabilities: {
      schemaVersion: 1,
      backend: "test",
      apiRevision: "test-v1",
      runtime: ["node", "bun"],
      capabilities: [{ operation: "posts.publish", platform: "*", availability: "available" }],
    },
    posts: { prepareTarget: () => [], publishTarget },
  });

  return createSocial({
    backend,
    recovery: outcomeRecovery(),
    idempotencyStore: new MemoryIdempotencyStore(),
  });
}

for (const loss of ["transport failure", "caller abort"]) {
  test(`a ${loss} after adapter dispatch stays unresolved across replay and recovery`, async () => {
    const controller = new AbortController();
    const accepted: string[] = [];

    const social = client(async (target, context) => {
      accepted.push(target.account.accountId);

      if (loss === "caller abort") {
        controller.abort();
        context.signal?.throwIfAborted();
      }

      throw new TypeError("Response lost");
    });

    const result = await social.posts.publish(request, {
      signal: controller.signal,
      retry: { maxAttempts: 3 },
    });

    const outcome = result.outcomes[0];
    assert.equal(outcome?.state, "unknown");
    assert.equal(outcome.reason, "ambiguous-submission");
    assert.deepEqual((await social.posts.publish(request)).outcomes, result.outcomes);
    assert.deepEqual((await social.posts.reconcile(request)).unresolved, [0]);
    assert.deepEqual((await social.posts.retryFailed(request)).skipped, [
      { targetIndex: 0, reason: "unresolved" },
    ]);
    assert.deepEqual(accepted, ["a1"]);
  });
}

test("an explicit upstream rejection from the adapter remains a failure", async () => {
  const social = client(async () => {
    throw new SocialError({
      operation: "posts.publish",
      code: "upstream_failure",
      message: "Rejected",
    });
  });

  const result = await social.posts.publish(request);
  const outcome = result.outcomes[0];
  assert.equal(outcome?.state, "failed");
  assert.equal(outcome.code, "upstream_failure");
  assert.deepEqual((await social.posts.reconcile(request)).unresolved, []);
});
