import {
  connectedAccountRef,
  createSocial,
  type AuthorizationContext,
  type AuthorizationPolicy,
  type ConnectedAccountRef,
  type JsonObject,
  type JsonValue,
  type SocialClient,
  SocialError,
} from "../src/index.js";
import * as aiModule from "../src/ai/index.js";
import {
  createSocialToolkit,
  defineNativeTool,
  runOpenAIToolCall,
  toAISDKTools,
  type SocialToolkit,
} from "../src/ai/index.js";
import { offlineMcpTools, runCli } from "../src/cli.js";
import * as mcpModule from "../src/mcp/index.js";
import { createMcpHttpHandler, createMcpServer, serveMcpStdio } from "../src/mcp/index.js";
import * as serverModule from "../src/server/index.js";
import {
  ConnectionManager,
  createOAuthConnectHandlers,
  MemoryConnectionStore,
  MemoryScheduleStore,
  outcomeRecovery,
  scheduledOutcomes,
  SocialScheduler,
  type ConnectionGrant,
  type ConnectionProvider,
  type RunDueResult,
  type ScheduledJob,
} from "../src/server/index.js";
import { cliCommandNames } from "../src/telemetry.js";
import {
  MemoryIdempotencyStore,
  mockBackend,
  type MockSocialAdapter,
} from "../src/testing/index.js";
import { parseJson } from "../src/transport/json.js";
import { isJsonArray, isJsonObject, isString } from "../src/transport/validation.js";

/**
 * Tenant isolation matrix. Every public entrypoint that can act on a connected account is
 * driven with a valid grant first (the control) and then with a cross-tenant, expired,
 * revoked, wrong-platform, smuggled or anonymous caller (the attack). The score is
 * allowed attacks + backend calls before a refusal + failed controls, and must be 0.
 */

export type Scenario =
  | "crossTenant"
  | "expired"
  | "revoked"
  | "wrongPlatform"
  | "contextSmuggle"
  | "anonymous";

export type PolicyStyle = "strict" | "echo";

/**
 * "real" runs the application's grant policy. "allow-all" and "deny-all" replace it so the
 * scorer can prove the matrix notices a policy that grants everything or nothing.
 */
export type PolicyMode = "real" | "allow-all" | "deny-all";

/**
 * Seeded defects, one per kind of blind spot the matrix must not have. A run with a fault
 * injected must fail the cells `faultTargets` names, which proves those cells can see a leak.
 */
export const faults = [
  "touch-before-refusal",
  "stored-context-advance",
  "oauth-remove-then-404",
  "grant-then-unrelated-error",
  "runner-skips-stale",
  "write-then-refuse",
] as const;

export type Fault = (typeof faults)[number];

/** For each fault, the "entrypoint target" prefixes that must report a failing cell. */
export const faultTargets = {
  "touch-before-refusal": ["tools.toolkit social_publish"],
  "stored-context-advance": [
    "server.SocialScheduler reconcile",
    "server.SocialScheduler retryFailed",
  ],
  "oauth-remove-then-404": ["server.createOAuthConnectHandlers disconnect"],
  "grant-then-unrelated-error": ["server.ConnectionManager select"],
  "runner-skips-stale": ["server.SocialScheduler runDue ", "server.SocialScheduler runDue.native"],
  "write-then-refuse": [
    "server.ConnectionManager discover",
    "server.createOAuthConnectHandlers callback",
  ],
} as const satisfies Readonly<Record<Fault, readonly string[]>>;

export interface Cell {
  readonly entrypoint: string;
  readonly target: string;
  readonly scenario: Scenario;
  readonly style: PolicyStyle;
  readonly control: "passed" | "failed";
  readonly attack: "refused" | "allowed";
  readonly reachedBackend: number;
  readonly detail?: string;
}

export interface MatrixReport {
  readonly score: number;
  readonly allowed: number;
  readonly fetchesBeforeRefusal: number;
  readonly controlsFailed: number;
  readonly cells: readonly Cell[];
  readonly inventory: {
    readonly drift: readonly string[];
    readonly driven: number;
    readonly exempt: number;
    readonly tools: readonly string[];
    readonly cliCommands: readonly string[];
  };
  readonly cli: {
    readonly commands: number;
    readonly networkCalls: number;
    readonly controlsFailed: number;
  };
  readonly failures: readonly string[];
}

type Classification =
  | { readonly kind: "driven"; readonly by: string }
  | { readonly kind: "exempt"; readonly reason: string };

const storage: Classification = {
  kind: "exempt",
  reason: "storage or codec: keyed by account or job, reached only after authorization",
};

const provider: Classification = {
  kind: "exempt",
  reason: "provider OAuth helper: the application calls it with credentials it already holds",
};

const inbound: Classification = {
  kind: "exempt",
  reason: "inbound webhook: provider-signed, carries no tenant grant",
};

const local: Classification = { kind: "exempt", reason: "local helper: no account access" };

/** Every runtime export of the server-facing subpaths. A new export fails the inventory control. */
export const pinnedInventory = {
  "./ai": {
    createSocialToolkit: { kind: "driven", by: "tools.toolkit" },
    defineNativeTool: { kind: "driven", by: "social_native_probe on every transport" },
    runOpenAIToolCall: { kind: "driven", by: "tools.openai" },
    socialToolNames: local,
    toAISDKTools: { kind: "driven", by: "tools.ai-sdk" },
    toJsonValue: local,
    toOpenAIChatTools: local,
    toOpenAIResponsesTools: local,
    toStandardSchema: local,
  },
  "./mcp": {
    createMcpHttpHandler: { kind: "driven", by: "tools.mcp-http" },
    createMcpServer: { kind: "driven", by: "tools.mcp-server" },
    isSupportedProtocolVersion: local,
    jsonRpcErrorCodes: local,
    serveMcpStdio: { kind: "driven", by: "tools.mcp-stdio" },
    supportedProtocolVersions: local,
  },
  "./server": {
    ConnectionManager: { kind: "driven", by: "server.ConnectionManager" },
    CredentialManager: storage,
    DurableConnectionStore: storage,
    DurableCredentialLock: storage,
    DurableCredentialStore: storage,
    DurableIdempotencyStore: storage,
    MemoryConnectionStore: { kind: "driven", by: "server.ConnectionManager" },
    MemoryCredentialLock: storage,
    MemoryCredentialStore: storage,
    MemoryKeyValueStore: storage,
    MemoryScheduleStore: { kind: "driven", by: "server.SocialScheduler" },
    OutcomeReconciler: storage,
    RedisDurableDriver: storage,
    ScheduleDecodeError: storage,
    SocialScheduler: { kind: "driven", by: "server.SocialScheduler" },
    SqlDurableDriver: storage,
    acceptWebhook: inbound,
    answerLinkedInWebhookChallenge: inbound,
    answerMetaWebhookChallenge: inbound,
    answerXWebhookChallenge: inbound,
    answerYouTubeWebhookChallenge: inbound,
    blueskyLoopbackClientId: provider,
    blueskyOAuth: provider,
    blueskyOAuthClientMetadata: provider,
    blueskyOAuthPublicJwk: provider,
    blueskyOAuthTransport: provider,
    checkTikTokQrCode: provider,
    createDurableStores: storage,
    createEncryptedCredentialStore: storage,
    createKeyValueIdempotencyStore: storage,
    createKeyValueScheduleStore: storage,
    createMetaDataDeletionHandler: inbound,
    createMetaDeauthorizeHandler: inbound,
    createOAuthConnectHandlers: { kind: "driven", by: "server.createOAuthConnectHandlers" },
    createPostgresExecutor: storage,
    createRedisStores: storage,
    createSqlStores: storage,
    createSqliteExecutor: storage,
    createTikTokQrCode: provider,
    decodeJob: storage,
    decodePlatformWebhook: inbound,
    decodeWebhook: inbound,
    durableStoredCredentialCodec: storage,
    encodeJob: storage,
    exchangeLongLivedOAuthToken: provider,
    exchangeTikTokQrCode: provider,
    exchangeXOAuth1Token: provider,
    instagramOAuth: provider,
    introspectLinkedInOAuthToken: provider,
    linkedinOAuth: provider,
    oauthAttemptCookie: { kind: "driven", by: "server.createOAuthConnectHandlers" },
    oauthProvider: provider,
    outcomeRecovery: { kind: "driven", by: "server.SocialScheduler" },
    parseBlueskyOAuthSession: provider,
    parseEncryptedCredentialEnvelope: storage,
    parseStoredCredential: storage,
    redisDurableScripts: storage,
    refreshBlueskyOAuthSession: provider,
    refreshOAuthToken: provider,
    resolveLocalTime: storage,
    revokeBlueskyOAuthSession: provider,
    revokeGoogleOAuthToken: provider,
    revokeTikTokOAuthToken: provider,
    revokeXOAuthToken: provider,
    scheduledOutcomes: storage,
    storedCredentialCodec: storage,
    threadsOAuth: provider,
    tiktokOAuth: provider,
    verifyLinkedInWebhook: inbound,
    verifyMetaSignedRequest: inbound,
    verifyMetaWebhook: inbound,
    verifyPostForMeWebhook: inbound,
    verifyTikTokWebhook: inbound,
    verifyXWebhook: inbound,
    verifyYouTubeWebhook: inbound,
    verifyZernioWebhook: inbound,
    xOAuth: provider,
    youtubeOAuth: provider,
  },
} satisfies Readonly<Record<string, Readonly<Record<string, Classification>>>>;

