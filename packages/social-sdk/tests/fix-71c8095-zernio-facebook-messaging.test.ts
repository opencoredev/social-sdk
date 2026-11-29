import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { zernio } from "../src/cloud/zernio.js";
import { check, constantFrom, string, type Random } from "./property.js";

const platforms = constantFrom("x", "bluesky", "instagram", "facebook");

const operations = constantFrom("messages.read", "messages.write");

const keys = string("abcdefghijklmnopqrstuvwxyz0123456789", 4, 32);

function lookup(random: Random) {
  return { apiKey: keys(random), platform: platforms(random), operation: operations(random) };
}

describe("fix 71c8095: Zernio declares Facebook messaging as Page-scoped", () => {
  it("marks exactly the Facebook messaging declarations as Page-scoped", async () => {
    await check(lookup, ({ apiKey, platform, operation }) => {
      const declarations = zernio({ apiKey }).capabilities.capabilities.filter(
        (entry) => entry.platform === platform && entry.operation === operation,
      );

      assert.ok(declarations.length > 0);

      for (const declaration of declarations) {
        const notes = ("notes" in declaration ? declaration.notes : undefined) ?? "";

        assert.match(notes, /reply-window eligibility/);
        assert.equal(notes.includes("Page-scoped"), platform === "facebook");
      }
    });
  });
});
