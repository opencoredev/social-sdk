import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

const testsDir = "packages/social-sdk/tests";

const srcDir = "packages/social-sdk/src";

const failureMarker = "AssertionError: property failed on run";

const decoder = new TextDecoder();

function git(cwd: string, args: readonly string[], input?: string) {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    stdin: input === undefined ? "ignore" : new TextEncoder().encode(input),
    stdout: "pipe",
    stderr: "pipe",
    timeout: 60_000,
  });

  if (result.exitCode === null || result.exitedDueToTimeout === true) {
    throw new Error(`timed out or killed: git ${args.join(" ")}`);
  }

  return {
    code: result.exitCode,
    out: decoder.decode(result.stdout) + decoder.decode(result.stderr),
  };
}

function runTest(checkout: string, name: string) {
  const result = Bun.spawnSync(
    ["bun", "test", "--timeout", "30000", join(checkout, testsDir, name)],
    {
      cwd: join(checkout, "packages/social-sdk"),
      stdout: "pipe",
      stderr: "pipe",
      timeout: 120_000,
    },
  );

  if (result.exitCode === null || result.exitedDueToTimeout === true) {
    throw new Error(`timed out or killed: bun test ${name}`);
  }

  const out = decoder.decode(result.stdout) + decoder.decode(result.stderr);
  const count = (pattern: RegExp) => Number(pattern.exec(out)?.[1] ?? "0");
  let segment: string[] = [];
  let failures = 0;
  let unexplained = 0;

  for (const line of out.split("\n")) {
    if (!/^\((pass|fail|skip|todo)\) /.test(line)) {
      segment.push(line);
      continue;
    }

    if (line.startsWith("(fail)")) {
      failures += 1;

      if (!segment.some((previous) => previous.startsWith(failureMarker))) unexplained += 1;
    }

    segment = [];
  }

  return {
    exitCode: result.exitCode,
    passed: count(/^\s*(\d+) pass/m),
    failed: count(/^\s*(\d+) fail/m),
    errors: count(/^\s*(\d+) errors?/m),
    propertyFailure: failures > 0 && unexplained === 0,
  };
}

function changesByFile(patch: string) {
  const files = new Map<string, { added: string[]; removed: string[] }>();
  let current: { added: string[]; removed: string[] } | undefined;

  for (const line of patch.split("\n")) {
    const header = /^diff --git a\/\S+ b\/(\S+)$/.exec(line);

    if (header !== null) {
      const path = header[1] ?? "";

      current = files.get(path) ?? { added: [], removed: [] };
      files.set(path, current);
      continue;
    }

    if (current === undefined || line.startsWith("+++") || line.startsWith("---")) continue;

    const text = line.slice(1).trim();

    if (text === "") continue;

    if (line.startsWith("+")) current.added.push(text);
    else if (line.startsWith("-")) current.removed.push(text);
  }

  return files;
}

function excess(lines: readonly string[], allowed: readonly string[]): string[] {
  const remaining = new Map<string, number>();

  for (const line of allowed) remaining.set(line, (remaining.get(line) ?? 0) + 1);

  const extra: string[] = [];

  for (const line of lines) {
    const left = remaining.get(line) ?? 0;

    if (left === 0) extra.push(line);
    else remaining.set(line, left - 1);
  }

  return extra;
}

function curatedProblems(curated: string, fix: string): string[] {
  const fixFiles = changesByFile(fix);
  const problems: string[] = [];

  for (const [path, change] of changesByFile(curated)) {
    if (!path.startsWith(srcDir + "/")) {
      problems.push(`${path} is outside ${srcDir}`);
      continue;
    }

    const original = fixFiles.get(path) ?? { added: [], removed: [] };

    for (const line of excess(change.added, original.removed))
      problems.push(`${path} adds a line the fix did not remove: ${line}`);

    for (const line of excess(change.removed, original.added))
      problems.push(`${path} removes a line the fix did not add: ${line}`);
  }

  return problems;
}

if (git(root, ["diff", "--quiet", "HEAD", "--", srcDir]).code !== 0) {
  console.error("refusing to score: packages/social-sdk/src has uncommitted changes");
  process.exit(2);
}

const eligible = new Map<string, string>();

for (const line of git(root, ["log", "--grep", "^fix", "--format=%H %s"]).out.split("\n")) {
  const sha = line.slice(0, 40);

  if (sha.length !== 40) continue;

  if (git(root, ["diff", "--quiet", sha + "^", sha, "--", srcDir]).code === 0) continue;

  eligible.set(sha.slice(0, 7), line.slice(41));
}

if (eligible.size === 0) {
  console.error("no eligible fix commits found; git log failed or history is shallow");
  process.exit(5);
}

