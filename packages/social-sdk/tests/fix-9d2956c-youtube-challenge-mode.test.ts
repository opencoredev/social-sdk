import { it } from "node:test";
import assert from "node:assert/strict";
import { SocialError } from "../src/core/index.js";
import { answerYouTubeWebhookChallenge } from "../src/server/webhooks.js";
import { array, check, constantFrom, string, type Gen } from "./property.js";

type HubMode = "subscribe" | "unsubscribe";

interface Intent {
  readonly topic: string;
  readonly mode: HubMode;
}

const topic = constantFrom(
  "https://www.youtube.com/xml/feeds/videos.xml?channel_id=UC_alpha",
  "https://www.youtube.com/xml/feeds/videos.xml?channel_id=UC_beta",
  "https://www.youtube.com/xml/feeds/videos.xml?channel_id=UC_gamma",
);

const mode = constantFrom<HubMode>("subscribe", "unsubscribe");

const intent: Gen<Intent> = (random) => ({ topic: topic(random), mode: mode(random) });

const hubRequest: Gen<{ pending: Intent[]; asked: Intent; challenge: string }> = (random) => ({
  pending: array(intent, 0, 4)(random),
  asked: intent(random),
  challenge: string("ABCxyz0189-_.", 1, 40)(random),
});

it("answers a hub challenge only when a pending intent matches both its topic and mode", async () => {
  await check(hubRequest, ({ pending, asked, challenge }) => {
    const query = new URLSearchParams({
      "hub.mode": asked.mode,
      "hub.topic": asked.topic,
      "hub.challenge": challenge,
    });

    const callerWithTopicList = { query, pending, topics: pending.map((entry) => entry.topic) };

    const expected = pending.some(
      (entry) => entry.topic === asked.topic && entry.mode === asked.mode,
    );

    let response;

    try {
      response = answerYouTubeWebhookChallenge(callerWithTopicList);
    } catch (error) {
      if (!(error instanceof SocialError) || error.code !== "not_found") throw error;
    }

    assert.equal(response !== undefined, expected);

    if (response !== undefined) {
      assert.equal(response.body, challenge);
      assert.equal(response.mode, asked.mode);
    }
  });
});
