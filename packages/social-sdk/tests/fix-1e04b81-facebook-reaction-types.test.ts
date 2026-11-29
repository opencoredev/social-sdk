import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodePlatformWebhook } from "../src/server/webhooks.js";
import { check, constantFrom, integer, string, type Random } from "./property.js";

// 1e04b81: Facebook Page feed reaction add/remove deliveries decoded as "unknown" instead of
// reaction.received and reaction.removed.

const digits = "0123456789";

const expectedType = {
  add: "reaction.received",
  remove: "reaction.removed",
  edit: "unknown",
} as const;

const pageIds = string(digits, 1, 16);

const verbList = ["add", "remove", "edit"] as const;

const verbs = constantFrom(...verbList);

const reactionTypes = constantFrom("like", "love", "wow", "haha", "sad", "angry", "care");

const times = integer(1, 2_000_000_000);

function delivery(random: Random) {
  const pageId = pageIds(random);

  return {
    pageId,
    postId: `${pageId}_${pageIds(random)}`,
    verb: verbs(random),
    reactionType: reactionTypes(random),
    time: times(random),
  };
}

describe("Facebook feed reaction webhooks", () => {
  it("decode every reaction add and remove to its own normalized type", async () => {
    await check(delivery, async ({ pageId, postId, verb, reactionType, time }) => {
      const payload = {
        object: "page",
        entry: [
          {
            id: pageId,
            time,
            changes: [
              {
                field: "feed",
                value: { item: "reaction", verb, reaction_type: reactionType, post_id: postId },
              },
            ],
          },
        ],
      };

      const event = await decodePlatformWebhook({
        platform: "facebook",
        backend: "default",
        body: new TextEncoder().encode(JSON.stringify(payload)),
      });

      assert.equal(event.type, expectedType[verb]);
      assert.equal(event.originalType, `feed.reaction.${verb}`);
    });
  });
});
