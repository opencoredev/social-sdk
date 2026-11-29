import assert from "node:assert/strict";
import { test } from "node:test";
import { connectedAccountRef } from "../src/core/index.js";
import { threads } from "../src/platforms/threads.js";
import { array, check, constantFrom, integer, map } from "./property.js";

const account = connectedAccountRef({ backend: "default", platform: "threads", accountId: "u1" });

const grapheme = constantFrom("a", "é", "e\u0301", "🙂", "🇺🇸", "👨‍👩‍👧‍👦", "👍🏽", "1️⃣", "中");

test("Threads flags text.too_long exactly when the text has more than 500 graphemes", async () => {
  const adapter = threads({ auth: { userId: "u1", accessToken: "fixture" } });
  const prepare = adapter.posts?.prepareTarget;

  assert.ok(prepare);

  const input = map(
    (random) => ({
      count: constantFrom(500, 501, integer(380, 520)(random))(random),
      pool: array(grapheme, 1, 4)(random),
    }),
    ({ count, pool }) => ({
      count,
      text: Array.from(
        { length: count },
        (_unused, index) => pool[index % pool.length] ?? "a",
      ).join(""),
    }),
  );

  await check(
    input,
    async ({ count, text: body }) => {
      const issues = await prepare({
        targetIndex: 0,
        targetKey: "t",
        account,
        content: { text: body },
      });

      assert.equal(
        issues.some((issue) => issue.code === "text.too_long"),
        count > 500,
      );
    },
    60,
  );
});
