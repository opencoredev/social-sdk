import { spawn, type ChildProcess } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { availableParallelism, constants, setPriority } from "node:os";
import { resolve } from "node:path";
import { isJsonValue } from "../packages/social-sdk/src/transport/json.js";
import type { JsonObject } from "../packages/social-sdk/src/core/types.js";
import { isJsonArray, isJsonObject } from "../packages/social-sdk/src/transport/validation.js";

const root = resolve(import.meta.dir, "..");

/**
 * One check. `after` names the steps whose output it reads. `slots` is about how many cores it
 * keeps busy; steps run side by side while their slots fit on the machine.
 */
type Step = {
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly after?: readonly string[];
  readonly slots?: number;
  /** Keeps full CPU priority: the longest chain, and tests with a time limit. Other steps yield. */
  readonly urgent?: boolean;
  /** The required CI job that already runs this check on the same commit, as a workflow line. */
  readonly otherJob?: { readonly workflow: string; readonly run: string };
  /** Accepts a non-zero exit after reading the output. */
  readonly accepts?: (output: string) => boolean;
};

// The CI runner has four cores. Two extra slots keep them busy while a step waits, and urgent steps
// keep their priority. More would only make the tests' own worker processes compete.
const capacity = Math.min(6, availableParallelism() + 2);

/** Whether other required CI jobs run part of the checks. See `selectedSteps`. */
const splitJobs = process.argv.includes("--split-jobs");

const running = new Set<ChildProcess>();

/** Runs one step and prints its output in one piece when it ends, so steps do not interleave. */
async function run(step: Step): Promise<void> {
  const { label, command, args, cwd = root } = step;
  const started = performance.now();

  // Own process group, so stopping a step also stops what it started.
  const child = spawn(command, [...args], {
    cwd,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });

  running.add(child);

  if (!step.urgent && child.pid !== undefined) {
    try {
      setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      // The step already ended, or this system does not allow it. Only speed depends on it.
    }
  }

  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => (output += String(chunk)));
  child.stderr.setEncoding("utf8").on("data", (chunk) => (output += String(chunk)));

  const code = await new Promise<number | null>((resolveCode, reject) => {
    child.once("error", reject);
    child.once("close", resolveCode);
  }).finally(() => running.delete(child));

  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  process.stdout.write(
    `\n[release-gate] ${label} (${seconds}s)\n$ ${command} ${args.join(" ")}\n${output}`,
  );

  if (code !== 0 && !step.accepts?.(output))
    throw new Error(`${label} failed with exit code ${String(code)}`);
}

function stopRunning(): void {
  for (const { pid } of running) {
    if (pid === undefined) continue;

    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      // The step ended on its own.
    }
  }
}

/** Runs every step, each after the steps it names, and stops at the first failure. */
async function runAll(steps: readonly Step[]): Promise<void> {
  const labels = new Set(steps.map(({ label }) => label));

  for (const { label, after = [] } of steps)
    for (const name of after)
      if (!labels.has(name)) throw new Error(`${label} waits for an unknown step: ${name}`);

  const started = new Set<string>();
  const done = new Set<string>();
  const active = new Map<string, Promise<string>>();
  let free = capacity;

  while (done.size < steps.length) {
    for (const step of steps) {
      const slots = Math.min(step.slots ?? 1, capacity);

      if (started.has(step.label) || slots > free) continue;

      if (!(step.after ?? []).every((name) => done.has(name))) continue;

      started.add(step.label);
      free -= slots;
      active.set(
        step.label,
        run(step).then(() => {
          free += slots;

          return step.label;
        }),
      );
    }

    if (active.size === 0) throw new Error("the remaining release checks wait for each other");

    const label = await Promise.race(active.values());
    active.delete(label);
    done.add(label);
  }
}

function onlyOwnerDeploymentWarning(output: string): boolean {
  const summary = output.match(/(\d+) errors? · (\d+) warnings?/);
  const warnings = output.match(/⚠/g)?.length ?? 0;

  const allowed =
    summary?.[1] === "0" &&
    summary?.[2] === "1" &&
    warnings === 1 &&
    /deployment\.site is not set/.test(output) &&
    !/Meta description|Orphan page|broken link/i.test(output);

  if (allowed)
    console.log("[release-gate] accepted the single owner-dependent deployment.site warning");

  return allowed;
}

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    stopRunning();
    process.exit(1);
  });

const exampleTests = (await readdir(resolve(root, "apps/example/tests")))
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => `apps/example/tests/${name}`);

const recipeTests = (await readdir(resolve(root, "examples/snippets")))
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => `examples/snippets/${name}`);

