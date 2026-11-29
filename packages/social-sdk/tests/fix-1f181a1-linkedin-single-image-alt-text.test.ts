import { it } from "node:test";
import assert from "node:assert/strict";
import { createSocial, connectedAccountRef } from "../src/index.js";
import { linkedin } from "../src/platforms/linkedin.js";
import { array, check, integer } from "./property.js";

const author = "urn:li:organization:2414183";

const account = connectedAccountRef({
  backend: "default",
  platform: "linkedin",
  accountId: author,
});

it("LinkedIn preparation rejects any image alt text over 4,086 characters, single or multi-image", async () => {
  const social = createSocial({
    backend: linkedin({
      auth: { accessToken: "fixture", author },
      apiVersion: "202609",
      fetch: async () => Response.json({}),
    }),
  });

  await check(array(integer(4080, 4092), 1, 4), (lengths) => {
    const result = social.posts.prepare({
      targets: [{ account }],
      content: {
        media: lengths.map((length, index) => ({
          kind: "image" as const,
          altText: "x".repeat(length),
          source: {
            kind: "media-ref" as const,
            ref: {
              ...account,
              kind: "media" as const,
              version: 1 as const,
              mediaId: `urn:li:image:fixture${String(index)}`,
            },
          },
        })),
      },
    });

    assert.equal(
      result.ok,
      lengths.every((length) => length <= 4086),
    );
  });
});
