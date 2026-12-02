import { it } from "node:test";
import assert from "node:assert/strict";
import { faults, faultTargets, runMatrix } from "./tenant-matrix.js";

it("no tenant reaches another tenant's account through any server, MCP or AI entrypoint", async () => {
  const report = await runMatrix();

  assert.deepEqual(report.inventory.drift, []);
  assert.deepEqual(report.failures, []);
  assert.equal(report.score, 0);
  assert.equal(report.cells.length, 1496);
});

it("notices a policy that allows every account and one that allows none", async () => {
  const allowAll = await runMatrix("allow-all");
  const denyAll = await runMatrix("deny-all");

  assert.ok(allowAll.allowed > 0);
  assert.ok(denyAll.controlsFailed > 0);
});

it("fails the cells each seeded fault is aimed at", async () => {
  for (const injected of faults) {
    const report = await runMatrix("real", injected);

    for (const target of faultTargets[injected])
      assert.ok(
        report.failures.some((failure) => failure.startsWith(target)),
        injected + " was not caught by " + target,
      );
  }
});
