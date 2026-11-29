import { it } from "node:test";
import assert from "node:assert/strict";
import { connectedAccountRef, createSocial } from "../src/index.js";
import { zernio } from "../src/cloud/zernio.js";
import { array, boolean, check, type Gen } from "./property.js";

const account = connectedAccountRef({
  backend: "default",
  platform: "x",
  accountId: "victim-account",
});

const other = connectedAccountRef({
  backend: "default",
  platform: "x",
  accountId: "other-account",
});

interface Decision {
  readonly own: boolean;
  readonly allowed: boolean;
}

const decision: Gen<Decision> = (random) => ({
  own: boolean()(random),
  allowed: boolean()(random),
});

const policy: Gen<{ accountRead: Decision[]; analyticsRead: Decision[] }> = (random) => ({
  accountRead: array(decision, 0, 3)(random),
  analyticsRead: array(decision, 0, 3)(random),
});

function permits(decisions: readonly Decision[]): boolean | undefined {
  const own = decisions.filter((entry) => entry.own);

  return own.length === 0 ? undefined : own.every((entry) => entry.allowed);
}

it("analytics.read only stands in for analytics.account.read when the policy says nothing about the account", async () => {
  await check(policy, async ({ accountRead, analyticsRead }) => {
    let calls = 0;

    const social = createSocial({
      backend: zernio({
        apiKey: "test",
        fetch: async () => {
          calls++;

          return Response.json({});
        },
      }),
      authorization: {
        async authorizeTargets({ operation }) {
          const decisions = operation === "analytics.account.read" ? accountRead : analyticsRead;

          return decisions.map((entry) => ({
            account: entry.own ? account : other,
            allowed: entry.allowed,
          }));
        },
      },
    });

    const expected = permits(accountRead) ?? permits(analyticsRead) ?? false;

    let code: unknown;

    try {
      await social.analytics.getAccountMetrics(account);
    } catch (error) {
      code = error instanceof Error && "code" in error ? error.code : undefined;
    }

    assert.equal(code === "unauthorized", !expected);
    assert.equal(calls > 0, expected);
  });
});
