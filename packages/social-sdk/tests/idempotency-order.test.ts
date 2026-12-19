import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint, stableSerialize } from "../src/index.js";

test("distinct Unicode keys that collate equally have a stable order", async () => {
  const composed = "é";
  const decomposed = "e\u0301";
  const first = { labels: { [composed]: 0, [decomposed]: 1 } };
  const reversed = { labels: { [decomposed]: 1, [composed]: 0 } };

  assert.equal(stableSerialize(first), stableSerialize(reversed));
  assert.equal(await fingerprint(first), await fingerprint(reversed));
  assert.notEqual(await fingerprint(first), await fingerprint({ labels: { [composed]: 0 } }));
});
