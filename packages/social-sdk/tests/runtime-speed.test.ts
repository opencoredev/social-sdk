import { strict as assert } from "node:assert";
import { it } from "node:test";
import { normalizeComment } from "../src/core/projections.js";
import type { JsonObject } from "../src/core/types.js";
import { isValidXText, xWeightedLength } from "../src/platforms/x-text.js";
import { xTopLevelDomains } from "../src/platforms/x-tlds.js";
import { parseJson } from "../src/transport/json.js";
import { exceedsGraphemes } from "../src/transport/validation.js";

it("parseJson keeps every bare integer beyond the safe range as text", () => {
  for (const [text, expected] of [
    ["12345678901234567", "12345678901234567"],
    [" -9007199254740993 ", "-9007199254740993"],
    ['{"id":18600000000000000001}', { id: "18600000000000000001" }],
    ['{"id" :\n18600000000000000001 }', { id: "18600000000000000001" }],
    ["[1,18600000000000000001,2]", [1, "18600000000000000001", 2]],
    ["[9007199254740991,9007199254740992]", [9007199254740991, "9007199254740992"]],
    // Digits inside strings and fractions are never rewritten.
    ['{"urn":"urn:li:share:7123456789012345678"}', { urn: "urn:li:share:7123456789012345678" }],
    ['["a, 7123456789012345678, b"]', ["a, 7123456789012345678, b"]],
    ["[0.1234567890123456]", [0.1234567890123456]],
  ] as const)
    assert.deepEqual(parseJson(text), expected);

  // The position of the digits must not matter to the scan.
  for (let padding = 0; padding < 40; padding++)
    assert.deepEqual(parseJson(`["${"x".repeat(padding)}",1234567890123456789]`), [
      "x".repeat(padding),
      "1234567890123456789",
    ]);
});

it("parseJson rejects numbers JSON cannot hold and invalid text", () => {
  for (const text of ["1e999", '{"a":[1e999]}', "", "{", "[1,]", '{"a":1}x'])
    assert.throws(() => parseJson(text), SyntaxError);
});

it("exceedsGraphemes counts joined sequences once and stops at the limit", () => {
  const family = "👨‍👩‍👧‍👦";

  assert.equal(exceedsGraphemes("a".repeat(300), 300), false);
  assert.equal(exceedsGraphemes("a".repeat(301), 300), true);
  assert.equal(exceedsGraphemes(family.repeat(300), 300), false);
  assert.equal(exceedsGraphemes(family.repeat(301), 300), true);
  assert.equal(exceedsGraphemes("é", 1), false);
});

it("X links are found by any listed top-level domain, in any case, and weigh 23", () => {
  for (const link of ["example.com", "EXAMPLE.COM", "example.co.uk", "例え.みんな", "a.xn--p1ai"])
    assert.equal(xWeightedLength(`https://${link}`).urls, 1, link);

  for (const text of ["file.unknowntld", "v2.0.1", "end. Next", "no dots"])
    assert.equal(xWeightedLength(text).urls, 0, text);

  assert.deepEqual(xWeightedLength("see https://example.com/a and example.org"), {
    weighted: 23 + 23 + "see  and ".length,
    urls: 2,
  });
});

it("X links weigh the same in text with many different top-level domains", () => {
  const domains = xTopLevelDomains.split(" ").filter((name) => /^[a-z]{2}$/u.test(name));

  for (const count of [20, 21, 60]) {
    const text = [...domains.slice(0, count).map((domain) => `a.${domain}`), "a.xn--p1ai"].join(
      " ",
    );

    assert.deepEqual(xWeightedLength(text), {
      weighted: 23 * (count + 1) + count,
      urls: count + 1,
    });
  }
});

it("X text weighs one joined emoji as two characters", () => {
  for (const emoji of ["🚀", "👨‍👩‍👧‍👦", "👍🏽", "🇩🇪", "7️⃣", "🏴\u{e0067}\u{e0062}\u{e007f}"])
    assert.equal(xWeightedLength(`ab${emoji}`).weighted, 4, emoji);

  assert.equal(isValidXText("👨‍👩‍👧‍👦".repeat(140)), true);
  assert.equal(isValidXText("👨‍👩‍👧‍👦".repeat(141)), false);
});

it("normalized records read each caller field in its original order", () => {
  const reads: string[] = [];

  const row: JsonObject = {
    parentId: "p",
    get actor() {
      reads.push("actor");

      return "a";
    },
    get id() {
      reads.push("id");

      return "1";
    },
    created: { time: 0 },
    custom: true,
  };

  const comment = normalizeComment(row);

  assert.deepEqual(reads, ["actor", "id", "id", "actor"]);
  assert.deepEqual(Object.keys(comment), [
    "actor",
    "created",
    "custom",
    "id",
    "authorId",
    "createdAt",
    "parentId",
    "native",
  ]);
  assert.equal(comment.createdAt, "1970-01-01T00:00:00.000Z");
});
