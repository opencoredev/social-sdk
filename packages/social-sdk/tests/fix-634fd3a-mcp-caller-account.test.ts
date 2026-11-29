import { it } from "node:test";
import assert from "node:assert/strict";
import { runCli } from "../src/cli.js";
import type { JsonObject } from "../src/index.js";
import { isJsonValue } from "../src/transport/json.js";
import { array, object, string as text } from "../src/transport/validation.js";
import { check, constantFrom, string, type Gen } from "./property.js";

const cases = [
  { platform: "pinterest", mismatch: "pinterest.account" },
  { platform: "facebook", mismatch: "facebook.account" },
  { platform: "instagram", mismatch: "instagram.account" },
  { platform: "threads", mismatch: "adapter.prepare_failed" },
] as const;

const callerRequest: Gen<{
  platform: (typeof cases)[number];
  accountId: string;
  message: string;
}> = (random) => ({
  platform: constantFrom<(typeof cases)[number]>(...cases)(random),
  accountId: string("123456789", 1, 1)(random) + string("0123456789", 4, 17)(random),
  message: string("abc XYZ 019!", 1, 60)(random),
});

function parsed(line: string): JsonObject {
  const value: unknown = JSON.parse(line);
  assert.ok(isJsonValue(value));

  return object(value);
}

async function* lines(...messages: readonly string[]): AsyncIterable<string> {
  for (const message of messages) yield message;
}

it("social-sdk mcp validates direct-adapter requests against the caller's own account ID", async () => {
  await check(
    callerRequest,
    async ({ platform: { platform, mismatch }, accountId, message }) => {
      const request = {
        targets: [
          {
            account: {
              kind: "connected-account",
              version: 1,
              backend: "default",
              platform,
              accountId,
            },
          },
        ],
        content: { text: message },
      };

      const output: string[] = [];

      await runCli(["mcp", "--adapter", platform], {
        env: {},
        readInput: async () => "",
        write: (line) => output.push(line),
        stdin: lines(
          `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })}\n`,
          `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "social_validate", arguments: { request } } })}\n`,
        ),
      });

      const validated = output.map(parsed).find((reply) => reply["id"] === 2);

      const data = object(
        object(object(validated?.["result"] ?? null)["structuredContent"])["data"],
      );

      const codes = array(data["issues"]).map((issue) => text(object(issue)["code"]));

      assert.ok(!codes.includes(mismatch), codes.join(", "));
      assert.ok(!codes.includes("adapter.prepare_failed"), codes.join(", "));
    },
    40,
  );
});
