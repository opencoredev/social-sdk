import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createSocial, type DeliveryRef, type Platform } from "../src/core/index.js";
import { mockBackend } from "../src/testing/index.js";
import { check, constantFrom, integer, map, string, type Random } from "./property.js";

const platforms: readonly [Platform, ...Platform[]] = ["x", "bluesky", "linkedin"];

const malformed = (random: Random) => {
  const wrongKind = constantFrom(true, false)(random);

  return {
    kind: wrongKind
      ? constantFrom("platform-post", "comment", "connected-account", "Delivery", "")(random)
      : "delivery",
    version: wrongKind
      ? constantFrom(1, 2)(random)
      : constantFrom(0, 2, 3, -1, 1.5, integer(4, 99)(random))(random),
    backend: "default",
    platform: constantFrom(...platforms)(random),
    accountId: "mock-account-1",
    deliveryId: map(string("abcdef0123456789", 1, 16), (id) => "delivery-" + id)(random),
  };
};

describe("getDelivery reference validation", () => {
  it("rejects any reference that is not a version 1 delivery before dispatch", async () => {
    const backend = mockBackend();
    let authorizationCalls = 0;

    const social = createSocial({
      backend,
      authorization: {
        authorizeTargets: async ({ accounts }) => {
          authorizationCalls++;

          return accounts.map((account) => ({ account, allowed: true }));
        },
      },
    });

    await check(malformed, async (fields) => {
      const ref: DeliveryRef = {
        kind: "delivery",
        version: 1,
        backend: fields.backend,
        platform: fields.platform,
        accountId: fields.accountId,
        deliveryId: fields.deliveryId,
      };

      Object.defineProperty(ref, "kind", { value: fields.kind });
      Object.defineProperty(ref, "version", { value: fields.version });

      await assert.rejects(social.posts.getDelivery(ref), {
        code: "invalid_input",
        operation: "posts.getDelivery",
      });
    });

    assert.equal(authorizationCalls, 0);
    assert.equal(backend.testing.history().length, 0);
  });
});
