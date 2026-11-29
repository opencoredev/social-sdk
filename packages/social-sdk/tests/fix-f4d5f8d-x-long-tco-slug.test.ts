import { it } from "node:test";
import assert from "node:assert/strict";
import { isValidXText } from "../src/platforms/x-text.js";
import { check, constantFrom, string, type Random } from "./property.js";

const fillers = string("abcdefghijklmnopqrstuvwxyz ", 227, 256);

const slugs = string("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", 1, 200);

const schemes = constantFrom("http", "https");

function posts(random: Random) {
  const slug = slugs(random);

  return { text: `${fillers(random)} ${schemes(random)}://t.co/${slug}`, slugLength: slug.length };
}

it("X counts t.co links as 23 characters only when the slug is at most 40 characters", async () => {
  await check(posts, ({ text, slugLength }) => {
    assert.equal(isValidXText(text), slugLength <= 40);
  });
});
