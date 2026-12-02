import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SocialError } from "../src/core/errors.js";
import { beginYouTubeUpload } from "../src/platforms/youtube-upload.js";
import { check, constantFrom, string, type Random } from "./property.js";

const letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

const statuses = constantFrom(400, 403, 404, 409);

function tokenReason(random: Random) {
  return {
    reason: string(letters, 1, 1)(random) + string(letters + "0123456789_.-", 0, 40)(random),
    status: statuses(random),
  };
}

function noisyReason(random: Random) {
  return {
    reason: string(letters, 0, 6)(random) + string("<> /'\"&;(){}", 1, 8)(random),
    status: statuses(random),
  };
}

async function rejection(reason: string, status: number): Promise<SocialError | undefined> {
  try {
    await beginYouTubeUpload(
      { channelId: "channel1", size: 100, mimeType: "video/mp4", metadata: {} },
      {
        accessToken: "test",
        fetch: async () =>
          Response.json(
            { error: { code: status, errors: [{ domain: "youtube.part", reason }] } },
            { status },
          ),
      },
    );
  } catch (error) {
    if (error instanceof SocialError) return error;

    throw error;
  }

  return undefined;
}

describe("fix 986ac22: YouTube upload errors name the provider reason", () => {
  it("includes every well-formed provider reason in the upload error message", async () => {
    await check(tokenReason, async ({ reason, status }) => {
      const error = await rejection(reason, status);

      assert.ok(error instanceof SocialError);
      assert.equal(error.upstreamStatus, status);
      assert.equal(
        error.message,
        `YouTube upload request failed with HTTP ${String(status)} (${reason}).`,
      );
    });
  });

  it("never echoes a reason that is not a plain token", async () => {
    await check(noisyReason, async ({ reason, status }) => {
      const error = await rejection(reason, status);

      assert.ok(error instanceof SocialError);
      assert.equal(error.message, `YouTube upload request failed with HTTP ${String(status)}.`);
    });
  });
});
