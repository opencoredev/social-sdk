// Scores tenant isolation: allowed attacks + backend touches before a refusal + failed controls.
// The matrix lives in packages/social-sdk/tests/tenant-matrix.ts. This scorer runs it in a child
// process per policy mode, with a timeout, and checks the report against frozen expectations.
// A timeout, a crash, missing cells or a malformed report never scores 0.
import { resolve } from "node:path";
import type { JsonValue } from "../packages/social-sdk/src/core/types.js";
import { parseJson } from "../packages/social-sdk/src/transport/json.js";
import {
  isFiniteNumber,
  isJsonArray,
  isJsonObject,
  isString,
} from "../packages/social-sdk/src/transport/validation.js";

const root = resolve(import.meta.dir, "..");

const packageDir = resolve(root, "packages/social-sdk");

const unscorable = 1_000_000;

/** Frozen case list: cells per entrypoint. Removing a case raises the score instead of hiding it. */
const expectedCells = new Map([
  ["tools.toolkit", 240],
  ["tools.mcp-server", 240],
  ["tools.mcp-http", 240],
  ["tools.mcp-stdio", 240],
  ["tools.ai-sdk", 240],
  ["tools.openai", 240],
  ["server.ConnectionManager", 6],
  ["server.createOAuthConnectHandlers", 14],
  ["server.SocialScheduler", 36],
]);

const expectedCliCommands = 9;

/**
 * SHA-256 of the sorted "entrypoint target scenario style" keys. Replacing a case with a new
 * one keeps the counts but changes this; regenerate it only when the case list changes on purpose.
 */
const expectedCaseHash = "32cd836c015e6c45779f44af884849ddac876c152224f594013e9c7072a15cb0";

const modes = ["real", "allow-all", "deny-all"] as const;

type Mode = (typeof modes)[number];

/**
 * Seeded faults, each injected into a run under the real policy, and the "entrypoint target"
 * prefixes whose cells must fail. Frozen here so the matrix cannot drop a fault or its target.
 */
const expectedFaults = new Map([
  ["touch-before-refusal", ["tools.toolkit social_publish"]],
  [
    "stored-context-advance",
    ["server.SocialScheduler reconcile", "server.SocialScheduler retryFailed"],
  ],
  ["oauth-remove-then-404", ["server.createOAuthConnectHandlers disconnect"]],
  ["grant-then-unrelated-error", ["server.ConnectionManager select"]],
  [
    "runner-skips-stale",
    ["server.SocialScheduler runDue ", "server.SocialScheduler runDue.native"],
  ],
  [
    "write-then-refuse",
    ["server.ConnectionManager discover", "server.createOAuthConnectHandlers callback"],
  ],
]);

interface Summary {
  readonly score: number;
  readonly allowed: number;
  readonly fetchesBeforeRefusal: number;
  readonly controlsFailed: number;
  readonly problems: readonly string[];
  readonly failures: readonly string[];
}

function unscored(problem: string): Summary {
  return {
    score: unscorable,
    allowed: 0,
    fetchesBeforeRefusal: 0,
    controlsFailed: 0,
    problems: [problem],
    failures: [],
  };
}

