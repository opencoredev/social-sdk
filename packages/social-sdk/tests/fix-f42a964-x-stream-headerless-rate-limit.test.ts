import { it } from "node:test";
import assert from "node:assert/strict";
import { connectedAccountRef, createSocial, SocialError } from "../src/index.js";
import { x } from "../src/platforms/x.js";
import { boolean, check, integer } from "./property.js";

const account = connectedAccountRef({ backend: "default", platform: "x", accountId: "u1" });

it("X filtered stream 429s always advise a delay, defaulting to one minute without Retry-After", async () => {
  const generated = (random: import("./property.js").Random) => ({
    withHeader: boolean()(random),
    seconds: integer(1, 600)(random),
  });

  await check(
    generated,
    async ({ withHeader, seconds }) => {
      const headers: Record<string, string> = withHeader ? { "retry-after": String(seconds) } : {};

      const social = createSocial({
        backend: x({
          auth: { userId: "u1", accessToken: "user-token" },
          appBearerToken: "app-token",
          fetch: async () => new Response("{}", { status: 429, headers }),
        }),
      });

      const api = social.native("default", { acknowledgeUnsafe: true });

      assert.ok(api !== undefined);

      let caught: unknown;

      try {
        for await (const event of api.stream({
          account,
          context: {
            backendInstance: "default",
            correlationId: "x-stream-property",
            retryBudget: { maxAttempts: 1, maxElapsedMs: 10_000 },
          },
        }))
          assert.fail(`unexpected event ${event.kind}`);
      } catch (error) {
        caught = error;
      }

      assert.ok(caught instanceof SocialError);
      assert.equal(caught.code, "rate_limited");
      assert.deepEqual(caught.retryDisposition, {
        kind: "after-delay",
        delayMs: withHeader ? seconds * 1000 : 60_000,
      });
    },
    60,
  );
});
