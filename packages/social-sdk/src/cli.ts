#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { createSocial } from "./core/client.js";
import { definedFields } from "./core/fields.js";
import type { JsonValue, SocialAdapter } from "./core/index.js";
import { decodePublishRequest, PublishRequestInputError } from "./cli-request.js";
import { parseJson } from "./transport/json.js";
import { isJsonObject, isString } from "./transport/validation.js";
import { mockBackend } from "./testing/index.js";
import { zernio } from "./cloud/zernio.js";
import { postForMe } from "./cloud/post-for-me.js";
import { postfast } from "./cloud/postfast.js";
import { postiz } from "./cloud/postiz.js";
import { buffer } from "./cloud/buffer.js";
import { bluesky } from "./platforms/bluesky.js";
import { x } from "./platforms/x.js";
import { threads } from "./platforms/threads.js";
import { youtube } from "./platforms/youtube.js";
import { tiktok } from "./platforms/tiktok.js";
import { instagram } from "./platforms/instagram.js";
import { linkedin } from "./platforms/linkedin.js";
import { facebook } from "./platforms/facebook.js";
import { pinterest } from "./platforms/pinterest.js";
import { createSocialToolkit, type SocialToolkit, type SocialToolName } from "./ai/toolkit.js";
import { createMcpServer } from "./mcp/server.js";
import { serveMcpStdio } from "./mcp/stdio.js";
import {
  createCliTelemetry,
  isCliCommandName,
  telemetryConfigDirectory,
  TELEMETRY_DOCS_URL,
  telemetryFields,
  type CliTelemetry,
  type CliUsageEvent,
  type RuntimeInfo,
  type TelemetryStatus,
} from "./telemetry.js";

/** Adapters the diagnostic CLI can construct offline. */
export const adapterNames = [
  "mock",
  "zernio",
  "post-for-me",
  "postfast",
  "postiz",
  "buffer",
  "bluesky",
  "x",
  "threads",
  "youtube",
  "tiktok",
  "instagram",
  "linkedin",
  "facebook",
  "pinterest",
] as const;

export type AdapterName = (typeof adapterNames)[number];

export function isAdapterName(value: string): value is AdapterName {
  return adapterNames.some((name) => name === value);
}

type LinkedInAuthorUrn = `urn:li:person:${string}` | `urn:li:organization:${string}`;

function isLinkedInAuthorUrn(value: string): value is LinkedInAuthorUrn {
  return value.startsWith("urn:li:person:") || value.startsWith("urn:li:organization:");
}

const environmentNames: Record<AdapterName, readonly string[]> = {
  mock: [],
  zernio: ["ZERNIO_API_KEY"],
  "post-for-me": ["POST_FOR_ME_API_KEY"],
  postfast: ["POSTFAST_API_KEY"],
  postiz: ["POSTIZ_API_KEY"],
  buffer: ["BUFFER_API_KEY"],
  bluesky: ["BLUESKY_SERVICE", "BLUESKY_DID", "BLUESKY_ACCESS_JWT"],
  x: ["X_USER_ID", "X_ACCESS_TOKEN"],
  threads: ["THREADS_USER_ID", "THREADS_ACCESS_TOKEN"],
  youtube: ["YOUTUBE_CHANNEL_ID", "YOUTUBE_ACCESS_TOKEN"],
  tiktok: ["TIKTOK_OPEN_ID", "TIKTOK_ACCESS_TOKEN"],
  instagram: ["INSTAGRAM_ACCOUNT_ID", "INSTAGRAM_ACCESS_TOKEN"],
  linkedin: ["LINKEDIN_AUTHOR_URN", "LINKEDIN_ACCESS_TOKEN", "LINKEDIN_API_VERSION"],
  facebook: ["FACEBOOK_PAGE_ID", "FACEBOOK_PAGE_ACCESS_TOKEN"],
  pinterest: ["PINTEREST_ACCOUNT_ID", "PINTEREST_ACCESS_TOKEN"],
};

const noNetwork: typeof globalThis.fetch = async () => {
  throw new Error("Offline diagnostics cannot make network requests.");
};

