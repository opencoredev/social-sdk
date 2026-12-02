import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { connectedAccountRef } from "../src/core/index.js";
import { instagram } from "../src/platforms/instagram.js";
import { check, constantFrom, integer, string, type Random } from "./property.js";

const account = connectedAccountRef({
  backend: "default",
  platform: "instagram",
  accountId: "ig1",
});

const altText = (random: Random) => {
  const alphabet = constantFrom("abc xyz", "0123456789", "-_.,!?")(random);

  const length = constantFrom(
    integer(0, 1000),
    integer(1001, 1600),
    integer(990, 1010),
    integer(1000, 1001),
  )(random);

  const size = length(random);

  return string(alphabet, size, size)(random);
};

describe("Instagram image alt text limit", () => {
  it("flags instagram.alt_text exactly when image alt text exceeds 1,000 characters", async () => {
    const adapter = instagram({
      auth: { accessToken: "token", accountId: "ig1", flavor: "instagram-login" },
    });

    const posts = adapter.posts;

    assert.ok(posts);

    await check(altText, (text) => {
      const issues = posts.prepareTarget({
        targetIndex: 0,
        targetKey: "ig",
        account,
        content: {
          media: [
            {
              kind: "image",
              mimeType: "image/jpeg",
              altText: text,
              source: { kind: "https-url", url: "https://cdn.example.test/photo.jpg" },
            },
          ],
        },
      });

      assert.equal(
        issues.some((issue) => issue.code === "instagram.alt_text"),
        text.length > 1000,
      );
    });
  });
});
