import { it } from "node:test";
import assert from "node:assert/strict";
import {
  SocialError,
  type AdapterOperationContext,
  type RawProviderResponse,
} from "../src/index.js";
import { buffer } from "../src/cloud/buffer.js";
import { postfast } from "../src/cloud/postfast.js";
import { postForMe } from "../src/cloud/post-for-me.js";
import { postiz } from "../src/cloud/postiz.js";
import { zernioNative } from "../src/cloud/zernio-native.js";
import { array, boolean, check, constantFrom, map, string, type Gen } from "./property.js";

type Fetch = typeof globalThis.fetch;

type RawSend = (fetch: Fetch, query: Record<string, string>) => Promise<RawProviderResponse>;

const operationContext: AdapterOperationContext = {
  backendInstance: "default",
  correlationId: "fix-19b5727",
  retryBudget: { maxAttempts: 1, maxElapsedMs: 5_000 },
};

function nativeOf<T>(adapter: { readonly native?: T }): T {
  assert.ok(adapter.native);

  return adapter.native;
}

const backends: readonly [RawSend, ...RawSend[]] = [
  (fetch, query) =>
    zernioNative({ apiKey: "zernio-key", fetch }).request(
      { method: "GET", path: "/probe", query },
      operationContext,
    ),
  (fetch, query) =>
    nativeOf(postForMe({ apiKey: "pfm-key", fetch })).request(
      { method: "GET", path: "/probe", query },
      operationContext,
    ),
  (fetch, query) =>
    nativeOf(postfast({ apiKey: "postfast-key", fetch })).request(
      { method: "GET", path: "/probe", query },
      operationContext,
    ),
  (fetch, query) =>
    nativeOf(postiz({ apiKey: "postiz-key", fetch })).request(
      { method: "GET", path: "/probe", query },
      operationContext,
    ),
  (fetch, query) =>
    nativeOf(buffer({ apiKey: "buffer-key", fetch })).request(
      { method: "GET", path: "/probe", query },
      operationContext,
    ),
];

const credentialName = map(
  array(boolean(), 12, 12),
  (upper) => (name: string) =>
    Array.from(name, (letter, index) =>
      upper[index] === true ? letter.toUpperCase() : letter,
    ).join(""),
);

const probe: Gen<{ send: RawSend; query: Record<string, string>; smuggled: string | undefined }> = (
  random,
) => {
  const benign = array(string("abcdefgh", 1, 6), 0, 4)(random).map((key) => "q_" + key);

  const smuggled = boolean()(random)
    ? credentialName(random)(constantFrom("access_token", "api_key", "apikey")(random))
    : undefined;

  const keys = smuggled === undefined ? benign : [...benign, smuggled];

  return {
    send: constantFrom(...backends)(random),
    query: Object.fromEntries(keys.map((key) => [key, string("xyz019", 1, 12)(random)])),
    smuggled,
  };
};

it("managed raw requests refuse credential query parameters in any letter case and forward the rest", async () => {
  await check(
    probe,
    async ({ send, query, smuggled }) => {
      const urls: URL[] = [];

      const fetch: Fetch = async (input, init) => {
        urls.push(new URL(new Request(input, init).url));

        return Response.json({ ok: true });
      };

      let refused: unknown;

      try {
        await send(fetch, query);
      } catch (error) {
        refused = error;
      }

      if (smuggled !== undefined) {
        assert.ok(refused instanceof SocialError, `${smuggled} was sent`);
        assert.equal(refused.code, "invalid_input");
        assert.equal(urls.length, 0);

        return;
      }

      assert.equal(refused, undefined);
      assert.equal(urls.length, 1);

      for (const [key, value] of Object.entries(query))
        assert.equal(urls[0]?.searchParams.get(key), value);
    },
    150,
  );
});