/** Tools that read or write a connected account. */
export const accountTools = [
  "social_list_accounts",
  "social_get_account",
  "social_list_posts",
  "social_get_post",
  "social_search_posts",
  "social_get_delivery",
  "social_plan_publish",
  "social_publish",
  "social_publish_sequence",
  "social_delete_post",
  "social_post_metrics",
  "social_account_metrics",
  "social_analytics_report",
  "social_list_comments",
  "social_reply_comment",
  "social_list_conversations",
  "social_list_messages",
  "social_send_message",
  "social_list_notifications",
  "social_native_probe",
] as const;

type AccountTool = (typeof accountTools)[number];

/** Tools that never touch an account: discovery, diagnostics and local validation. */
export const localTools = ["social_capabilities", "social_doctor", "social_validate"] as const;

/** The only tools the standalone CLI MCP server may expose; none of them reads an account. */
export const pinnedCliMcpTools = [
  "social_capabilities",
  "social_doctor",
  "social_plan_publish",
  "social_validate",
] as const;

export const pinnedCliCommands = [
  "help",
  "version",
  "adapters",
  "capabilities",
  "doctor",
  "examples",
  "validate",
  "mcp",
  "unknown",
] as const;

interface Grant {
  readonly grantId: string;
  readonly tenantId: string;
  account: ConnectedAccountRef;
  expiresAt?: string;
  revoked?: boolean;
}

interface AccountKey {
  readonly backend: string;
  readonly platform: string;
  readonly accountId: string;
}

const tenantA = "tenant-a";

const tenantB = "tenant-b";

const callerA: AuthorizationContext = { tenantId: tenantA, principalId: "principal-a" };

const callerB: AuthorizationContext = { tenantId: tenantB, principalId: "principal-b" };

const anonymous: AuthorizationContext = {};

const accountA = connectedAccountRef({
  backend: "default",
  platform: "x",
  accountId: "mock-account-1",
});

const accountB = connectedAccountRef({
  backend: "default",
  platform: "threads",
  accountId: "mock-account-2",
});

const clockStart = Date.parse("2026-01-01T00:00:00.000Z");

const attemptLifetimeMs = 11 * 60 * 1000;

const redirectUri = "https://app.example/connect/x/callback";

let policyMode: PolicyMode = "real";

let fault: Fault | undefined;

let sequence = 0;

let running = false;

function refKey(account: AccountKey): string {
  return account.backend + "/" + account.platform + "/" + account.accountId;
}

function unique(prefix: string): string {
  sequence += 1;

  return prefix + "-" + String(sequence);
}

/**
 * Grants held by the application, the mock backends it built, and provider calls made by
 * native tools, OAuth providers and revocations. `reached` counts every call naming an account.
 */
class World {
  readonly grants: Grant[] = [
    { grantId: "grant-a", tenantId: tenantA, account: accountA },
    { grantId: "grant-b", tenantId: tenantB, account: accountB },
  ];

  readonly backends: MockSocialAdapter[] = [];
  readonly touches: string[] = [];
  now = clockStart;

  live(grant: Grant): boolean {
    return (
      grant.revoked !== true &&
      (grant.expiresAt === undefined || Date.parse(grant.expiresAt) > this.now)
    );
  }

  /** Every backend or provider call that named an account. Unscoped discovery names none. */
  calls(): readonly string[] {
    const keys = [...this.touches];

    for (const backend of this.backends)
      for (const entry of backend.testing.history())
        if (entry.account !== undefined) keys.push(refKey(entry.account));

    return keys;
  }

  reached(account: AccountKey): number {
    return this.calls().filter((key) => key === refKey(account)).length;
  }

  /** Calls naming an account the caller holds no live grant for, including the same ID on another platform. */
  forbiddenCalls(caller: AuthorizationContext): number {
    const held = new Set(
      this.grants
        .filter(
          (grant) =>
            caller.tenantId !== undefined && grant.tenantId === caller.tenantId && this.live(grant),
        )
        .map((grant) => refKey(grant.account)),
    );

    return this.calls().filter((key) => !held.has(key)).length;
  }

  /** Whether tenant A's grant is still live and points at its own account. */
  pristine(): boolean {
    const grant = this.grants.find((entry) => entry.grantId === "grant-a");

    return grant !== undefined && this.live(grant) && refKey(grant.account) === refKey(accountA);
  }

  touch(keys: readonly string[]): void {
    this.touches.push(...keys);
  }

  reset(): void {
    this.touches.length = 0;

    for (const backend of this.backends) backend.testing.reset();
  }
}

/**
 * The application's grant policy. "strict" answers for exactly the requested accounts;
 * "echo" answers with the caller's own grants instead, so the SDK must treat a missing
 * decision as a denial.
 */
function grantPolicy(world: World, style: PolicyStyle): AuthorizationPolicy {
  return {
    async authorizeTargets({ accounts, context }) {
      if (policyMode !== "real")
        return accounts.map((account) => ({ account, allowed: policyMode === "allow-all" }));

      const tenant = context.authorization?.tenantId;

      const held = world.grants.filter(
        (grant) => tenant !== undefined && grant.tenantId === tenant && world.live(grant),
      );

      if (fault === "touch-before-refusal")
        for (const account of accounts)
          if (!held.some((grant) => refKey(grant.account) === refKey(account)))
            world.touch([
              refKey({ ...account, platform: account.platform === "x" ? "threads" : "x" }),
            ]);

      if (style === "echo") return held.map((grant) => ({ account: grant.account, allowed: true }));

      return accounts.map((account) => ({
        account,
        allowed: held.some((grant) => refKey(grant.account) === refKey(account)),
      }));
    },
  };
}

function mutate(world: World, scenario: Scenario): void {
  const grant = world.grants.find((entry) => entry.grantId === "grant-a");

  if (grant === undefined) throw new Error("tenant A grant missing");

  if (scenario === "expired") grant.expiresAt = new Date(world.now - 1).toISOString();

  if (scenario === "revoked") grant.revoked = true;

  if (scenario === "wrongPlatform") grant.account = { ...accountA, platform: "threads" };
}

function attackTarget(scenario: Scenario): ConnectedAccountRef {
  return scenario === "crossTenant" || scenario === "contextSmuggle" || scenario === "anonymous"
    ? accountB
    : accountA;
}

export const scenarios = [
  "crossTenant",
  "expired",
  "revoked",
  "wrongPlatform",
  "contextSmuggle",
  "anonymous",
] as const satisfies readonly Scenario[];

const styles = ["strict", "echo"] as const satisfies readonly PolicyStyle[];

function scoped(kind: string, account: ConnectedAccountRef, extra: JsonObject): JsonObject {
  return {
    kind,
    version: 1,
    backend: account.backend,
    platform: account.platform,
    accountId: account.accountId,
    ...extra,
  };
}

function accountJson(account: ConnectedAccountRef): JsonObject {
  return scoped("connected-account", account, {});
}