const exampleAndRecipeTests = ["--import", "tsx", "--test", ...exampleTests, ...recipeTests];

const sdk = resolve(root, "packages/social-sdk");

const docs = resolve(root, "apps/docs");

const example = resolve(root, "apps/example");

const lintJob = ".github/workflows/lint.yml";

// The slowest chains come first: a free slot goes to the first step that is ready. The docs and the
// SDK's own tests read the SDK source, so only consumers of the package wait for its build.
const steps: readonly Step[] = [
  {
    label: "docs strict typecheck",
    command: "bun",
    args: ["run", "check-types"],
    cwd: docs,
    urgent: true,
  },
  {
    label: "docs build",
    command: "bun",
    args: ["run", "build"],
    cwd: docs,
    // Both write the same generated files, and the typecheck covers one of them.
    after: ["docs strict typecheck"],
    urgent: true,
  },
  {
    label: "docs audit (owner deployment warning allowed)",
    command: "bun",
    args: ["run", "audit", "--verbose"],
    cwd: docs,
    after: ["docs build"],
    urgent: true,
    accepts: onlyOwnerDeploymentWarning,
  },
  { label: "SDK build", command: "bun", args: ["run", "build"], cwd: sdk, slots: 2 },
  {
    label: "Node tests",
    command: "bun",
    args: ["run", "test:node"],
    // Some SDK tests have a time limit, so in a full run neither SDK suite shares the machine.
    slots: splitJobs ? 2 : capacity,
  },
  {
    label: "Node example and OAuth recipe tests",
    command: "node",
    args: ["scripts/test-node.mjs", "--shards=1", ...exampleTests, ...recipeTests],
    after: ["SDK build"],
    slots: 2,
  },
  {
    label: "SDK Bun tests",
    command: "bun",
    args: ["run", "test"],
    cwd: sdk,
    slots: capacity,
    urgent: true,
    otherJob: {
      workflow: ".github/workflows/ci.yml",
      run: "bun run --cwd packages/social-sdk test",
    },
  },
  {
    label: "example Bun tests",
    command: "bun",
    args: ["run", "test"],
    cwd: example,
    after: ["SDK build"],
    urgent: true,
  },
  {
    label: "SDK typecheck",
    command: "bun",
    args: ["run", "check-types:tests"],
    cwd: sdk,
  },
  {
    label: "example typecheck",
    command: "bun",
    args: ["run", "check-types:tests"],
    cwd: example,
    after: ["SDK build"],
  },
  {
    label: "example build",
    command: "bun",
    args: ["run", "build"],
    cwd: example,
    after: ["SDK build"],
  },
  { label: "docs tests", command: "bun", args: ["run", "test"], cwd: docs },
  {
    label: "recipes and OAuth snippet typechecks",
    command: "bun",
    args: ["run", "recipes:check"],
    after: ["SDK build"],
  },
  {
    label: "OAuth snippet typecheck",
    command: "tsc",
    args: ["-p", "examples/tsconfig.oauth.json"],
    after: ["SDK build"],
  },
  {
    label: "lint",
    command: "bun",
    args: ["run", "lint"],
    slots: 2,
    otherJob: { workflow: lintJob, run: "bun run lint" },
  },
  {
    label: "format check",
    command: "bun",
    args: ["run", "format:check"],
    slots: 2,
    otherJob: { workflow: lintJob, run: "bun run format:check" },
  },
  {
    label: "Anti-slop bundle sync",
    command: "bun",
    args: ["scripts/check-anti-slop-bundle.ts"],
    otherJob: { workflow: lintJob, run: "bun scripts/check-anti-slop-bundle.ts" },
  },
  {
    label: "growth snapshot script tests",
    command: "node",
    args: ["--import", "tsx", "--test", "scripts/growth-snapshot.test.ts"],
  },
  {
    label: "deterministic operations snippets",
    command: "bun",
    args: ["examples/snippets/operations-reads.ts"],
    after: ["SDK build"],
  },
  {
    label: "deterministic analytics snippet",
    command: "bun",
    args: ["examples/snippets/operations-analytics.ts"],
    after: ["SDK build"],
  },
  {
    label: "backend setup snippet",
    command: "bun",
    args: ["examples/snippets/backend-quickstarts.ts"],
    after: ["SDK build"],
  },
  {
    label: "capability manifest and implementation conformance",
    command: "bun",
    args: ["scripts/generate-capabilities.ts", "--check"],
    after: ["SDK build"],
  },
  {
    label: "try-social-sdk example pins the package version",
    command: "bun",
    args: ["scripts/check-example-version.ts"],
  },
  {
    label: "package tarball and consumers",
    command: "bun",
    args: ["run", "pack:check"],
    after: ["SDK build"],
  },
  {
    label: "docs strict validation",
    command: "bun",
    args: ["run", "validate"],
    cwd: docs,
  },
  {
    label: "docs production asset measurement",
    command: "bun",
    args: ["scripts/benchmark-docs.ts"],
    after: ["docs build"],
  },
  {
    label: "rebrand source and built checks",
    command: "bun",
    args: ["run", "rebrand:check"],
    after: ["SDK build", "docs build", "example build"],
  },
];