const files = readdirSync(resolve(root, testsDir)).filter((name) =>
  /^fix-[0-9a-f]{7}-.*\.test\.ts$/.test(name),
);

const scratch = mkdtempSync(join(tmpdir(), "score-fix-properties."));

const mutant = join(scratch, "checkout");

const covered = new Set<string>();

const rows: string[] = [];

try {
  if (git(root, ["worktree", "add", "--detach", "--quiet", mutant, "HEAD"]).code !== 0) {
    throw new Error("could not create the mutant worktree");
  }

  symlinkSync(join(root, "node_modules"), join(mutant, "node_modules"));
  cpSync(join(root, testsDir), join(mutant, testsDir), { recursive: true });

  if (git(mutant, ["add", "--all", "--", testsDir]).code !== 0) {
    throw new Error("could not stage the tests in the mutant worktree");
  }

  for (const name of files.toSorted()) {
    const short = name.slice(4, 11);
    const subject = eligible.get(short);

    if (subject === undefined) {
      rows.push(`SKIP ${short} not an eligible fix commit`);
      continue;
    }

    if (covered.has(short)) {
      rows.push(`SKIP ${short} ${name} covers a commit already counted`);
      continue;
    }

    const source = readFileSync(resolve(root, testsDir, name), "utf8");

    if (!/from "\.\/property\.js"/.test(source) || !/\bcheck\(/.test(source)) {
      rows.push(`SKIP ${short} ${name} has no property check`);
      continue;
    }

    const head = runTest(root, name);

    if (head.exitCode !== 0 || head.failed > 0 || head.errors > 0 || head.passed === 0) {
      rows.push(`FAIL ${short} does not pass on HEAD (${JSON.stringify(head)})`);
      continue;
    }

    const fix = git(root, ["diff", short + "^", short, "--", srcDir]).out;
    const curatedPath = resolve(root, testsDir, "fix-reverts", short + ".patch");
    const curated = existsSync(curatedPath);
    const revert = curated ? readFileSync(curatedPath, "utf8") : fix;

    const before = git(mutant, ["write-tree"]).out.trim();

    const applied = git(
      mutant,
      curated ? ["apply", "--index", "-"] : ["apply", "--index", "-R", "-"],
      revert,
    );

    if (applied.code !== 0) {
      rows.push(`FAIL ${short} revert does not apply: ${applied.out.split("\n")[0] ?? ""}`);
      continue;
    }

    const after = git(mutant, ["write-tree"]).out.trim();

    for (const path of git(mutant, ["diff-tree", "-r", "--name-only", before, after]).out.split(
      "\n",
    )) {
      if (path !== "" && !path.startsWith(srcDir + "/"))
        throw new Error(`the revert for ${short} changed ${path}, outside ${srcDir}`);
    }

    const appliedDiff = git(mutant, ["diff-tree", "-r", "-p", before, after]).out;
    const problems = curated ? curatedProblems(appliedDiff, fix) : [];

    let revertedLines = 0;

    for (const change of changesByFile(appliedDiff).values())
      revertedLines += change.added.length + change.removed.length;

    if (revertedLines === 0) problems.push("the revert changes no source lines under " + srcDir);

    if (curated && /^(old|new) mode /m.test(appliedDiff))
      problems.push("a curated revert may not change file modes");

    const reverted = problems.length === 0 ? runTest(mutant, name) : undefined;

    if (
      git(mutant, ["read-tree", before]).code !== 0 ||
      git(mutant, ["checkout", "--", srcDir]).code !== 0 ||
      git(mutant, ["clean", "-fdxq", "--", srcDir]).code !== 0 ||
      git(mutant, ["write-tree"]).out.trim() !== before
    ) {
      throw new Error("could not reset the mutant worktree after " + short);
    }

    if (reverted === undefined) {
      rows.push(
        `FAIL ${short} applied revert is not part of the fix: ${problems.slice(0, 3).join("; ")}`,
      );
      continue;
    }

    if (
      reverted.exitCode !== 0 &&
      reverted.failed > 0 &&
      reverted.errors === 0 &&
      reverted.propertyFailure
    ) {
      covered.add(short);
      rows.push(`PASS ${short} ${subject}`);
    } else {
      rows.push(
        `FAIL ${short} does not fail a property with the fix reverted (${JSON.stringify(reverted)})`,
      );
    }
  }
} finally {
  git(root, ["worktree", "remove", "--force", mutant]);
  git(root, ["worktree", "prune"]);
  rmSync(scratch, { recursive: true, force: true });
}

for (const row of rows) console.log(row);

console.log(`eligible=${String(eligible.size)}`);

console.log(`covered=${String(covered.size)}`);