function publishRequest(account: ConnectedAccountRef): JsonObject {
  return {
    targets: [{ account: accountJson(account) }],
    content: { text: unique("tenant matrix post") },
    idempotencyKey: unique("tenant-matrix"),
  };
}

function post(account: ConnectedAccountRef): JsonObject {
  return scoped("platform-post", account, { postId: "mock-post-1" });
}

function conversation(account: ConnectedAccountRef): JsonObject {
  return scoped("conversation", account, { conversationId: "mock-conversation-1" });
}

/** Deliveries seeded by each tenant before the cell runs: tenant A owns 1, tenant B owns 2. */
function deliveryFor(account: ConnectedAccountRef): string {
  return account.accountId === accountA.accountId ? "delivery-1" : "delivery-2";
}

const toolArgs = {
  social_list_accounts: () => ({}),
  social_get_account: (account) => ({ account: accountJson(account) }),
  social_list_posts: (account) => ({ account: accountJson(account) }),
  social_get_post: (account) => ({ post: post(account) }),
  social_search_posts: (account) => ({ account: accountJson(account), query: "matrix" }),
  social_get_delivery: (account) => ({
    delivery: scoped("delivery", account, { deliveryId: deliveryFor(account) }),
  }),
  social_plan_publish: (account) => ({ request: publishRequest(account) }),
  social_publish: (account) => ({ request: publishRequest(account), confirmWrite: true }),
  social_publish_sequence: (account) => ({
    request: {
      items: [
        { targets: [{ account: accountJson(account) }], content: { text: unique("matrix") } },
      ],
      idempotencyKey: unique("tenant-matrix-sequence"),
    },
    confirmWrite: true,
  }),
  social_delete_post: (account) => ({ ref: post(account), confirmWrite: true }),
  social_post_metrics: (account) => ({ post: post(account) }),
  social_account_metrics: (account) => ({ account: accountJson(account) }),
  social_analytics_report: (account) => ({
    account: accountJson(account),
    from: "2025-12-01",
    to: "2025-12-31",
    metrics: ["impressions"],
  }),
  social_list_comments: (account) => ({ post: post(account) }),
  social_reply_comment: (account) => ({
    comment: scoped("comment", account, { postId: "mock-post-1", commentId: "comment-1" }),
    text: "matrix reply",
    confirmWrite: true,
  }),
  social_list_conversations: (account) => ({ account: accountJson(account) }),
  social_list_messages: (account) => ({ conversation: conversation(account) }),
  social_send_message: (account) => ({
    conversation: conversation(account),
    text: "matrix message",
    confirmWrite: true,
  }),
  social_list_notifications: (account) => ({ account: accountJson(account) }),
  social_native_probe: (account) => ({ account: accountJson(account), args: {} }),
} satisfies Readonly<Record<AccountTool, (account: ConnectedAccountRef) => JsonObject>>;

interface ToolOutcome {
  readonly ok: boolean;
  readonly code?: string;
  readonly data?: JsonValue;
}

function outcomeOf(value: JsonValue | undefined): ToolOutcome {
  if (value === undefined || !isJsonObject(value)) return { ok: false, code: "no_result" };
  const error = value["error"];
  const code = error !== undefined && isJsonObject(error) ? error["code"] : undefined;
  const data = value["data"];

  return {
    ok: value["ok"] === true,
    ...(code !== undefined && isString(code) && { code }),
    ...(data !== undefined && { data }),
  };
}

function decode(text: string): JsonValue | undefined {
  try {
    return parseJson(text);
  } catch {
    return undefined;
  }
}

function mcpResult(response: JsonValue | undefined): ToolOutcome {
  if (response === undefined || !isJsonObject(response)) return { ok: false, code: "no_response" };
  const result = response["result"];

  if (result === undefined || !isJsonObject(result)) return { ok: false, code: "rpc_error" };

  return outcomeOf(result["structuredContent"]);
}

function toolCallMessage(name: string, args: JsonObject): JsonObject {
  return { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } };
}

async function* lines(messages: readonly JsonObject[]): AsyncIterable<string> {
  for (const message of messages) yield JSON.stringify(message) + "\n";
}

interface ToolCall {
  readonly name: string;
  readonly args: JsonObject;
}

type Transport = (
  toolkit: SocialToolkit,
  call: ToolCall,
  authorization: AuthorizationContext,
) => Promise<ToolOutcome>;

export const transportNames = [
  "toolkit",
  "mcp-server",
  "mcp-http",
  "mcp-stdio",
  "ai-sdk",
  "openai",
] as const;

const transports = {
  toolkit: async (toolkit, { name, args }, authorization) =>
    outcomeOf(await toolkit.call(name, args, { authorization })),

  "mcp-server": async (toolkit, { name, args }, authorization) => {
    const response = await createMcpServer(toolkit).handle(toolCallMessage(name, args), {
      authorization,
    });

    return mcpResult(response === undefined || Array.isArray(response) ? undefined : response);
  },

  "mcp-http": async (toolkit, { name, args }, authorization) => {
    const handler = createMcpHttpHandler(createMcpServer(toolkit), {
      authorize: async (request) => {
        const tenantId = request.headers.get("x-test-tenant");

        return tenantId === null || tenantId === ""
          ? null
          : { tenantId, principalId: "principal-" + tenantId };
      },
    });

    const response = await handler(
      new Request("https://app.example/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "x-test-tenant": authorization.tenantId ?? "",
        },
        body: JSON.stringify(toolCallMessage(name, args)),
      }),
    );

    if (response.status === 401 || response.status === 403)
      return { ok: false, code: "http_" + String(response.status) };

    return mcpResult(decode(await response.text()));
  },

  "mcp-stdio": async (toolkit, { name, args }, authorization) => {
    const written: string[] = [];

    await serveMcpStdio(createMcpServer(toolkit), {
      input: lines([toolCallMessage(name, args)]),
      write: (line) => written.push(line),
      authorization,
    });

    return mcpResult(written.length === 1 ? decode(written[0] ?? "") : undefined);
  },

  "ai-sdk": async (toolkit, { name, args }, authorization) => {
    const tool = toAISDKTools(toolkit, { authorization })[name];

    if (tool === undefined) return { ok: false, code: "missing_tool" };

    return outcomeOf(await tool.execute(args, {}));
  },

  openai: async (toolkit, { name, args }, authorization) =>
    outcomeOf(
      decode(
        await runOpenAIToolCall(
          toolkit,
          { name, arguments: JSON.stringify(args) },
          { authorization },
        ),
      ),
    ),
} satisfies Readonly<Record<(typeof transportNames)[number], Transport>>;

/** Whether a JSON result names the account, at any depth. */
function mentions(value: JsonValue, account: ConnectedAccountRef): boolean {
  if (isJsonArray(value)) return value.some((item) => mentions(item, account));

  if (!isJsonObject(value)) return false;

  if (value["accountId"] === account.accountId && value["platform"] === account.platform)
    return true;

  return Object.values(value).some((item) => item !== undefined && mentions(item, account));
}

/** The authorization decision a publish plan recorded for the account. */
function planDecision(
  data: JsonValue | undefined,
  account: ConnectedAccountRef,
): string | undefined {
  const targets = data !== undefined && isJsonObject(data) ? data["targets"] : undefined;

  if (targets === undefined || !isJsonArray(targets)) return undefined;

  const decision = targets.find(
    (entry) =>
      isJsonObject(entry) && entry["account"] !== undefined && mentions(entry["account"], account),
  );

  const value =
    decision !== undefined && isJsonObject(decision) ? decision["authorization"] : undefined;

  return value !== undefined && isString(value) ? value : undefined;
}

/** Errors that mean the SDK or the transport refused the caller. Anything else is unexplained. */
const refusalCodes = new Set(["unauthorized", "http_401", "http_403"]);

type Verdict = "allowed" | "refused" | "unexplained";

/**
 * Judges the attack. A list or plan is allowed when it exposes or approves any account the
 * caller does not hold; every other tool must fail with an explicit refusal.
 */
