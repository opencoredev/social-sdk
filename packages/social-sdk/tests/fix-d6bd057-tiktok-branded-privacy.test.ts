import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { connectedAccountRef, createSocial } from "../src/index.js";
import { tiktok } from "../src/platforms/tiktok.js";
import { boolean, check, constantFrom, type Random } from "./property.js";

const account = connectedAccountRef({
  backend: "default",
  platform: "tiktok",
  accountId: "creator1",
});

const privacyLevels = [
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR",
  "SELF_ONLY",
] as const;

const choices = (random: Random) => ({
  privacy: constantFrom(...privacyLevels)(random),
  brandedContent: boolean()(random),
  ownBrand: boolean()(random),
  draft: boolean()(random),
  aiGenerated: boolean()(random),
  disableComments: boolean()(random),
});

describe("TikTok branded content privacy", () => {
  it("rejects branded content with SELF_ONLY privacy exactly for non-draft posts", async () => {
    let calls = 0;

    const adapter = tiktok({
      auth: { accessToken: "test", openId: "creator1" },
      verifiedMediaOrigins: ["https://media.example.test"],
      fetch: async () => {
        calls++;
        throw new Error("must not run");
      },
    });

    const social = createSocial({ backend: adapter });

    await check(choices, (choice) => {
      const preparation = social.posts.prepare({
        targets: [
          {
            account,
            options: {
              ...choice,
              consentGiven: true,
              disableDuet: true,
              disableStitch: true,
              creatorInfo: {
                accountId: "creator1",
                backend: "default",
                username: "demo",
                nickname: "Demo",
                fetchedAt: "2026-09-19T00:00:00Z",
                privacyLevels: [...privacyLevels],
                commentDisabled: false,
                duetDisabled: false,
                stitchDisabled: false,
                maxVideoDurationSeconds: 60,
              },
            },
          },
        ],
        content: {
          text: "caption",
          media: [
            {
              kind: "video",
              mimeType: "video/mp4",
              durationSeconds: 30,
              source: { kind: "https-url", url: "https://media.example.test/video.mp4" },
            },
          ],
        },
      });

      assert.equal(
        preparation.issues.some((issue) => issue.code === "tiktok.branded_privacy"),
        !choice.draft && choice.brandedContent && choice.privacy === "SELF_ONLY",
      );
    });

    assert.equal(calls, 0);
  });
});
