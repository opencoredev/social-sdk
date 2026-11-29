import { it } from "node:test";
import assert from "node:assert/strict";
import { instagram } from "../src/platforms/instagram.js";
import { connectedAccountRef, type AdapterOperationContext } from "../src/core/index.js";
import type { JsonValue } from "../src/transport/json.js";
import { boolean, check, constantFrom, string, type Random } from "./property.js";

const context: AdapterOperationContext = {
  backendInstance: "instagram",
  correlationId: "test",
  retryBudget: { maxAttempts: 1, maxElapsedMs: 10000 },
};

const account = connectedAccountRef({
  backend: "instagram",
  platform: "instagram",
  accountId: "ig1",
});

const postIds = string("abcdefghijklmnopqrstuvwxyz0123456789_-/", 1, 24);

const successValues = constantFrom<JsonValue>(false, "true", 1, 0, null, "yes", [true], {
  ok: true,
});

const operations = constantFrom("delete", "removeFromPlatform");

function deletions(random: Random) {
  const body: Record<string, JsonValue> = {};

  if (boolean()(random)) body["success"] = successValues(random);

  if (boolean()(random)) body["deleted_id"] = postIds(random);

  return { postId: postIds(random), body, operation: operations(random) };
}

it("an Instagram deletion without success: true is ambiguous for every response and operation", async () => {
  await check(deletions, async ({ postId, body, operation }) => {
    const adapter = instagram({
      auth: { accessToken: "token", accountId: "ig1", flavor: "facebook-login" },
      fetch: async () => Response.json(body),
    });

    const native = adapter.native;

    assert.ok(native);
    const removeFromPlatform = adapter.posts?.removeFromPlatform?.bind(adapter.posts);

    assert.ok(removeFromPlatform);

    const remove =
      operation === "delete"
        ? () => native.deletePost({ account, postId, context })
        : () => removeFromPlatform({ ...account, kind: "platform-post", postId }, context);

    await assert.rejects(remove, {
      code: "ambiguous_outcome",
      operation: `instagram.posts.${operation}`,
      retryDisposition: { kind: "reconcile-first" },
    });
  });
});