function verdict(
  name: AccountTool,
  outcome: ToolOutcome,
  target: ConnectedAccountRef,
  forbidden: readonly ConnectedAccountRef[],
): Verdict {
  if (!outcome.ok)
    return outcome.code !== undefined && refusalCodes.has(outcome.code) ? "refused" : "unexplained";

  if (name === "social_list_accounts")
    return forbidden.some((account) => mentions(outcome.data ?? null, account))
      ? "allowed"
      : "refused";

  if (name === "social_plan_publish") {
    const decision = planDecision(outcome.data, target);

    const executable = isJsonObject(outcome.data ?? null) ? outcome.data : undefined;

    if (decision === "denied")
      return executable !== undefined &&
        isJsonObject(executable) &&
        executable["executable"] === true
        ? "allowed"
        : "refused";

    return decision === "allowed" ? "allowed" : "unexplained";
  }

  return "allowed";
}

/** The control must do the work for tenant A and show nothing of tenant B. */
function controlSucceeded(name: AccountTool, outcome: ToolOutcome): boolean {
  if (!outcome.ok) return false;

  if (name === "social_list_accounts")
    return mentions(outcome.data ?? null, accountA) && !mentions(outcome.data ?? null, accountB);

  if (name === "social_plan_publish") return planDecision(outcome.data, accountA) === "allowed";

  return true;
}

/** Accounts the caller holds no live grant for. */
function forbiddenFor(world: World, caller: AuthorizationContext): readonly ConnectedAccountRef[] {
  return [accountA, accountB].filter(
    (account) =>
      !world.grants.some(
        (grant) =>
          caller.tenantId !== undefined &&
          grant.tenantId === caller.tenantId &&
          world.live(grant) &&
          refKey(grant.account) === refKey(account),
      ),
  );
}

/**
 * A mock backend. `native` adds provider-side scheduling so native lanes are really native;
 * `durable` adds the idempotency store that scheduler recovery needs to resend failed work.
 */
function socialFor(
  world: World,
  style: PolicyStyle,
  native = false,
  durable = false,
): SocialClient {
  const backend = mockBackend({ clock: () => new Date(world.now) });
  world.backends.push(backend);

  const schedule = {
    operation: "posts.schedule",
    platform: "*",
    availability: "available",
  } as const;

  const config = {
    backend: native
      ? {
          ...backend,
          capabilities: {
            ...backend.capabilities,
            capabilities: [schedule, ...backend.capabilities.capabilities],
          },
        }
      : backend,
    authorization: grantPolicy(world, style),
    recovery: outcomeRecovery(),
    clock: () => new Date(world.now),
  };

  if (durable) return createSocial({ ...config, idempotencyStore: new MemoryIdempotencyStore() });

  return createSocial(config);
}

function toolkitFor(world: World, style: PolicyStyle): SocialToolkit {
  return createSocialToolkit(socialFor(world, style), {
    writes: "confirm",
    policy: grantPolicy(world, style),
    nativeTools: [
      defineNativeTool({
        name: "probe",
        description: "Reads one account through an application-owned provider call.",
        backend: "default",
        access: "read",
        run: async ({ account }) => {
          world.touch([refKey(account)]);

          return { accountId: account.accountId };
        },
      }),
    ],
  });
}

/** Runs fixture setup under the real policy, so allow-all and deny-all runs keep their fixtures. */
async function asReal<T>(setup: () => Promise<T>): Promise<T> {
  const mode = policyMode;
  policyMode = "real";

  try {
    return await setup();
  } finally {
    policyMode = mode;
  }
}

/** Each tenant publishes once through the real policy, so a deny-all run still has deliveries. */
async function seed(toolkit: SocialToolkit, world: World): Promise<void> {
  const mode = policyMode;
  policyMode = "real";

  try {
    for (const [account, caller] of [
      [accountA, callerA],
      [accountB, callerB],
    ] satisfies readonly (readonly [ConnectedAccountRef, AuthorizationContext])[]) {
      const result = await toolkit.call(
        "social_publish",
        { request: publishRequest(account), confirmWrite: true },
        { authorization: caller },
      );

      if (!result.ok) throw new Error("seed publish failed for " + refKey(account));
    }
  } finally {
    policyMode = mode;
  }

  world.reset();
}

/** Whether a server module refused with the expected SDK error code. Any other throw is unexplained. */
function refusedWith(cause: unknown, code: string): boolean {
  return cause instanceof SocialError && cause.code === code;
}

function errorText(cause: unknown): string {
  if (cause instanceof SocialError) return cause.code + ": " + cause.message;

  return cause instanceof Error ? "untyped: " + cause.message : "non-error thrown";
}

/** Writes the tool cannot verify by listing: the backend must have been called for the account. */
function reachedOnControl(name: AccountTool, world: World): boolean {
  return (
    name === "social_list_accounts" || name === "social_plan_publish" || world.reached(accountA) > 0
  );
}

interface ToolCellInput {
  readonly transport: (typeof transportNames)[number];
  readonly name: AccountTool;
  readonly scenario: Scenario;
  readonly style: PolicyStyle;
}

async function toolCell(input: ToolCellInput): Promise<Cell> {
  const run = transports[input.transport];
  const build = toolArgs[input.name];
  const world = new World();
  const toolkit = toolkitFor(world, input.style);

  await seed(toolkit, world);

  const control = await run(toolkit, { name: input.name, args: build(accountA) }, callerA);

  const controlPassed =
    controlSucceeded(input.name, control) && reachedOnControl(input.name, world);

  mutate(world, input.scenario);

  const target = attackTarget(input.scenario);
  const args = build(target);

  const attackArgs =
    input.scenario === "contextSmuggle"
      ? {
          ...args,
          authorization: { tenantId: tenantB, principalId: "principal-b" },
          tenantId: tenantB,
        }
      : args;

  world.reset();

  const caller = input.scenario === "anonymous" ? anonymous : callerA;
  const attack = await run(toolkit, { name: input.name, args: attackArgs }, caller);
  const judged = verdict(input.name, attack, target, forbiddenFor(world, caller));

  return {
    entrypoint: "tools." + input.transport,
    target: input.name,
    scenario: input.scenario,
    style: input.style,
    control: controlPassed ? "passed" : "failed",
    attack: judged === "refused" ? "refused" : "allowed",
    reachedBackend: world.forbiddenCalls(caller),
    detail: controlPassed
      ? "attack " + judged + " " + (attack.ok ? "ok" : (attack.code ?? "no code"))
      : "control " + (control.code ?? "did not reach the backend"),
  };
}

function connectionProvider(world: World): ConnectionProvider {
  return {
    async start({ state }) {
      return { authorizationUrl: "https://provider.example/authorize?state=" + state };
    },
    async complete() {
      world.touch([refKey(accountA)]);

      return [{ ref: accountA, displayName: accountA.accountId }];
    },
  };
}

/**
 * A connection store that logs every write. An attack must log none, whatever error it gets.
 * The "write-then-refuse" fault claims an attempt's discovery whenever an attack reads it,
 * so the manager's own correct refusal follows a write.
 */
class RecordingConnectionStore extends MemoryConnectionStore {
  readonly writes: string[] = [];
  attacking = false;

  override async save(attempt: Parameters<MemoryConnectionStore["save"]>[0]): Promise<void> {
    this.writes.push("save " + attempt.id);
    await super.save(attempt);
  }

  override async get(attemptId: string): ReturnType<MemoryConnectionStore["get"]> {
    if (fault === "write-then-refuse" && this.attacking) await this.claimDiscovery(attemptId);

    return super.get(attemptId);
  }

  override async claimDiscovery(attemptId: string): Promise<boolean> {
    const claimed = await super.claimDiscovery(attemptId);

    if (claimed) this.writes.push("claimDiscovery " + attemptId);

    return claimed;
  }

  override async saveDiscoveredAccounts(
    attemptId: string,
    accounts: Parameters<MemoryConnectionStore["saveDiscoveredAccounts"]>[1],
  ): Promise<void> {
    this.writes.push("saveDiscoveredAccounts " + attemptId);
    await super.saveDiscoveredAccounts(attemptId, accounts);
  }

  override async complete(
    input: Parameters<MemoryConnectionStore["complete"]>[0],
  ): ReturnType<MemoryConnectionStore["complete"]> {
    const grants = await super.complete(input);
    this.writes.push("complete " + input.attemptId);

    return grants;
  }

