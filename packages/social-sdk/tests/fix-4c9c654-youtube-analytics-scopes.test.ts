import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CapabilityDeclaration } from "../src/core/types.js";
import { youtube } from "../src/platforms/youtube.js";
import { array, check, constantFrom, string, type Random } from "./property.js";

// 4c9c654: YouTube Analytics reads declared only yt-analytics.readonly, so a grant without
// youtube.readonly looked sufficient even though reports.query and groupItems.list reject it.

const analyticsRead = "https://www.googleapis.com/auth/yt-analytics.readonly";

const dataRead = "https://www.googleapis.com/auth/youtube.readonly";

const scopePool = [
  analyticsRead,
  dataRead,
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/yt-analytics-monetary.readonly",
  "https://www.googleapis.com/auth/userinfo.profile",
  "openid",
] as const;

const noNetwork: typeof globalThis.fetch = async () => {
  throw new Error("declarations make no requests");
};

const channelIds = string(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-",
  1,
  24,
);

const operations = constantFrom(
  "analytics.report.read",
  "analytics.youtube.read",
  "analytics.groups",
);

const grants = array(constantFrom(...scopePool), 0, scopePool.length);

function scenario(random: Random) {
  return { channelId: channelIds(random), operation: operations(random), granted: grants(random) };
}

function declaration(
  declarations: readonly CapabilityDeclaration[],
  operation: string,
): CapabilityDeclaration | undefined {
  return declarations.find((entry) => entry.operation === operation);
}

describe("YouTube Analytics scope declarations", () => {
  it("treat a grant as sufficient only when it holds both analytics and data read scopes", async () => {
    await check(scenario, ({ channelId, operation, granted }) => {
      const { capabilities } = youtube({
        auth: { accessToken: "test", channelId },
        fetch: noNetwork,
      }).capabilities;

      const required = declaration(capabilities, operation)?.requiredScopes ?? [];
      const held = new Set<string>(granted);

      const satisfied = required.every((scope) => held.has(scope));

      assert.equal(satisfied, held.has(analyticsRead) && held.has(dataRead));
    });
  });
});