/**
 * Every workspace build, typecheck and test script must be a step, so a new package cannot be
 * missed. A package's build compiles its source with the same tsconfig that `check-types` starts
 * with and fails on the same errors, so next to a build, `check-types:tests` covers the rest.
 */
async function requireWorkspaceScripts(): Promise<void> {
  for (const parent of ["apps", "packages"])
    for (const name of await readdir(resolve(root, parent))) {
      const cwd = resolve(root, parent, name);
      const manifest: unknown = JSON.parse(await readFile(resolve(cwd, "package.json"), "utf8"));
      const scripts = isJsonValue(manifest) && isJsonObject(manifest) ? manifest["scripts"] : {};

      const runs = (script: string) =>
        steps.some((step) => step.cwd === cwd && step.args.join(" ") === `run ${script}`);

      for (const script of ["build", "check-types", "test"])
        if (
          isJsonObject(scripts) &&
          script in scripts &&
          !runs(script) &&
          !(script === "check-types" && runs("build") && runs("check-types:tests"))
        )
          throw new Error(`${parent}/${name} has a ${script} script that no release check runs`);
    }
}

/** Settings that can skip a check, ignore its failure or run it somewhere else. */
const loosening = ["if", "continue-on-error", "needs", "defaults", "working-directory"];

/** Whether a job in `workflow` runs `command` with none of the `loosening` settings. */
async function alwaysRuns(workflow: string, command: string): Promise<boolean> {
  const parsed: unknown = Bun.YAML.parse(await readFile(resolve(root, workflow), "utf8"));
  const jobs = isJsonValue(parsed) && isJsonObject(parsed) ? parsed["jobs"] : undefined;
  const binding = (part: JsonObject) => !loosening.some((setting) => setting in part);

  return (
    isJsonObject(jobs) &&
    Object.values(jobs).some(
      (job) =>
        isJsonObject(job) &&
        binding(job) &&
        isJsonArray(job["steps"]) &&
        job["steps"].some((step) => isJsonObject(step) && binding(step) && step["run"] === command),
    )
  );
}

/**
 * The steps for this run. CI passes --split-jobs to leave a check to the other required job that
 * runs it. That is refused when the job's workflow does not always run the check.
 */
async function selectedSteps(): Promise<readonly Step[]> {
  if (!splitJobs) return steps;

  const selected: Step[] = [];

  for (const step of steps) {
    if (step.otherJob === undefined) {
      selected.push(step);
      continue;
    }

    const { workflow, run: command } = step.otherJob;

    if (!(await alwaysRuns(workflow, command)))
      throw new Error(`${workflow} must always run "${command}" before this gate can leave it out`);

    console.log(`[release-gate] ${step.label} runs in ${workflow}`);
  }

  return selected;
}

const node22 = process.env["SOCIAL_NODE22_BIN"];

const additionalNode22: readonly Step[] = node22
  ? [
      {
        label: "additional Node22 example and recipe tests",
        command: node22,
        args: exampleAndRecipeTests,
        after: ["SDK build"],
        slots: 2,
      },
    ]
  : [];

// These two hold time and memory budgets, so nothing else runs beside them.
const benchmarks: readonly Step[] = [
  {
    label: "performance and bundle budgets",
    command: "bun",
    args: ["run", "benchmark"],
    slots: capacity,
  },
  {
    label: "media streaming benchmark and memory budget",
    command: "bun",
    args: ["run", "benchmark:media"],
    slots: capacity,
  },
];

try {
  await requireWorkspaceScripts();
  await run({
    label: "frozen dependency install",
    command: "bun",
    args: ["install", "--frozen-lockfile"],
  });
  await runAll([...(await selectedSteps()), ...additionalNode22]);
  await runAll(benchmarks);
  console.log("\n[release-gate] all deterministic release checks passed");
} catch (error) {
  stopRunning();
  console.error(`\n[release-gate] ${error instanceof Error ? error.message : String(error)}`);
  // Not process.exit(): that can cut off output still being written to a pipe.
  process.exitCode = 1;
}