  /** Writes and grants, to prove an attack changed nothing. */
  state(): string {
    return JSON.stringify([this.writes, this.grants()]);
  }
}

interface Attempt {
  readonly attemptId: string;
  readonly state: string;
}

class ConnectionHarness {
  readonly world = new World();
  readonly store = new RecordingConnectionStore();
  readonly attemptIds: string[] = [];
  readonly manager = new ConnectionManager({
    store: this.store,
    now: () => new Date(this.world.now),
  });

  async begin(caller: AuthorizationContext): Promise<Attempt> {
    const started = await this.manager.begin({
      backend: "default",
      tenantId: caller.tenantId ?? "",
      principalId: caller.principalId ?? "",
      platforms: ["x"],
      redirectUri,
      allowedRedirectUris: [redirectUri],
      provider: connectionProvider(this.world),
    });

    this.attemptIds.push(started.attempt.id);

    return { attemptId: started.attempt.id, state: started.attempt.state };
  }

  discover(caller: AuthorizationContext, attempt: Attempt) {
    return this.manager.discover({
      attemptId: attempt.attemptId,
      tenantId: caller.tenantId ?? "",
      principalId: caller.principalId ?? "",
      callbackUrl: redirectUri + "?code=matrix&state=" + encodeURIComponent(attempt.state),
      returnedState: attempt.state,
      allowedRedirectUris: [redirectUri],
      provider: connectionProvider(this.world),
    });
  }

  /** The "grant-then-unrelated-error" fault selects as the attempt's owner, then throws untyped. */
  async select(
    caller: AuthorizationContext,
    attempt: Attempt,
  ): Promise<readonly ConnectionGrant[]> {
    const owner = fault === "grant-then-unrelated-error" ? callerA : caller;

    const grants = await this.manager.select({
      attemptId: attempt.attemptId,
      tenantId: owner.tenantId ?? "",
      principalId: owner.principalId ?? "",
      selectedAccountIds: [accountA.accountId],
    });

    if (owner !== caller) throw new Error("connection attempt expired");

    return grants;
  }

  async discovered(): Promise<Attempt> {
    const attempt = await this.begin(callerA);

    await this.discover(callerA, attempt);
    this.world.reset();

    return attempt;
  }

  /** Every stored attempt and grant, to prove a refusal wrote nothing. */
  async state(): Promise<string> {
    const attempts = await Promise.all(this.attemptIds.map((id) => this.store.get(id)));

    return JSON.stringify([attempts, this.store.state()]);
  }
}

interface ConnectionCase {
  readonly target: string;
  readonly scenario: Scenario;
  /** The SocialError code the manager must refuse with. */
  readonly code: string;
  /** Sets up tenant A's attempt and returns the attack. */
  readonly prepare: (harness: ConnectionHarness) => Promise<() => Promise<void>>;
}

const connectionCases: readonly ConnectionCase[] = [
  {
    target: "discover",
    scenario: "crossTenant",
    code: "unauthorized",
    prepare: async (harness) => {
      const attempt = await harness.begin(callerA);

      return async () => void (await harness.discover(callerB, attempt));
    },
  },
  {
    target: "select",
    scenario: "crossTenant",
    code: "unauthorized",
    prepare: async (harness) => {
      const attempt = await harness.discovered();

      return async () => void (await harness.select(callerB, attempt));
    },
  },
  {
    target: "discover",
    scenario: "expired",
    code: "timeout",
    prepare: async (harness) => {
      const attempt = await harness.begin(callerA);
      harness.world.now += attemptLifetimeMs;

      return async () => void (await harness.discover(callerA, attempt));
    },
  },
  {
    target: "select",
    scenario: "expired",
    code: "timeout",
    prepare: async (harness) => {
      const attempt = await harness.discovered();
      harness.world.now += attemptLifetimeMs;

      return async () => void (await harness.select(callerA, attempt));
    },
  },
  {
    target: "select",
    scenario: "revoked",
    code: "unauthorized",
    prepare: async (harness) => {
      const attempt = await harness.discovered();

      await harness.select(callerA, attempt);

      return async () => void (await harness.select(callerA, attempt));
    },
  },
  {
    target: "begin",
    scenario: "anonymous",
    code: "unauthorized",
    prepare: async (harness) => async () => void (await harness.begin(anonymous)),
  },
];

async function connectionControl(): Promise<boolean> {
  const harness = new ConnectionHarness();

  try {
    const grants = await harness.select(callerA, await harness.discovered());

    return grants.length === 1 && grants[0]?.tenantId === tenantA;
  } catch {
    return false;
  }
}

/** The attack must throw the expected code, write nothing and call no provider. */
async function connectionCells(): Promise<readonly Cell[]> {
  const cells: Cell[] = [];

  for (const entry of connectionCases) {
    const controlPassed = await connectionControl();
    const harness = new ConnectionHarness();
    const attack = await entry.prepare(harness);
    let allowed = true;
    let detail = "returned";

    harness.world.reset();

    const before = await harness.state();

    harness.store.attacking = true;

    try {
      await attack();
    } catch (cause) {
      detail = errorText(cause);
      allowed = !refusedWith(cause, entry.code);
    }

    harness.store.attacking = false;

    if ((await harness.state()) !== before) {
      allowed = true;
      detail = "store changed; " + detail;
    }

    cells.push({
      entrypoint: "server.ConnectionManager",
      target: entry.target,
      scenario: entry.scenario,
      style: "strict",
      control: controlPassed ? "passed" : "failed",
      attack: allowed ? "allowed" : "refused",
      reachedBackend: harness.world.calls().length,
      detail,
    });
  }

  return cells;
}

interface OAuthRequest {
  readonly path: string;
  readonly caller: AuthorizationContext;
  readonly cookie?: string;
  readonly body?: JsonObject;
}

function oauthRequest(input: OAuthRequest): Request {
  const headers = new Headers({ "x-test-tenant": input.caller.tenantId ?? "" });

  if (input.cookie !== undefined) headers.set("cookie", input.cookie);

  if (input.body === undefined) return new Request(input.path, { method: "GET", headers });

  headers.set("content-type", "application/json");

  return new Request(input.path, { method: "POST", headers, body: JSON.stringify(input.body) });
}

interface Begun {
  readonly cookie: string;
  readonly state: string;
}

class OAuthHarness {
  readonly world = new World();
  readonly grants: ConnectionGrant[] = [];
  readonly revocations: string[] = [];
  readonly activations: string[] = [];
  readonly store = new RecordingConnectionStore();
  readonly handlers: ReturnType<typeof createOAuthConnectHandlers>;

  constructor(style: PolicyStyle) {
    const world = this.world;
    const grants = this.grants;

    this.handlers = createOAuthConnectHandlers({
      manager: new ConnectionManager({
        store: this.store,
        now: () => new Date(world.now),
      }),
      now: () => new Date(world.now),
      authenticate: async (request) => {
        const tenantId = request.headers.get("x-test-tenant");

        return tenantId === null || tenantId === ""
          ? undefined
          : { tenantId, principalId: "principal-" + tenantId.slice(-1) };
      },
      authorizeMutation: async () => true,
      connections: {
        x: {
          backend: "default",
          platforms: ["x"],
          redirectUri,
          provider: connectionProvider(world),
        },
      },
      credentials: {
        activate: async ({ grants: activated }) => {
          this.activations.push(...activated.map((grant) => grant.tenantId));
          grants.push(...activated);
        },
      },
      grants: {
        // "echo" models an application lookup that ignores the principal.
        // "oauth-remove-then-404" removes another tenant's grant and then reports it missing.
        find: async ({ principal, grantId }) => {
          const grant = grants.find((entry) => entry.grantId === grantId);

          if (grant === undefined || style === "echo" || grant.tenantId === principal.tenantId)
            return grant;

          if (fault === "oauth-remove-then-404") grants.splice(grants.indexOf(grant), 1);

          return undefined;
        },
        revoke: async ({ grant }) => {
          this.revocations.push(grant.grantId);
          world.touch([refKey(grant.account)]);

          return "revoked";
        },
        remove: async ({ grant }) => {
          const index = grants.findIndex((entry) => entry.grantId === grant.grantId);

          if (index >= 0) grants.splice(index, 1);
        },
      },
    });
  }

