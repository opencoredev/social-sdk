import { it } from "node:test";
import assert from "node:assert/strict";
import { MemoryPinterestWorkflowStore } from "../src/platforms/pinterest.js";
import { array, check, constantFrom, integer, type Gen } from "./property.js";

type Step =
  | { readonly kind: "create" }
  | { readonly kind: "settle"; readonly pick: number; readonly outcome: "failed" | "published" }
  | { readonly kind: "advance"; readonly ms: number };

const step: Gen<Step> = (random) => {
  const kind = constantFrom<Step["kind"]>("create", "create", "settle", "advance")(random);

  if (kind === "create") return { kind };

  if (kind === "settle")
    return {
      kind,
      pick: integer(0, 50)(random),
      outcome: constantFrom<"failed" | "published">("failed", "published")(random),
    };

  return { kind, ms: integer(0, 400)(random) };
};

const history: Gen<{ maxWorkflows: number; retentionMs: number; steps: Step[] }> = (random) => ({
  maxWorkflows: integer(1, 5)(random),
  retentionMs: integer(0, 600)(random),
  steps: array(step, 1, 30)(random),
});

it("the in-memory Pinterest workflow store holds at most maxWorkflows rows and drops settled rows after retentionMs", async () => {
  await check(history, async ({ maxWorkflows, retentionMs, steps }) => {
    let clock = 0;

    const store = new MemoryPinterestWorkflowStore({ maxWorkflows, retentionMs, now: () => clock });

    const live = new Map<string, number | undefined>();

    const created: string[] = [];

    const expire = () => {
      for (const [id, settledAt] of live)
        if (settledAt !== undefined && clock - settledAt >= retentionMs) live.delete(id);
    };

    for (const entry of steps) {
      if (entry.kind === "advance") {
        clock += entry.ms;
        continue;
      }

      if (entry.kind === "settle") {
        const ids = [...live.keys()];
        const id = ids[entry.pick % Math.max(ids.length, 1)];

        if (id === undefined) continue;

        await store.update(
          id,
          entry.outcome === "failed"
            ? { stage: "failed" }
            : { stage: "published", pinId: "9876543210" },
        );
        live.set(id, live.get(id) ?? clock);
        continue;
      }

      expire();

      const full = live.size >= maxWorkflows;

      let row;

      try {
        row = await store.create({
          backend: "default",
          accountId: "1234567890",
          mediaId: String(created.length),
          pin: { board_id: "1" },
          stage: "processing",
        });
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("full")) throw error;
      }

      assert.equal(
        row === undefined,
        full,
        `create with ${String(live.size)} of ${String(maxWorkflows)} rows held`,
      );

      if (row === undefined) continue;

      live.set(row.id, undefined);
      created.push(row.id);
    }

    for (const id of created) {
      expire();
      assert.equal((await store.get(id)) !== undefined, live.has(id), id);
    }
  });
});
