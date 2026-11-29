import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { zernioOutcome } from "../src/cloud/outcomes.js";
import type { ConnectedAccountRef } from "../src/core/types.js";
import { array, check, constantFrom, integer, string, type Random } from "./property.js";

const platforms = constantFrom("x", "bluesky", "threads", "linkedin", "facebook", "youtube");

const ids = string("abcdefghijklmnopqrstuvwxyz0123456789", 1, 16);

const otherStatuses = constantFrom("published", "failed", "processing", "scheduled");

function scenario(random: Random) {
  const platform = platforms(random);
  const accountId = "acct-" + ids(random);

  const others = array(
    (inner: Random) => ({
      platform,
      accountId: "other-" + ids(inner),
      status: otherStatuses(inner),
    }),
    0,
    4,
  )(random);

  const target = { platform, accountId, status: "cancelled" };
  const position = integer(0, others.length)(random);

  return {
    platform,
    accountId,
    postId: "post-" + ids(random),
    entries: [...others.slice(0, position), target, ...others.slice(position)],
  };
}

describe("fix 9a02d09: Zernio cancelled destinations map to a cancelled outcome", () => {
  it("reports a cancelled target as cancelled, never as unknown", async () => {
    await check(scenario, ({ platform, accountId, postId, entries }) => {
      const account: ConnectedAccountRef = {
        kind: "connected-account",
        version: 1,
        backend: "zernio",
        platform,
        accountId,
      };

      const outcome = zernioOutcome(
        { post: { _id: postId, status: "partial", platforms: entries } },
        { account, targetIndex: 0, observedAt: "2026-10-01T00:00:00Z" },
      );

      assert.equal(outcome.state, "cancelled");
      assert.equal(outcome.delivery?.deliveryId, postId);
    });
  });
});