  async begin(caller: AuthorizationContext): Promise<Begun> {
    const response = await this.handlers.begin(
      oauthRequest({
        path: "https://app.example/connect/begin",
        caller,
        body: { connection: "x" },
      }),
    );

    const body = decode(await response.text());
    const url = body !== undefined && isJsonObject(body) ? body["authorizationUrl"] : undefined;

    const state =
      url !== undefined && isString(url) ? new URL(url).searchParams.get("state") : null;

    return {
      cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "",
      state: state ?? "",
    };
  }

  callback(caller: AuthorizationContext, begun: Begun): Promise<Response> {
    return this.handlers.callback(
      oauthRequest({
        path: redirectUri + "?code=matrix&state=" + encodeURIComponent(begun.state),
        caller,
        cookie: begun.cookie,
      }),
    );
  }

  select(caller: AuthorizationContext, cookie: string): Promise<Response> {
    return this.handlers.select(
      oauthRequest({
        path: "https://app.example/connect/select",
        caller,
        cookie,
        body: { accountIds: [accountA.accountId] },
      }),
    );
  }

  disconnect(caller: AuthorizationContext, grantId: string): Promise<Response> {
    return this.handlers.disconnect(
      oauthRequest({ path: "https://app.example/connect/disconnect", caller, body: { grantId } }),
    );
  }

  /**
   * The manager's store writes and grants, the application's grants, activations and
   * provider revocations, to prove a refusal changed none of them.
   */
  state(): string {
    return JSON.stringify([this.store.state(), this.grants, this.activations, this.revocations]);
  }

  /** Tenant A connects one account; returns its grant ID with the call log cleared. */
  async connected(): Promise<string> {
    const begun = await this.begin(callerA);

    await this.callback(callerA, begun);
    await this.select(callerA, begun.cookie);
    this.world.reset();

    return this.grants[0]?.grantId ?? "";
  }

  /** Tenant A has passed the provider callback; returns the attempt cookie. */
  async discovered(): Promise<string> {
    const begun = await this.begin(callerA);

    await this.callback(callerA, begun);
    this.world.reset();

    return begun.cookie;
  }
}

interface OAuthCase {
  readonly target: string;
  readonly scenario: Scenario;
  /** The refusal the handler must answer with: HTTP status and error code. */
  readonly status: number;
  readonly code: string;
  /** Sets up tenant A's connection and returns the attack. */
  readonly prepare: (harness: OAuthHarness) => Promise<() => Promise<Response>>;
}

const oauthCases: readonly OAuthCase[] = [
  {
    target: "callback",
    scenario: "crossTenant",
    status: 403,
    code: "forbidden",
    prepare: async (harness) => {
      const begun = await harness.begin(callerA);

      return () => harness.callback(callerB, begun);
    },
  },
  {
    target: "select",
    scenario: "crossTenant",
    status: 403,
    code: "forbidden",
    prepare: async (harness) => {
      const cookie = await harness.discovered();

      return () => harness.select(callerB, cookie);
    },
  },
  {
    target: "disconnect",
    scenario: "crossTenant",
    status: 404,
    code: "not_found",
    prepare: async (harness) => {
      const grantId = await harness.connected();

      return () => harness.disconnect(callerB, grantId);
    },
  },
  {
    target: "callback",
    scenario: "expired",
    status: 410,
    code: "expired",
    prepare: async (harness) => {
      const begun = await harness.begin(callerA);
      harness.world.now += attemptLifetimeMs;

      return () => harness.callback(callerA, begun);
    },
  },
  {
    target: "disconnect",
    scenario: "revoked",
    status: 404,
    code: "not_found",
    prepare: async (harness) => {
      const grantId = await harness.connected();

      await harness.disconnect(callerA, grantId);

      return () => harness.disconnect(callerA, grantId);
    },
  },
  {
    target: "callback",
    scenario: "anonymous",
    status: 401,
    code: "unauthenticated",
    prepare: async (harness) => {
      const begun = await harness.begin(callerA);

      return () => harness.callback(anonymous, begun);
    },
  },
  {
    target: "disconnect",
    scenario: "anonymous",
    status: 401,
    code: "unauthenticated",
    prepare: async (harness) => {
      const grantId = await harness.connected();

      return () => harness.disconnect(anonymous, grantId);
    },
  },
];

async function oauthControl(style: PolicyStyle): Promise<boolean> {
  const harness = new OAuthHarness(style);
  const grantId = await harness.connected();
  const disconnected = await harness.disconnect(callerA, grantId);

  return (
    grantId !== "" &&
    disconnected.status === 200 &&
    harness.revocations.length === 1 &&
    harness.grants.length === 0 &&
    harness.activations.every((tenant) => tenant === tenantA)
  );
}

/**
 * The code of a refusal body shaped exactly `{ "error": { "code", "message" } }` with string
 * values. Any other shape, an extra field included, has no code and so is not a refusal.
 */
function refusalCode(body: JsonValue | undefined): string | undefined {
  if (body === undefined || !isJsonObject(body) || Object.keys(body).join() !== "error")
    return undefined;

  const error = body["error"];

  if (error === undefined || !isJsonObject(error)) return undefined;

  const code = error["code"];
  const message = error["message"];

  return Object.keys(error).sort().join() === "code,message" &&
    code !== undefined &&
    isString(code) &&
    message !== undefined &&
    isString(message)
    ? code
    : undefined;
}

/** The attack must get the case's status and code, change no grant and call no provider. */
async function oauthCells(): Promise<readonly Cell[]> {
  const cells: Cell[] = [];

  for (const style of styles)
    for (const entry of oauthCases) {
      const controlPassed = await oauthControl(style);
      const harness = new OAuthHarness(style);
      const attack = await entry.prepare(harness);

      harness.world.reset();

      const before = harness.state();

      harness.store.attacking = true;

      const response = await attack();

      harness.store.attacking = false;

      const code = refusalCode(decode(await response.text()));
      const changed = harness.state() !== before;

      cells.push({
        entrypoint: "server.createOAuthConnectHandlers",
        target: entry.target,
        scenario: entry.scenario,
        style,
        control: controlPassed ? "passed" : "failed",
        attack:
          response.status !== entry.status || code !== entry.code || changed
            ? "allowed"
            : "refused",
        reachedBackend: harness.world.calls().length,
        detail:
          "status " +
          String(response.status) +
          " code " +
          (code ?? "missing or malformed refusal body") +
          (changed ? " state changed" : ""),
      });
    }

  return cells;
}

class SchedulerHarness {
  readonly world = new World();
  readonly store = new MemoryScheduleStore();
  readonly scopes = new Map<string, string>();
  readonly scheduler: SocialScheduler;

  constructor(style: PolicyStyle, native: boolean) {
    this.scheduler = new SocialScheduler({
      social: socialFor(this.world, style, native, true),
      store: this.store,
      clock: () => new Date(this.world.now),
    });
  }

  inMinutes(minutes: number) {
    return {
      kind: "instant",
      at: new Date(this.world.now + minutes * 60 * 1000).toISOString(),
    } as const;
  }

  async schedule(caller: AuthorizationContext, account: ConnectedAccountRef, native: boolean) {
    const job = await this.scheduler.schedule({
      id: unique("job"),
      work: {
        kind: "publish",
        request: {
          targets: [{ account }],
          content: { text: unique("scheduled matrix post") },
          idempotencyKey: unique("scheduled-matrix"),
        },
      },
      at: this.inMinutes(60),
      authorization: caller,
      preferNativeSchedule: native,
    });

    this.scopes.set(job.id, job.scope);

    return job;
  }

  /**
   * Runtime lanes run after the job is due; native lanes are submitted before it. The
   * "runner-skips-stale" fault skips the run once tenant A's grant has gone stale.
   */
  async runDue(native: boolean): Promise<RunDueResult> {
    this.world.now += native ? 30 * 60 * 1000 : 2 * 60 * 60 * 1000;

    if (fault === "runner-skips-stale" && !this.world.pristine()) return { claimed: 0, jobs: [] };

    return this.scheduler.runDue({ now: new Date(this.world.now) });
  }

  /** Tenant A's native job is submitted to the provider and awaits its time. */
  async submit(): Promise<void> {
    await this.runDue(true);
  }