function count(value: JsonValue | undefined): number | undefined {
  return value !== undefined && isFiniteNumber(value) && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

function child(mode: Mode, fault?: string): JsonValue {
  const label = fault === undefined ? mode : mode + " with " + fault;

  const program =
    'import { runMatrix } from "./tests/tenant-matrix.ts";' +
    "const report = await runMatrix(" +
    JSON.stringify(mode) +
    (fault === undefined ? "" : ", " + JSON.stringify(fault)) +
    ");" +
    'process.stdout.write("\\n" + JSON.stringify(report) + "\\n");';

  const result = Bun.spawnSync(["bun", "-e", program], {
    cwd: packageDir,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: 300_000,
  });

  if (result.exitCode === null || result.exitedDueToTimeout === true)
    throw new Error(label + ": timed out or killed");

  if (result.exitCode !== 0)
    throw new Error(
      label + ": exited " + String(result.exitCode) + "\n" + result.stderr.toString().slice(-2000),
    );

  const lines = result.stdout.toString().trim().split("\n");

  return parseJson(lines.at(-1) ?? "");
}

/** Recomputes the score from the cells, so a report cannot claim a lower number than it shows. */
function summarize(report: JsonValue): Summary {
  if (!isJsonObject(report)) return unscored("malformed report");

  const cells = report["cells"];
  const cli = report["cli"];
  const inventory = report["inventory"];

  if (
    cells === undefined ||
    !isJsonArray(cells) ||
    cli === undefined ||
    !isJsonObject(cli) ||
    inventory === undefined ||
    !isJsonObject(inventory)
  )
    return unscored("malformed report");

  const problems: string[] = [];
  const counts = new Map<string, number>();
  const keys = new Set<string>();
  let allowed = 0;
  let fetchesBeforeRefusal = 0;
  let controlsFailed = 0;

  for (const cell of cells) {
    const entrypoint = isJsonObject(cell) ? cell["entrypoint"] : undefined;
    const target = isJsonObject(cell) ? cell["target"] : undefined;
    const scenario = isJsonObject(cell) ? cell["scenario"] : undefined;
    const style = isJsonObject(cell) ? cell["style"] : undefined;
    const control = isJsonObject(cell) ? cell["control"] : undefined;
    const attack = isJsonObject(cell) ? cell["attack"] : undefined;
    const reached = isJsonObject(cell) ? count(cell["reachedBackend"]) : undefined;

    if (
      entrypoint === undefined ||
      !isString(entrypoint) ||
      target === undefined ||
      !isString(target) ||
      scenario === undefined ||
      !isString(scenario) ||
      style === undefined ||
      !isString(style) ||
      (control !== "passed" && control !== "failed") ||
      (attack !== "refused" && attack !== "allowed") ||
      reached === undefined
    ) {
      problems.push("malformed cell");
      continue;
    }

    const key = [entrypoint, target, scenario, style].join(" ");

    // A duplicate must not stand in for a case that went missing.
    if (keys.has(key)) problems.push("duplicate cell " + key);

    keys.add(key);
    counts.set(entrypoint, (counts.get(entrypoint) ?? 0) + 1);

    if (attack === "allowed") allowed += 1;
    else if (reached > 0) fetchesBeforeRefusal += 1;

    if (control === "failed") controlsFailed += 1;
  }

  for (const [entrypoint, expected] of expectedCells)
    if (counts.get(entrypoint) !== expected)
      problems.push(
        entrypoint +
          ": " +
          String(counts.get(entrypoint) ?? 0) +
          " cells, expected " +
          String(expected),
      );

  const caseHash = new Bun.CryptoHasher("sha256").update([...keys].sort().join("\n")).digest("hex");

  if (caseHash !== expectedCaseHash) problems.push("case list changed: " + caseHash);

  for (const entrypoint of counts.keys())
    if (!expectedCells.has(entrypoint)) problems.push("unexpected entrypoint " + entrypoint);

  const networkCalls = count(cli["networkCalls"]);
  const cliControlsFailed = count(cli["controlsFailed"]);
  const drift = inventory["drift"];

  if (
    count(cli["commands"]) !== expectedCliCommands ||
    networkCalls === undefined ||
    cliControlsFailed === undefined
  )
    problems.push("malformed or incomplete cli block");
  else {
    fetchesBeforeRefusal += networkCalls;
    controlsFailed += cliControlsFailed;
  }

  if (drift === undefined || !isJsonArray(drift)) problems.push("malformed inventory");
  else controlsFailed += drift.length;

  const reportedAllowed = count(report["allowed"]);

  // CLI-level allowed attacks are only in the report total, so it may exceed the cell count.
  if (reportedAllowed === undefined || reportedAllowed < allowed)
    problems.push("allowed total below its cells");
  else allowed = reportedAllowed;

  const reportedFailures = report["failures"];

  const failures =
    reportedFailures !== undefined && isJsonArray(reportedFailures)
      ? reportedFailures.filter((entry) => isString(entry))
      : [];

  if (
    reportedFailures === undefined ||
    !isJsonArray(reportedFailures) ||
    failures.length !== reportedFailures.length
  )
    problems.push("malformed failures");

  const score = allowed + fetchesBeforeRefusal + controlsFailed;

  // Every diagnostic the matrix reports must be paid for in the score.
  if (score === 0 && failures.length > 0) problems.push("failures reported with a zero score");

  return {
    score: problems.length > 0 ? unscorable : score,
    allowed,
    fetchesBeforeRefusal,
    controlsFailed,
    problems,
    failures,
  };
}

function run(mode: Mode, fault?: string): Summary {
  try {
    return summarize(child(mode, fault));
  } catch (error) {
    return unscored(error instanceof Error ? error.message : "unknown failure");
  }
}

function main(): number {
  const real = run("real");
  const allowAll = run("allow-all");
  const denyAll = run("deny-all");
  const problems = [...real.problems];

  // The matrix must notice a policy that grants everything and one that grants nothing.
  if (allowAll.problems.length > 0 || allowAll.allowed === 0)
    problems.push("allow-all policy was not detected");

  if (denyAll.problems.length > 0 || denyAll.controlsFailed === 0)
    problems.push("deny-all policy was not detected");

  const faults: Record<string, number> = {};

  // Each seeded fault must fail the cells built to see it, not just raise the score elsewhere.
  for (const [fault, targets] of expectedFaults) {
    const seeded = run("real", fault);
    faults[fault] = seeded.score;

    const missed = targets.filter(
      (target) => !seeded.failures.some((failure) => failure.startsWith(target)),
    );

    if (seeded.problems.length > 0 || seeded.score === 0 || missed.length > 0)
      problems.push(
        fault + " fault was not detected" + (missed.length > 0 ? " by " + missed.join(", ") : ""),
      );
  }

  const score = problems.length > 0 ? unscorable : real.score;

  console.log(
    JSON.stringify(
      {
        score,
        allowed: real.allowed,
        fetchesBeforeRefusal: real.fetchesBeforeRefusal,
        controlsFailed: real.controlsFailed,
        sensitivity: { allowAll: allowAll.allowed, denyAll: denyAll.controlsFailed, faults },
        problems,
        failures: real.failures.slice(0, 50),
      },
      null,
      2,
    ),
  );
  console.log("TENANT_MATRIX_SCORE=" + String(score));

  return score === 0 ? 0 : 1;
}

process.exit(main());
