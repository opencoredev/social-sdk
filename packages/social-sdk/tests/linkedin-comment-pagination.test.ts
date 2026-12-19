import assert from "node:assert/strict";
import { test } from "node:test";
import { createSocial, type PlatformPostRef } from "../src/index.js";
import { linkedin } from "../src/platforms/linkedin.js";

const author = "urn:li:organization:2414183";

const post: PlatformPostRef = {
  kind: "platform-post",
  version: 1,
  backend: "default",
  platform: "linkedin",
  accountId: author,
  postId: "urn:li:share:21",
};

test("LinkedIn comments expose a scoped cursor for a next link without a total", async () => {
  const offsets: string[] = [];

  const adapter = linkedin({
    auth: { accessToken: "fixture", author },
    apiVersion: "202609",
    fetch: async (input) => {
      const url = new URL(String(input));

      if (url.pathname.includes("/posts/")) return Response.json({ id: post.postId, author });

      offsets.push(url.search);
      const first = url.searchParams.get("start") === "0";
      const links = first ? [{ rel: "next", href: url.pathname + "?start=1&count=1" }] : [];

      return Response.json({
        elements: [{ id: first ? "1" : "2", message: { text: first ? "one" : "two" } }],
        paging: { start: first ? 0 : 1, count: 1, links },
      });
    },
  });

  const social = createSocial({ backend: adapter });
  const first = await social.comments.list(post, { limit: 1 });
  assert.equal(first.items[0]?.text, "one");
  assert.ok(first.nextCursor);
  assert.match(first.nextCursor, /^social-v1\./);

  const second = await social.comments.list(post, { limit: 1, cursor: first.nextCursor });
  assert.equal(second.items[0]?.text, "two");
  assert.equal(second.nextCursor, undefined);
  assert.deepEqual(offsets, ["?start=0&count=1", "?start=1&count=1"]);
});