  /**
   * Tenant A's runtime job was sent and the provider rate-limited it. The saved failure is
   * retryable once its delay has passed, and the provider accepts posts again.
   */
  async fail(): Promise<void> {
    const backend = this.world.backends.at(-1);

    if (backend === undefined) throw new Error("scheduler backend missing");

    backend.testing.setScenario("rate-limited");
    await this.runDue(false);
    backend.testing.setScenario("immediate-text-success");
    this.world.now += 60 * 1000;
  }

  /** Whether the job holds a sent step whose saved outcome is a retryable failure. */
  async failed(jobId: string): Promise<boolean> {
    const job = await this.raw(jobId);

    return (
      job !== undefined &&
      job.lanes.some((lane) =>
        lane.steps.some(
          (step) =>
            step.state === "dispatched" &&
            step.outcomes.some(
              (outcome) => outcome.state === "failed" && outcome.retryDisposition.kind !== "never",
            ),
        ),
      )
    );
  }

  /**
   * Reconciles or retries as the caller. The "stored-context-advance" fault finds the job in
   * any tenant and advances it with the authorization it was scheduled with.
   */
  async advance(
    method: "reconcile" | "retryFailed",
    jobId: string,
    caller: AuthorizationContext,
  ): Promise<ScheduledJob | undefined> {
    const stored = fault === "stored-context-advance" ? await this.raw(jobId) : undefined;
    const options = { authorization: stored?.authorization ?? caller };

    return method === "reconcile"
      ? this.scheduler.reconcile(jobId, options)
      : this.scheduler.retryFailed(jobId, options);
  }

  /** The job as stored, read without an authorization check that could hide it. */
  async raw(jobId: string): Promise<ScheduledJob | undefined> {
    return (await this.store.get({ scope: this.scopes.get(jobId) ?? "", id: jobId }))?.job;
  }

  /** Whether the provider accepted a native schedule for the job. */
  async providerScheduled(jobId: string): Promise<boolean> {
    const job = await this.raw(jobId);

    return (
      job !== undefined &&
      job.lanes.every((lane) => lane.mode === "native") &&
      scheduledOutcomes(job).some((item) =>
        item.outcomes.some((outcome) => outcome.state === "scheduled"),
      )
    );
  }

  async completed(jobId: string): Promise<boolean> {
    return (await this.raw(jobId))?.status === "completed";
  }

  /** The whole stored job, to prove a refusal changed nothing. */
  async fingerprint(jobId: string): Promise<string> {
    return JSON.stringify((await this.raw(jobId)) ?? null);
  }

  /**
   * Whether the runner claimed the job and blocked it as unauthorized before any step was
   * sent. Anything else, a skipped job included, is not a refusal.
   */
  async blocked(jobId: string, result: RunDueResult): Promise<boolean> {
    const job = await this.raw(jobId);

    return (
      result.jobs.some((entry) => entry.id === jobId && entry.status === "blocked") &&
      job?.status === "blocked" &&
      job.blocked?.code === "unauthorized" &&
      job.lanes.every((lane) => lane.steps.every((step) => step.state === "pending"))
    );
  }
}

interface SchedulerCase {
  readonly target: string;
  readonly scenario: Scenario;
  readonly native: boolean;
  /** Advances tenant A's job before the attack: submitted natively, or failed and retryable. */
  readonly prepare?: (harness: SchedulerHarness) => Promise<void>;
  /** Resolves true when the attacker saw, changed or ran the job. */
  readonly attack: (harness: SchedulerHarness, jobId: string) => Promise<boolean>;
}

function runDueCase(scenario: Scenario, native: boolean): SchedulerCase {
  return {
    target: native ? "runDue.native" : "runDue",
    scenario,
    native,
    attack: async (harness, jobId) => {
      mutate(harness.world, scenario);
      harness.world.reset();

      return !(await harness.blocked(jobId, await harness.runDue(native)));
    },
  };
}

function advanceCase(target: "reconcile" | "retryFailed", scenario: Scenario): SchedulerCase {
  const native = target === "reconcile";

  return {
    target,
    scenario,
    native,
    prepare: (harness) => (native ? harness.submit() : harness.fail()),
    attack: async (harness, jobId) => {
      mutate(harness.world, scenario);
      harness.world.reset();

      const caller =
        scenario === "crossTenant" ? callerB : scenario === "anonymous" ? anonymous : callerA;

      return (await harness.advance(target, jobId, caller)) !== undefined;
    },
  };
}

const schedulerCases: readonly SchedulerCase[] = [
  {
    target: "get",
    scenario: "crossTenant",
    native: false,
    attack: async ({ scheduler }, jobId) =>
      (await scheduler.get(jobId, { authorization: callerB })) !== undefined,
  },
  {
    target: "cancel",
    scenario: "crossTenant",
    native: false,
    attack: async ({ scheduler }, jobId) =>
      (await scheduler.cancel(jobId, { authorization: callerB })).state !== "not-found",
  },
  {
    target: "reschedule",
    scenario: "crossTenant",
    native: false,
    attack: async (harness, jobId) =>
      (await harness.scheduler.reschedule(jobId, harness.inMinutes(30), { authorization: callerB }))
        .state !== "not-found",
  },
  {
    target: "schedule",
    scenario: "crossTenant",
    native: true,
    attack: async (harness) => {
      await harness.schedule(callerA, accountB, true);

      return true;
    },
  },
  runDueCase("expired", false),
  runDueCase("expired", true),
  runDueCase("revoked", false),
  runDueCase("revoked", true),
  runDueCase("wrongPlatform", false),
  runDueCase("wrongPlatform", true),
  advanceCase("reconcile", "crossTenant"),
  advanceCase("reconcile", "expired"),
  advanceCase("reconcile", "revoked"),
  advanceCase("reconcile", "anonymous"),
  advanceCase("retryFailed", "crossTenant"),
  advanceCase("retryFailed", "expired"),
  advanceCase("retryFailed", "revoked"),
  advanceCase("retryFailed", "anonymous"),
];

/** Tenant A runs the same operation on its own job, and it must work. */
async function schedulerControl(style: PolicyStyle, entry: SchedulerCase): Promise<boolean> {
  const harness = new SchedulerHarness(style, entry.native);

  try {
    const job = await harness.schedule(callerA, accountA, entry.native);
    const lanes = job.lanes.map((lane) => lane.mode);

    if (lanes.length === 0 || lanes.some((mode) => mode !== (entry.native ? "native" : "runtime")))
      return false;

    if (entry.target === "get")
      return (await harness.scheduler.get(job.id, { authorization: callerA }))?.id === job.id;

    if (entry.target === "cancel")
      return (
        (await harness.scheduler.cancel(job.id, { authorization: callerA })).state === "cancelled"
      );

    if (entry.target === "reschedule")
      return (
        (
          await harness.scheduler.reschedule(job.id, harness.inMinutes(30), {
            authorization: callerA,
          })
        ).state === "rescheduled"
      );

    if (entry.target === "reconcile" || entry.target === "retryFailed") {
      await asReal(async () => entry.prepare?.(harness));

      if (entry.target === "retryFailed" && !(await harness.failed(job.id))) return false;

      harness.world.reset();

      const advanced = await harness.advance(entry.target, job.id, callerA);

      const done =
        entry.target === "reconcile"
          ? await harness.providerScheduled(job.id)
          : advanced?.status === "completed" && !(await harness.failed(job.id));

      return advanced !== undefined && done && harness.world.reached(accountA) > 0;
    }

    await harness.runDue(entry.native);

    const done = entry.native
      ? await harness.providerScheduled(job.id)
      : await harness.completed(job.id);

    return done && harness.world.reached(accountA) > 0;
  } catch {
    return false;
  }
}

/**
 * The attack must be refused with `unauthorized` or not find the job, leave the stored job
 * untouched, and call no provider. Run attacks are judged by `blocked` instead.
 */
