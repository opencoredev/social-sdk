import { it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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

it("the CLI runs under node when invoked through a bin symlink at any install path", async () => {
  const manifest = parseJson(
    readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
  );

  const version = isJsonObject(manifest) ? manifest["version"] : undefined;

  assert.ok(isString(version));

  const root = mkdtempSync(join(tmpdir(), "cli-bin-"));

  try {
    await check(
      installs,
      ({ directories, binName }) => {
        const binDirectory = join(root, "node_modules", ...directories, ".bin");
        mkdirSync(binDirectory, { recursive: true });

        const link = join(binDirectory, binName);
        symlinkSync(cliPath, link);

        const result = spawnSync("node", ["--import", "tsx", link, "--version"], {
          cwd: packageRoot,
          encoding: "utf8",
          timeout: 30_000,
          env: { ...process.env, SOCIAL_SDK_TELEMETRY_DISABLED: "1", HOME: root },
        });

        assert.equal(result.status, 0, result.stderr);
        assert.notEqual(
          result.stdout.trim(),
          "",
          "the CLI printed nothing through the bin symlink",
        );

        assert.deepEqual(parseJson(result.stdout), {
          schemaVersion: 1,
          command: "version",
          ok: true,
          data: { version },
        });
      },
      12,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