export function createDiagnosticAdapter(
  name: AdapterName,
  accountId = "diagnostic-account",
): SocialAdapter<unknown> {
  switch (name) {
    case "mock":
      return mockBackend();
    case "zernio":
      return zernio({ apiKey: "offline-placeholder", fetch: noNetwork });
    case "post-for-me":
      return postForMe({ apiKey: "offline-placeholder", fetch: noNetwork });
    case "postfast":
      return postfast({ apiKey: "offline-placeholder", fetch: noNetwork });
    case "postiz":
      return postiz({ apiKey: "offline-placeholder", fetch: noNetwork });
    case "buffer":
      return buffer({ apiKey: "offline-placeholder", fetch: noNetwork });
    case "bluesky":
      return bluesky({
        auth: { service: "https://bsky.social", did: accountId, accessJwt: "offline-placeholder" },
        fetch: noNetwork,
      });
    case "x":
      return x({
        auth: { userId: accountId, accessToken: "offline-placeholder" },
        fetch: noNetwork,
      });
    case "threads":
      return threads({
        auth: { userId: accountId, accessToken: "offline-placeholder" },
        fetch: noNetwork,
      });
    case "youtube":
      return youtube({
        auth: { channelId: accountId, accessToken: "offline-placeholder" },
        fetch: noNetwork,
      });
    case "tiktok":
      return tiktok({
        auth: { openId: accountId, accessToken: "offline-placeholder" },
        verifiedMediaOrigins: [],
        fetch: noNetwork,
      });
    case "instagram":
      return instagram({
        auth: { accountId, accessToken: "offline-placeholder" },
        fetch: noNetwork,
      });
    case "linkedin":
      return linkedin({
        auth: {
          author: isLinkedInAuthorUrn(accountId) ? accountId : "urn:li:person:diagnostic",
          accessToken: "offline-placeholder",
        },
        apiVersion: "202609",
        fetch: noNetwork,
      });
    case "facebook":
      return facebook({
        auth: { pageId: accountId, accessToken: "offline-placeholder" },
        fetch: noNetwork,
      });
    case "pinterest":
      return pinterest({
        auth: {
          accountId: /^\d{1,32}$/.test(accountId) ? accountId : "1",
          accessToken: "offline-placeholder",
        },
        fetch: noNetwork,
      });
  }
}

function requestAccountId(args: JsonValue | undefined): string | undefined {
  const request = isJsonObject(args) ? args["request"] : undefined;
  const targets = isJsonObject(request) ? request["targets"] : undefined;
  const first = Array.isArray(targets) ? targets[0] : undefined;
  const account = isJsonObject(first) ? first["account"] : undefined;
  const accountId = isJsonObject(account) ? account["accountId"] : undefined;

  return isString(accountId) && accountId.trim() ? accountId : undefined;
}

