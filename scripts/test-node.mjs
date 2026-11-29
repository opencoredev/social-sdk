// Runs the Node test suite in four processes. Each process loads its share of the test files once
// instead of starting a fresh tsx process per file, so modules are transpiled four times, not once
// per file. Output is printed per shard after it finishes, and the exit code fails if any shard fails.
import { spawn } from "node:child_process";

const shards = 4;

const files = process.argv.slice(2);

if (files.length === 0) {
  console.error("usage: node scripts/test-node.mjs <test files>");
  process.exit(2);
}

const children = [];

const runs = Array.from({ length: shards }, (_, index) => {
  const child = spawn(
    process.execPath,
    [
      "--experimental-sqlite",
      "--import",
      "tsx",
      "--test",
      "--experimental-test-isolation=none",
      `--test-shard=${index + 1}/${shards}`,
      ...files,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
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

let exitCode = 0;

for (const [index, run] of runs.entries()) {
  const { code, output } = await run;

  process.stdout.write(`\n# shard ${index + 1}/${shards}\n${output}`);

  if (code !== 0) exitCode = 1;
}

process.exit(exitCode);
