import { test } from "node:test";
import assert from "node:assert/strict";
import { createSocial, connectedAccountRef } from "../src/index.js";
import { bluesky } from "../src/platforms/bluesky.js";
import { check, integer } from "./property.js";

const account = connectedAccountRef({
  backend: "default",
  platform: "bluesky",
  accountId: "did:plc:test",
});

test("Bluesky preparation rejects Blob images exactly when they exceed 2,000,000 bytes", async () => {
  const social = createSocial({
    backend: bluesky({
      auth: { service: "https://pds.example", did: account.accountId, accessJwt: "fixture" },
      fetch: async () => Response.json({}),
    }),
  });

  await check(
    integer(1_990_000, 2_400_000),
    (size) => {
      const result = social.posts.prepare({
        targets: [{ account }],
        content: {
          media: [
            {
              kind: "image",
              mimeType: "image/png",
              source: {
                kind: "blob",
                blob: new Blob([new Uint8Array(size)], { type: "image/png" }),
                fingerprint: "property",
              },
            },
          ],
        },
      });

      assert.equal(result.ok, size <= 2_000_000);
    },
    50,
  );
});
