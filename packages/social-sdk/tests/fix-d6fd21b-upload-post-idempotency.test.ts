import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { managedHttp } from "../src/cloud/common.js";
import type { AdapterOperationContext } from "../src/core/types.js";
import { boolean, check, constantFrom, string, type Random } from "./property.js";

// d6fd21b: the removed Upload-Post backend left managed HTTP sending Idempotency-Key to
// api.upload-post.com. Only Zernio documents that header, so no other origin may receive it.

const origins = constantFrom(
  "https://zernio.com",
  "https://api.zernio.com",
  "https://api.upload-post.com",
  "https://api.postforme.dev",
  "https://api.postfa.st",
  "https://api.postiz.com",
  "https://api.buffer.com",
  "https://api.example.test",
);

const keys = string("abcdefghijklmnopqrstuvwxyz0123456789-", 1, 40);

const paths = constantFrom("/v1/posts", "/api/upload", "/public/v1/posts", "/graphql");

const withKey = boolean();

function scenario(random: Random) {
  return {
    origin: origins(random),
    key: withKey(random) ? keys(random) : undefined,
    path: paths(random),
  };
}

describe("managed HTTP Idempotency-Key", () => {
  it("is sent only to Zernio origins and only when the target has a key", async () => {
    await check(scenario, async ({ origin, key, path }) => {
      const sent: (string | null)[] = [];

      const request = managedHttp(origin, {
        apiKey: "fixture",
        fetch: async (_url, init) => {
          sent.push(new Headers(init?.headers).get("Idempotency-Key"));

          return Response.json({ ok: true });
        },
      });

      const unkeyed: AdapterOperationContext = {
        backendInstance: "default",
        correlationId: "property",
        retryBudget: { maxAttempts: 1, maxElapsedMs: 30_000 },
      };

      const context: AdapterOperationContext =
        key === undefined ? unkeyed : { ...unkeyed, targetIdempotencyKey: key };

      await request(path, context, { text: "hello" });

      const expected = key !== undefined && origin.includes("zernio.com") ? key : null;

      assert.deepEqual(sent, [expected]);
    });
  });
});
