import { it } from "node:test";
import assert from "node:assert/strict";
import { createSocial, connectedAccountRef } from "../src/index.js";
import { youtube } from "../src/platforms/youtube.js";
import { check, string } from "./property.js";

const account = connectedAccountRef({
  backend: "default",
  platform: "youtube",
  accountId: "channel1",
});

const media = {
  kind: "video",
  mimeType: "video/mp4",
  source: { kind: "blob", blob: new Blob(["x"]), fingerprint: "property" },
} satisfies import("../src/index.js").MediaAttachment;

it("YouTube preparation accepts a description exactly when it has no angle brackets", async () => {
  const social = createSocial({
    backend: youtube({ auth: { accessToken: "test", channelId: "channel1" } }),
  });

  await check(string("ab <>.\u00e9", 1, 24), (text) => {
    const result = social.posts.prepare({
      targets: [
        { account, options: { title: "Title", visibility: "private", madeForKids: false } },
      ],
      content: { text, media: [media] },
    });

    assert.equal(result.ok, !/[<>]/u.test(text));
  });
});
