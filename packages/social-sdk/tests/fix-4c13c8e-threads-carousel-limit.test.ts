import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { connectedAccountRef, type MediaAttachment } from "../src/core/index.js";
import { threads } from "../src/platforms/threads.js";
import { array, check, constantFrom, integer, map } from "./property.js";

const account = connectedAccountRef({ backend: "default", platform: "threads", accountId: "u1" });

const mediaItem = map(
  constantFrom<MediaAttachment["kind"]>("image", "video"),
  (kind): MediaAttachment =>
    kind === "image"
      ? {
          kind: "image",
          mimeType: "image/jpeg",
          source: { kind: "https-url", url: "https://cdn.example.test/image.jpg" },
        }
      : {
          kind: "video",
          mimeType: "video/mp4",
          source: { kind: "https-url", url: "https://cdn.example.test/video.mp4" },
        },
);

describe("Threads carousel size limit", () => {
  it("flags media.too_many exactly when a carousel has more than twenty items", async () => {
    const adapter = threads({ auth: { userId: "u1", accessToken: "fixture" } });
    const prepareTarget = adapter.posts?.prepareTarget;

    assert.ok(prepareTarget);

    await check(array(mediaItem, 2, 30), async (media) => {
      const issues = await prepareTarget({
        targetIndex: 0,
        targetKey: "t",
        account,
        content: { media },
      });

      assert.equal(
        issues.some((issue) => issue.code === "media.too_many"),
        media.length > 20,
      );
    });
  });

  it("accepts every carousel size between eleven and twenty", async () => {
    const adapter = threads({ auth: { userId: "u1", accessToken: "fixture" } });
    const prepareTarget = adapter.posts?.prepareTarget;

    assert.ok(prepareTarget);

    await check(
      map(integer(11, 20), (length) =>
        Array.from({ length }, (): MediaAttachment => ({
          kind: "image",
          mimeType: "image/png",
          source: { kind: "https-url", url: "https://cdn.example.test/image.png" },
        })),
      ),
      async (media) => {
        const issues = await prepareTarget({
          targetIndex: 0,
          targetKey: "t",
          account,
          content: { media },
        });

        assert.deepEqual(issues, []);
      },
      30,
    );
  });
});
