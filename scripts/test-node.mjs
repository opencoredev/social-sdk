// Runs the Node test suite in four processes, or in N with --shards=N. Each process loads its share of the test files once
// instead of starting a fresh tsx process per file, so modules are transpiled once per process, not
// once per file. Output is printed per shard after it finishes, and the exit code fails if any shard
// fails, runs no tests, or has a test file that threw while loading.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [first = "", ...rest] = process.argv.slice(2);

const requested = /^--shards=([1-9])$/u.exec(first)?.[1];

const shards = Number(requested ?? 4);

const files = requested === undefined ? process.argv.slice(2) : rest;

if (files.length === 0) {
  console.error("usage: node scripts/test-node.mjs <test files>");
  process.exit(2);
}

const missing = files.filter((file) => !existsSync(file));

if (missing.length > 0) {
  console.error(`test files not found: ${missing.join(", ")}`);
  process.exit(2);
}

const guard = fileURLToPath(new URL("test-node-guard.mjs", import.meta.url));

const children = [];

const runs = Array.from({ length: shards }, (_, index) =>
  files.filter((_file, position) => position % shards === index),
)
  .filter((shardFiles) => shardFiles.length > 0)
  .map((shardFiles) => {
    const child = spawn(
      process.execPath,
      [
        "--experimental-sqlite",
        "--import",
        "tsx",
        "--import",
        guard,
        "--test",
        "--experimental-test-isolation=none",
        ...shardFiles,
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, SOCIAL_SDK_TEST_FILES: JSON.stringify(shardFiles) },
      },
    );

    children.push(child);

    let output = "";
    child.stdout.on("data", (chunk) => (output += String(chunk)));
    child.stderr.on("data", (chunk) => (output += String(chunk)));

    return new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve({ code: code ?? (signal ? 1 : 0), output }));
    });
  });

for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    for (const child of children) child.kill(signal);
    process.exit(1);
  });

for (const [index, run] of runs.entries()) {
  const { code, output } = await run;

  process.stdout.write(`\n# shard ${index + 1}/${runs.length}\n${output}`);

  const tests = Number(/^(?:#|ℹ) tests (\d+)$/mu.exec(output)?.[1] ?? 0);

  if (code !== 0 || tests === 0) process.exitCode = 1;
}
