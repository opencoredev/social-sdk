import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHttp, HttpError } from "../src/transport/http.js";
import { check, constantFrom, string, type Random } from "./property.js";

const methods = constantFrom<"POST" | "PUT" | "PATCH">("POST", "PUT", "PATCH");

const redirects = constantFrom(301, 302, 303, 307, 308);

const segment = string("abcdefghijklmnopqrstuvwxyz0123456789-", 1, 12);

function request(random: Random) {
  return {
    method: methods(random),
    status: redirects(random),
    path: segment(random) + "/" + segment(random),
    body: JSON.stringify({ text: segment(random) }),
  };
}

describe("fix 90f0e59: the HTTP transport uses manual redirect mode", () => {
  it("sends redirect: manual and rejects every redirect as a dispatched network failure", async () => {
    await check(request, async ({ method, status, path, body }) => {
      const modes: Array<RequestRedirect | undefined> = [];

      const http = createHttp({
        fetch: async (_input, init) => {
          modes.push(init?.redirect);

          return new Response(null, {
            status,
            headers: { location: "https://elsewhere.example.test/" },
          });
        },
      });

      await assert.rejects(
        http({ url: new URL(`https://api.example.test/${path}`), method, body }),
        (error: unknown): error is HttpError =>
          error instanceof HttpError && error.kind === "network" && error.dispatched,
      );
      assert.deepEqual(modes, ["manual"]);
    });
  });
});
