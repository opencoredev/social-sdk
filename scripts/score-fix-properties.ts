import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

const testsDir = "packages/social-sdk/tests";

const srcDir = "packages/social-sdk/src";

const decoder = new TextDecoder();

function git(args: readonly string[], input?: string) {
  const result = Bun.spawnSync(["git", ...args], {
    cwd: root,
    stdin: input === undefined ? "ignore" : new TextEncoder().encode(input),
    stdout: "pipe",
    stderr: "pipe",
  });

  return {
    code: result.exitCode,
    out: decoder.decode(result.stdout) + decoder.decode(result.stderr),
  };
}

function runTest(file: string) {
  const result = Bun.spawnSync(["bun", "test", "--timeout", "30000", file], {
    cwd: resolve(root, "packages/social-sdk"),
    stdout: "pipe",
    stderr: "pipe",
    timeout: 120_000,
  });

  if (result.exitCode === null || result.exitedDueToTimeout === true) {
    console.error(`timed out or killed: bun test ${file}`);
    process.exit(4);
  }

  const out = decoder.decode(result.stdout) + decoder.decode(result.stderr);
  const count = (pattern: RegExp) => Number(pattern.exec(out)?.[1] ?? "0");

  return {
    exitCode: result.exitCode,
    passed: count(/^\s*(\d+) pass/m),
    failed: count(/^\s*(\d+) fail/m),
    errors:
      count(/^\s*(\d+) errors?/m) +
      (result.exitCode !== 0 && count(/^\s*(\d+) fail/m) === 0 ? 1 : 0),
  };
}

function changedLines(patch: string, sign: "+" | "-"): Set<string> {
  const lines = new Set<string>();

  for (const line of patch.split("\n")) {
    if (line.startsWith(sign + sign + sign)) continue;

    if (line.startsWith(sign)) lines.add(line.slice(1).trim());
  }

  return lines;
}

function patchPaths(patch: string): string[] {
  return [...patch.matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].flatMap((match) => [
    match[1] ?? "",
    match[2] ?? "",
  ]);
}

if (git(["diff", "--quiet", "HEAD", "--", srcDir]).code !== 0) {
  console.error("refusing to score: packages/social-sdk/src has uncommitted changes");
  process.exit(2);
}

const eligible = new Map<string, string>();

for (const line of git(["log", "--grep", "^fix", "--format=%H %s"]).out.split("\n")) {
  const sha = line.slice(0, 40);

  if (sha.length !== 40) continue;

  if (git(["diff", "--quiet", sha + "^", sha, "--", srcDir]).code === 0) continue;
  eligible.set(sha.slice(0, 7), line.slice(41));
}

const files = readdirSync(resolve(root, testsDir)).filter((name) =>
  /^fix-[0-9a-f]{7}-.*\.test\.ts$/.test(name),
);

let covered = 0;

const rows: string[] = [];

for (const name of files.toSorted()) {
  const short = name.slice(4, 11);
  const file = testsDir + "/" + name;
  const subject = eligible.get(short);

  if (subject === undefined) {
    rows.push(`SKIP ${short} not an eligible fix commit`);
    continue;
  }

  const source = readFileSync(resolve(root, file), "utf8");

  if (!/from "\.\/property\.js"/.test(source) || !/\bcheck\(/.test(source)) {
    rows.push(`SKIP ${short} ${name} has no property check`);
    continue;
  }

  const head = runTest(resolve(root, file));

  if (head.exitCode !== 0 || head.failed > 0 || head.errors > 0 || head.passed === 0) {
    rows.push(`FAIL ${short} does not pass on HEAD (${JSON.stringify(head)})`);
    continue;
  }

  const fix = git(["diff", short + "^", short, "--", srcDir]).out;
  const curatedPath = resolve(root, testsDir, "fix-reverts", short + ".patch");
  let revert = "";
  let reverse = true;

  if (existsSync(curatedPath)) {
    revert = readFileSync(curatedPath, "utf8");
    reverse = false;
    const restored = changedLines(fix, "-");
    const removed = changedLines(fix, "+");
    const outside = patchPaths(revert).filter((path) => !path.startsWith(srcDir + "/"));

    const foreignAdds = [...changedLines(revert, "+")].filter(
      (line) => line !== "" && !restored.has(line),
    );

    const foreignRemovals = [...changedLines(revert, "-")].filter(
      (line) => line !== "" && !removed.has(line),
    );

    if (outside.length > 0 || foreignAdds.length > 0 || foreignRemovals.length > 0) {
      rows.push(
        `FAIL ${short} curated revert is not a subset of the fix (${JSON.stringify({ outside, foreignAdds, foreignRemovals }).slice(0, 400)})`,
      );
      continue;
    }
  } else {
    revert = fix;
  }

  const applyArgs = reverse ? ["apply", "-R", "-"] : ["apply", "-"];
  const applied = git(applyArgs, revert);

  if (applied.code !== 0) {
    rows.push(`FAIL ${short} revert does not apply: ${applied.out.split("\n")[0] ?? ""}`);
    continue;
  }

  let reverted;

  try {
    reverted = runTest(resolve(root, file));
  } finally {
    const undo = git(reverse ? ["apply", "-"] : ["apply", "-R", "-"], revert);

    if (undo.code !== 0 || git(["diff", "--quiet", "HEAD", "--", srcDir]).code !== 0) {
      console.error("could not restore src after reverting " + short + ": " + undo.out);
      process.exit(3);
    }
  }

  if (reverted.exitCode !== 0 && reverted.failed > 0 && reverted.errors === 0) {
    covered += 1;
    rows.push(`PASS ${short} ${subject}`);
  } else {
    rows.push(
      `FAIL ${short} still passes or crashes with the fix reverted (${JSON.stringify(reverted)})`,
    );
  }
}

if (eligible.size === 0) {
  console.error("no eligible fix commits found; git log failed or history is shallow");
  process.exit(5);
}

for (const row of rows) console.log(row);

console.log(`eligible=${String(eligible.size)}`);

console.log(`covered=${String(covered)}`);