/** Reads the version from this package's own package.json, one level above both `src` and `dist`. */
async function readPackageVersion(): Promise<string> {
  const manifest = parseJson(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const version = isJsonObject(manifest) ? manifest["version"] : undefined;

  if (!isString(version)) throw new Error("package.json has no version string.");

  return version;
}

export interface CliIO {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly readInput: (path: string) => Promise<string>;
  readonly write: (text: string) => void;
  /** Protocol input for `mcp`, such as `process.stdin`. */
  readonly stdin?: AsyncIterable<Uint8Array | string>;
  /** Reported to MCP clients as the server version. */
  readonly version?: string | undefined;
  /** Anonymous usage counts. Absent means no telemetry and `telemetry` reports it unavailable. */
  readonly telemetry?: CliTelemetry | undefined;
}

/** The CLI MCP server stays offline: discovery, diagnostics and local validation only. */
export const offlineMcpTools = [
  "social_capabilities",
  "social_doctor",
  "social_validate",
  "social_plan_publish",
] as const satisfies readonly SocialToolName[];

/** The usage event for one invocation, or undefined for the `telemetry` command itself. */
export function cliUsageEvent(args: readonly string[]): CliUsageEvent | undefined {
  const first = args[0];

  const command =
    first === undefined || first === "--help" ? "help" : first === "--version" ? "version" : first;

  if (command === "telemetry") return undefined;
  const adapterIndex = args.indexOf("--adapter");
  const adapter = adapterIndex === -1 ? undefined : args[adapterIndex + 1];

  return {
    command: isCliCommandName(command) ? command : "unknown",
    adapter: adapter !== undefined && isAdapterName(adapter) ? adapter : undefined,
  };
}

function telemetryReport(status: TelemetryStatus, configFile: string | undefined) {
  return {
    enabled: status.kind === "enabled",
    ...definedFields({
      reason: status.kind === "disabled" ? status.reason : undefined,
      configFile,
    }),
    collects: telemetryFields,
    docs: TELEMETRY_DOCS_URL,
  };
}

/**
 * Commands never contact a social provider and return 0 (valid), 1 (diagnostic
 * failure), or 2 (usage/input error). When `io.telemetry` is set, one anonymous
 * usage event is sent alongside the command; it never changes output or exit code.
 */
export async function runCli(args: readonly string[], io: CliIO): Promise<number> {
  const event = cliUsageEvent(args);
  const usage = event && io.telemetry ? io.telemetry.record(event) : undefined;

  try {
    return await runCommand(args, io);
  } finally {
    await usage;
  }
}

async function runCommand(args: readonly string[], io: CliIO): Promise<number> {
  const command = args[0] === "--version" ? "version" : (args[0] ?? "help");
  const json = args.includes("--json");

  // `data` is any report shape this command builds; it is only passed to JSON.stringify.
  const finish = <Data>(code: number, data: Data) => {
    const result = { schemaVersion: 1, command, ok: code === 0, data };
    io.write(json ? JSON.stringify(result) + "\n" : JSON.stringify(result, null, 2) + "\n");

    return code;
  };

  if (command === "telemetry") {
    const action = args.slice(1).filter((arg) => arg !== "--json");

    if (action.length > 1 || !["status", "enable", "disable", undefined].includes(action[0]))
      return finish(2, { error: "Use telemetry status, telemetry enable or telemetry disable." });

    if (!io.telemetry)
      return finish(1, { error: "Telemetry settings are unavailable in this environment." });

    try {
      const status =
        action[0] === "enable" || action[0] === "disable"
          ? await io.telemetry.setEnabled(action[0] === "enable")
          : await io.telemetry.status();

      return finish(0, telemetryReport(status, io.telemetry.configFile));
    } catch {
      return finish(1, {
        error: "Unable to save the telemetry setting. Set SOCIAL_SDK_TELEMETRY_DISABLED=1 instead.",
        ...definedFields({ configFile: io.telemetry.configFile }),
      });
    }
  }

  const options = new Map<string, string>();

  for (let index = 1; index < args.length; index++) {
    const arg = args[index];

    if (arg === "--json") continue;
    const value = args[index + 1];

    if (
      arg === undefined ||
      !["--adapter", "--file"].includes(arg) ||
      !value ||
      value.startsWith("--") ||
      options.has(arg)
    )
      return finish(2, {
        error: "Unknown, duplicate or missing option. Use help for supported arguments.",
      });
    options.set(arg, value);
    index++;
  }

  if (command === "help" || command === "--help")
    return finish(0, {
      usage:
        "social-sdk <doctor|adapters|capabilities|validate|examples|mcp|version|telemetry> [--adapter NAME] [--file PATH] [--json]",
      offline: true,
      telemetry: `Anonymous usage counts; turn off with social-sdk telemetry disable. ${TELEMETRY_DOCS_URL}`,
      exitCodes: { success: 0, diagnosticFailure: 1, invalidInput: 2 },
    });

  if (command === "version") {
    try {
      return finish(0, { version: await readPackageVersion() });
    } catch {
      return finish(1, { error: "Unable to read the installed package version." });
    }
  }

  const selected = options.get("--adapter") ?? "mock";

  if (!isAdapterName(selected))
    return finish(2, { error: "Unknown adapter.", adapters: adapterNames });
  const name = selected;

  if (command === "adapters")
    return finish(0, {
      adapters: adapterNames,
      verification: "Local contract tests; no live checks are performed by this CLI.",
    });

  const missing = environmentNames[name].filter((key) => !io.env[key]?.trim());

  if (command === "mcp") {
    if (io.stdin === undefined) return finish(2, { error: "mcp requires a stdin stream." });

    const diagnosticBackend = (accountId?: string) => {
      try {
        return createDiagnosticAdapter(name, accountId);
      } catch {
        // An ID the adapter cannot be configured with is reported by validation instead.
        return createDiagnosticAdapter(name);
      }
    };

    const diagnosticToolkit = (accountId?: string) =>
      createSocialToolkit(createSocial({ backend: diagnosticBackend(accountId) }), {
        writes: "preview",
        tools: offlineMcpTools,
        checks: () => [
          {
            name: "environment",
            ok: missing.length === 0,
            detail: missing.length
              ? `Missing on this machine: ${missing.join(", ")}. Values are never read or printed.`
              : "Configuration names are present. Values were not read, printed or sent.",
          },
        ],
      });

    // Direct adapters accept only their own account, so bind each call to its first target's.
    const toolkit: SocialToolkit = {
      tools: diagnosticToolkit().tools,
      call: (tool, args, callOptions) =>
        diagnosticToolkit(requestAccountId(args)).call(tool, args, callOptions),
    };

    // Stdout carries protocol messages only from here on.
    await serveMcpStdio(
      createMcpServer(toolkit, {
        name: "social-sdk-diagnostics",
        ...definedFields({ version: io.version }),
        instructions:
          "Offline Social SDK diagnostics. Tools read declared adapter capabilities and validate publish requests locally; they never authenticate, call a provider or publish.",
      }),
      { input: io.stdin, write: io.write },
    );

    return 0;
  }

  if (command === "doctor") {
    return finish(missing.length ? 1 : 0, {
      adapter: name,
      offline: true,
      missingEnvironmentVariables: missing,
      authenticated: false,
      nextStep: missing.length
        ? "Set the named variables on your server. No values are printed or sent."
        : "Configuration presence checked only. Confirm platform scopes, account access and app approval separately.",
    });
  }

  if (command === "capabilities")
    return finish(0, {
      manifest: createDiagnosticAdapter(name).capabilities,
      verification:
        "Declared implementation capabilities; account permissions and live behavior were not checked.",
    });

  if (command === "examples")
    return finish(0, {
      adapter: "mock",
      request: {
        targets: [
          {
            account: {
              kind: "connected-account",
              version: 1,
              backend: "default",
              platform: "bluesky",
              accountId: "demo",
            },
          },
        ],
        content: { text: "Hello from Social SDK" },
      },
      run: "social-sdk validate --adapter mock --file request.json --json",
    });

  if (command !== "validate")
    return finish(2, { error: "Unknown command. Use help for supported commands." });
  const file = options.get("--file");

  if (!file)
    return finish(2, { error: "validate requires --file PATH containing a JSON publish request." });

  try {
    const raw = await io.readInput(file);

    if (new TextEncoder().encode(raw).byteLength > 1024 * 1024)
      return finish(2, { error: "Input exceeds the 1 MiB diagnostic limit." });
    const input = decodePublishRequest(raw);

    const social = createSocial({
      backend: createDiagnosticAdapter(name, input.targets[0]?.account?.accountId),
    });

    const prepared = social.posts.prepare(input);

    // Do not echo content, URLs or account identifiers from the request.
    return finish(prepared.ok ? 0 : 1, {
      adapter: name,
      localOnly: true,
      targetCount: input.targets.length,
      issues: prepared.issues.map(({ code, severity, targetIndex }) => ({
        code,
        severity,
        targetIndex,
      })),
    });
  } catch (error) {
    // Decoder messages name a path or rule and never repeat submitted values.
    if (error instanceof PublishRequestInputError) return finish(2, { error: error.message });

    return finish(2, {
      error:
        "Unable to read or validate the JSON publish request. Check its shape and file permissions.",
    });
  }
}

const invokedPath = process.argv[1];

let invokedRealPath = invokedPath;

if (invokedPath) {
  try {
    invokedRealPath = realpathSync(invokedPath);
  } catch {
    // Keep the original path when it cannot be resolved.
  }
}

function currentRuntime(): RuntimeInfo {
  const { bun, deno, node } = process.versions;
  const base = { platform: process.platform, arch: process.arch };

  if (bun) return { ...base, name: "bun", version: bun };

  if (deno) return { ...base, name: "deno", version: deno };

  return { ...base, name: "node", version: node };
}

function homeDirectory(): string | undefined {
  try {
    return homedir() || undefined;
  } catch {
    return undefined;
  }
}

if (invokedRealPath && import.meta.url === pathToFileURL(invokedRealPath).href) {
  // Stderr carries only the telemetry notice. A closed or broken stderr must not
  // surface as an uncaught EPIPE that changes the exit code.
  process.stderr.on("error", () => {});

  const version = await readPackageVersion().catch(() => undefined);

  const code = await runCli(process.argv.slice(2), {
    env: process.env,
    stdin: process.stdin,
    version,
    telemetry: createCliTelemetry({
      env: process.env,
      configDirectory: telemetryConfigDirectory({
        env: process.env,
        platform: process.platform,
        home: homeDirectory(),
      }),
      fetch: globalThis.fetch,
      writeNotice: (text) => {
        process.stderr.write(text);
      },
      sdkVersion: version,
      runtime: currentRuntime(),
    }),
    async readInput(path) {
      const info = await stat(path);

      if (!info.isFile() || info.size > 1024 * 1024)
        throw new Error("Expected a JSON file up to 1 MiB.");

      return readFile(path, "utf8");
    },
    write: (text) => process.stdout.write(text),
  });

  process.exitCode = code;

  // The usage event's wait is already over, but the runtime can keep a stalled
  // connection attempt (a TLS handshake or DNS lookup) alive well past it. Once
  // stdout and stderr have flushed, exit instead of waiting for that attempt.
  // The timer is unref'd, so a process with nothing left open exits on its own.
  process.stdout.write("", () => {
    process.stderr.write("", () => {
      setTimeout(() => process.exit(code), 50).unref();
    });
  });
}
