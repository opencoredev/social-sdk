import { it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseJson } from "../src/transport/json.js";
import { isJsonObject, isString } from "../src/transport/validation.js";
import { array, check, integer, map, string, type Random } from "./property.js";

const cliPath = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

const packageRoot = fileURLToPath(new URL("..", import.meta.url));

const segment = string("abcdefghijklmnopqrstuvwxyz0123456789-_", 1, 16);

const directories = array(segment, 0, 3);

const salts = map(integer(0, 1_000_000), String);

function installs(random: Random) {
  return { directories: directories(random), binName: `${segment(random)}-${salts(random)}` };
}

type Installation = ReturnType<typeof installs>;

const installations = array(installs, 12, 12);

type Exit = {
  readonly error: Error | null;
  readonly stdout: string;
  readonly stderr: string;
};

function runNode(args: readonly string[], env: NodeJS.ProcessEnv): Promise<Exit> {
  return new Promise((resolve) => {
    execFile("node", args, { cwd: packageRoot, env, timeout: 30_000 }, (error, stdout, stderr) =>
      resolve({ error, stdout, stderr }),
    );
  });
}

it("the CLI runs under node when invoked through a bin symlink at any install path", async () => {
  const manifest = parseJson(
    readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
  );

  const version = isJsonObject(manifest) ? manifest["version"] : undefined;

  assert.ok(isString(version));

  const root = mkdtempSync(join(tmpdir(), "cli-bin-"));

  const runsThroughLink = async ({ directories, binName }: Installation) => {
    const binDirectory = join(root, "node_modules", ...directories, ".bin");
    mkdirSync(binDirectory, { recursive: true });

    const link = join(binDirectory, binName);
    symlinkSync(cliPath, link);

    const { error, stdout, stderr } = await runNode(["--import", "tsx", link, "--version"], {
      ...process.env,
      SOCIAL_SDK_TELEMETRY_DISABLED: "1",
      HOME: root,
    });

    assert.equal(error, null, stderr);
    assert.notEqual(stdout.trim(), "", `the CLI printed nothing through the bin symlink ${link}`);

    assert.deepEqual(parseJson(stdout), {
      schemaVersion: 1,
      command: "version",
      ok: true,
      data: { version },
    });
  };

  try {
    await check(
      installations,
      async (batch) => {
        const queue = batch.values();

        // Each case starts a Node process, so a few run at a time.
        const workers = Array.from({ length: 4 }, async () => {
          for (const installation of queue) await runsThroughLink(installation);
        });

        try {
          await Promise.all(workers);
        } finally {
          // After a failure the other workers still use the directory that is removed below.
          await Promise.allSettled(workers);
        }
      },
      1,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