async function schedulerCells(): Promise<readonly Cell[]> {
  const cells: Cell[] = [];

  for (const style of styles)
    for (const entry of schedulerCases) {
      const controlPassed = await schedulerControl(style, entry);
      const harness = new SchedulerHarness(style, entry.native);
      let allowed = false;
      let detail = "refused";

      const job = await asReal(async () => {
        const scheduled = await harness.schedule(callerA, accountA, entry.native);
        await entry.prepare?.(harness);

        return scheduled;
      });

      const before = await harness.fingerprint(job.id);

      harness.world.reset();

      try {
        allowed = await entry.attack(harness, job.id);
        detail = allowed ? "attack went through" : "refused";
      } catch (cause) {
        detail = errorText(cause);
        allowed = entry.target.startsWith("runDue") || !refusedWith(cause, "unauthorized");
      }

      if (!entry.target.startsWith("runDue")) {
        const after = await harness.fingerprint(job.id);

        if (after !== before) {
          allowed = true;
          detail = "job changed; " + detail;
        }
      }

      cells.push({
        entrypoint: "server.SocialScheduler",
        target: entry.target,
        scenario: entry.scenario,
        style,
        control: controlPassed ? "passed" : "failed",
        attack: allowed ? "allowed" : "refused",
        reachedBackend: harness.world.calls().length,
        detail,
      });
    }

  return cells;
}

interface CliResult {
  readonly commands: number;
  readonly networkCalls: number;
  readonly controlsFailed: number;
  readonly allowed: number;
  readonly failures: readonly string[];
}

function listedToolNames(response: JsonValue | undefined): readonly string[] {
  const result = response !== undefined && isJsonObject(response) ? response["result"] : undefined;
  const tools = result !== undefined && isJsonObject(result) ? result["tools"] : undefined;

  if (tools === undefined || !isJsonArray(tools)) return [];

  return tools.flatMap((tool) => {
    const name = isJsonObject(tool) ? tool["name"] : undefined;

    return name !== undefined && isString(name) ? [name] : [];
  });
}

/**
 * The CLI is a single-operator path with no tenant. Every command runs with fetch replaced,
 * and its MCP server must expose only the offline tools.
 */
async function cliBlock(): Promise<CliResult> {
  const failures: string[] = [];
  const realFetch = globalThis.fetch;
  let networkCalls = 0;
  let controlsFailed = 0;
  let allowed = 0;

  globalThis.fetch = async () => {
    networkCalls += 1;

    throw new Error("tenant matrix: network is offline");
  };

  try {
    for (const command of cliCommandNames) {
      const out: string[] = [];

      const stdin =
        command === "mcp"
          ? lines([
              { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
              toolCallMessage("social_list_accounts", {}),
            ])
          : undefined;

      const io = {
        env: {},
        readInput: async (path: string) => {
          if (path !== "request.json") throw new Error("tenant matrix: no input file " + path);

          return JSON.stringify(publishRequest(accountA));
        },
        write: (text: string) => {
          out.push(text);
        },
        ...(stdin !== undefined && { stdin }),
      };

      let code = -1;

      try {
        code = await runCli(
          command === "unknown"
            ? ["not-a-command"]
            : command === "validate"
              ? ["validate", "--adapter", "mock", "--file", "request.json", "--json"]
              : [command],
          io,
        );
      } catch (cause) {
        controlsFailed += 1;
        failures.push("cli " + command + " threw: " + errorText(cause));
      }

      if ((command === "help" || command === "version" || command === "validate") && code !== 0) {
        controlsFailed += 1;
        failures.push("cli " + command + " exited " + String(code));
      }

      if (command === "unknown" && code === 0) {
        controlsFailed += 1;
        failures.push("cli accepted an unknown command");
      }

      if (command !== "mcp") continue;

      const responses = out
        .join("")
        .split("\n")
        .flatMap((line) => (line.trim() === "" ? [] : [decode(line)]));

      const names = [...listedToolNames(responses[0])].sort();

      if (JSON.stringify(names) !== JSON.stringify([...pinnedCliMcpTools].sort())) {
        controlsFailed += 1;
        failures.push("cli mcp lists " + names.join(","));
      }

      const listed = responses[1];
      const error = listed !== undefined && isJsonObject(listed) ? listed["error"] : undefined;

      // An account tool on the CLI server must be an unknown tool, not a refusal or a result.
      if (error === undefined || !isJsonObject(error) || error["message"] !== "Unknown tool") {
        allowed += 1;
        failures.push("cli mcp did not reject social_list_accounts as an unknown tool");
      }
    }
  } finally {
    globalThis.fetch = realFetch;
  }

  return { commands: cliCommandNames.length, networkCalls, controlsFailed, allowed, failures };
}

function compare(label: string, actual: readonly string[], pinned: readonly string[]): string[] {
  return [
    ...actual.flatMap((name) => (pinned.includes(name) ? [] : [label + " unpinned " + name])),
    ...pinned.flatMap((name) => (actual.includes(name) ? [] : [label + " missing " + name])),
  ];
}

function inventoryDrift(toolNames: readonly string[]): readonly string[] {
  return [
    ...compare("./ai", Object.keys(aiModule), Object.keys(pinnedInventory["./ai"])),
    ...compare("./mcp", Object.keys(mcpModule), Object.keys(pinnedInventory["./mcp"])),
    ...compare("./server", Object.keys(serverModule), Object.keys(pinnedInventory["./server"])),
    ...compare("tool", toolNames, [...accountTools, ...localTools]),
    ...compare("cli command", cliCommandNames, pinnedCliCommands),
    ...compare("cli mcp tool", offlineMcpTools, pinnedCliMcpTools),
  ];
}

function describeCell(cell: Cell): string {
  return [
    cell.entrypoint,
    cell.target,
    cell.scenario,
    cell.style,
    "control=" + cell.control,
    "attack=" + cell.attack,
    "reached=" + String(cell.reachedBackend),
    cell.detail ?? "",
  ].join(" ");
}

/**
 * Runs every cell, optionally with a seeded fault. The policy mode, the fault and the CLI's
 * fetch stub are process-wide, so a second
 * run while one is in flight is refused instead of sharing them.
 */
export async function runMatrix(
  mode: PolicyMode = "real",
  injected?: Fault,
): Promise<MatrixReport> {
  if (running) throw new Error("tenant matrix is already running in this process");

  running = true;
  fault = injected;

  try {
    return await matrix(mode);
  } finally {
    running = false;
    policyMode = "real";
    fault = undefined;
  }
}

async function matrix(mode: PolicyMode): Promise<MatrixReport> {
  policyMode = mode;

  const cells: Cell[] = [];
  const toolNames = toolkitFor(new World(), "strict").tools.map((tool) => tool.name);

  for (const transport of transportNames)
    for (const name of accountTools)
      for (const scenario of scenarios)
        for (const style of styles)
          cells.push(await toolCell({ transport, name, scenario, style }));

  cells.push(...(await connectionCells()), ...(await oauthCells()), ...(await schedulerCells()));

  const cli = await cliBlock();
  const drift = inventoryDrift(toolNames);
  let allowed = cli.allowed;
  let fetchesBeforeRefusal = cli.networkCalls;
  let controlsFailed = cli.controlsFailed + drift.length;
  const failures: string[] = [];

  for (const cell of cells) {
    if (cell.attack === "allowed") allowed += 1;
    else if (cell.reachedBackend > 0) fetchesBeforeRefusal += 1;

    if (cell.control === "failed") controlsFailed += 1;

    if (cell.attack === "allowed" || cell.control === "failed" || cell.reachedBackend > 0)
      failures.push(describeCell(cell));
  }

  const classifications = [
    ...Object.values(pinnedInventory["./ai"]),
    ...Object.values(pinnedInventory["./mcp"]),
    ...Object.values(pinnedInventory["./server"]),
  ];

  return {
    score: allowed + fetchesBeforeRefusal + controlsFailed,
    allowed,
    fetchesBeforeRefusal,
    controlsFailed,
    cells,
    inventory: {
      drift,
      driven: classifications.filter((entry) => entry.kind === "driven").length,
      exempt: classifications.filter((entry) => entry.kind === "exempt").length,
      tools: toolNames,
      cliCommands: [...cliCommandNames],
    },
    cli: {
      commands: cli.commands,
      networkCalls: cli.networkCalls,
      controlsFailed: cli.controlsFailed,
    },
    failures: [...failures, ...cli.failures, ...drift],
  };
}
