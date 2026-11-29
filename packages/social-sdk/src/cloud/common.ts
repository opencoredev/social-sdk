import { requestBudget } from "../transport/budget.js";
import type { ManagedMediaStore } from "./media.js";
import { SocialError } from "../core/errors.js";
import type {
  AdapterOperationContext,
  CapabilityDeclaration,
  CapabilityConstraints,
  CapabilityMediaSource,
  CapabilityManifest,
  ConnectedAccountRef,
  JsonObject,
  JsonValue,
  KnownPlatform,
  Platform,
  PreparationIssue,
  PreparedPublishTarget,
} from "../core/types.js";
import { createHttp, HttpError, type HttpExchange, type HttpOptions } from "../transport/http.js";
import { httpSocialError, providerErrorDecoder } from "../transport/provider-errors.js";
import { isJsonValue } from "../transport/json.js";
import { httpsUrl } from "../transport/upload.js";
import { definedFields } from "../core/fields.js";
import {
  isBoolean,
  isJsonArray,
  isJsonObject,
  isString,
  object,
  type JsonField,
} from "../transport/validation.js";

/**
 * What to do with a connected account on a network Social SDK has no `KnownPlatform` for.
 * `skip` leaves it out of account listings. `include` lists it under the provider's own
 * identifier, lowercased, so it can be read and referenced. Publishing still needs a platform
 * the backend documents.
 */
export type UnknownPlatforms = "skip" | "include";

export interface ManagedOptions extends HttpOptions {
  readonly apiKey: string;
  readonly mediaStore?: ManagedMediaStore;
  readonly webhookSecret?: string;
  readonly clock?: () => Date;
  readonly uploadHostAllowed?: (hostname: string) => boolean;
  /** Defaults to `skip`, which leaves accounts on unrecognized networks out of listings. */
  readonly unknownPlatforms?: UnknownPlatforms;
}

export type ManagedProvider = "zernio" | "post-for-me" | "postfast" | "postiz" | "buffer";

export const corePlatforms = [
  "x",
  "threads",
  "bluesky",
  "youtube",
  "tiktok",
  "instagram",
  "linkedin",
  "facebook",
] as const satisfies readonly KnownPlatform[];

const knownPlatformList = [
  ...corePlatforms,
  "pinterest",
  "reddit",
  "mastodon",
  "telegram",
  "discord",
  "google-business",
  "snapchat",
  "whatsapp",
  "twitch",
] as const satisfies readonly KnownPlatform[];

/**
 * Paged document types (PDF, PPT, PPTX, DOC, DOCX) listed by LinkedIn's Documents API
 * (checked 2026-09-24, version 202609).
 */
export const documentMimeTypes: readonly string[] = [
  "application/pdf",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

/** Platforms Zernio documents for publishing. */
export const zernioPlatforms: readonly KnownPlatform[] = [
  ...corePlatforms,
  "pinterest",
  "reddit",
  "telegram",
  "discord",
  "google-business",
  "snapchat",
];

export function isKnownPlatform(value: string): value is KnownPlatform {
  const known: readonly string[] = knownPlatformList;

  return known.includes(value);
}

const platformAliases = new Map<string, KnownPlatform>([
  ["twitter", "x"],
  ["gmb", "google-business"],
  ["googlebusiness", "google-business"],
  ["google_business", "google-business"],
  ["google_business_profile", "google-business"],
  ["google-business-profile", "google-business"],
  ["googlebusinessprofile", "google-business"],
]);

/** Lowercase a provider's platform identifier and resolve its aliases to the SDK slug. */
export function normalizePlatform(value: string): Platform {
  const slug = value.trim().toLowerCase();

  return platformAliases.get(slug) ?? slug;
}

/**
 * Resolve a provider identifier through the backend's own table first, so a backend can name its
 * variants (`tiktok-business`). Anything else is skipped, or kept under its own name when the
 * caller opted in with `unknownPlatforms: "include"`.
 */
export function mappedPlatform(
  table: ReadonlyMap<string, Platform>,
  identifier: string,
  options: Pick<ManagedOptions, "unknownPlatforms">,
): Platform | undefined {
  const mapped = table.get(identifier);

  if (mapped !== undefined) return mapped;

  const slug = normalizePlatform(identifier);

  if (slug === "") return undefined;

  return isKnownPlatform(slug) || options.unknownPlatforms === "include" ? slug : undefined;
}

export function platform(
  value: JsonField,
  options: Pick<ManagedOptions, "unknownPlatforms"> = {},
): Platform {
  const slug = isString(value) ? normalizePlatform(value) : "";

  if (slug !== "" && (isKnownPlatform(slug) || options.unknownPlatforms === "include")) return slug;

  throw new SocialError({
    code: "unsupported_capability",
    operation: "accounts.read",
    message: "The provider returned a platform outside this adapter's selected support.",
  });
}

/** True when a provider's platform identifier names this SDK platform. */
export function samePlatform(identifier: JsonField, slug: Platform): boolean {
  return isString(identifier) && normalizePlatform(identifier) === slug;
}

/** Post for Me lists TikTok Business accounts as `tiktok_business`; both publish as TikTok. */
export function postForMePlatform(identifier: JsonField): JsonField {
  return identifier === "tiktok_business" ? "tiktok" : identifier;
}

/** Zernio names X "twitter" and Google Business Profile "googlebusiness". */
export function zernioPlatform(value: string): string {
  return value === "x" ? "twitter" : value === "google-business" ? "googlebusiness" : value;
}

/** `r/name`, `/r/name/` and `name` all name the same subreddit. */
export function subredditName(value: string): string {
  return value
    .trim()
    .replace(/^\/?r\//i, "")
    .replace(/\/+$/, "");
}

/** How a provider expects its server-side API key. Defaults to a bearer token. */
export type ManagedAuthHeader = (apiKey: string) => readonly [name: string, value: string];

const bearer: ManagedAuthHeader = (apiKey) => ["Authorization", `Bearer ${apiKey}`];

/**
 * Like `managedHttp`, but each call resolves to the success status and body, for writes whose
 * documented success is a status code such as 204 rather than a resource.
 */
export function managedHttpExchange(
  origin: string,
  options: ManagedOptions,
  authHeader: ManagedAuthHeader = bearer,
) {
  if (!options.apiKey.trim())
    throw new SocialError({
      code: "invalid_config",
      operation: "createAdapter",
      message: "Configure the selected provider's server-side API key.",
    });
  const http = createHttp(options);

  return async (
    path: string,
    context: AdapterOperationContext,
    body?: JsonObject | FormData | Blob,
    /** A list value repeats the parameter once per entry (`?id=a&id=b`). */
    query: Readonly<Record<string, string | readonly string[]>> = {},
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = body === undefined ? "GET" : "POST",
    extraHeaders: Readonly<Record<string, string>> = {},
  ): Promise<HttpExchange> => {
    const url = new URL(origin + path);

    for (const [key, value] of Object.entries(query))
      if (isString(value)) url.searchParams.set(key, value);
      else for (const entry of value) url.searchParams.append(key, entry);

    const form = body instanceof FormData;
    // Raw bytes, such as a Reels upload, are sent as-is.
    const bytes = body instanceof Blob;

    // Fetch sets the multipart boundary itself.
    const headers = new Headers(
      form ? {} : { "Content-Type": bytes ? "application/octet-stream" : "application/json" },
    );

    for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
    headers.set(...authHeader(options.apiKey));

    // Zernio documents Idempotency-Key replay protection for create requests.
    if (context.targetIdempotencyKey && origin.includes("zernio.com"))
      headers.set("Idempotency-Key", context.targetIdempotencyKey);

    try {
      return await http.exchange({
        url,
        decodeErrorBody: providerErrorDecoder(origin, path),
        headers,
        timeoutMs: requestBudget(context, { write: method !== "GET" }),
        method,
        ...definedFields({
          body: body === undefined || form || bytes ? body : JSON.stringify(body),
          signal: context.signal,
        }),
        maxAttempts: method === "GET" ? Math.min(5, context.retryBudget.maxAttempts) : 1,
      });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;

      throw httpSocialError(error, path, method, context);
    }
  };
}

export function managedHttp(
  origin: string,
  options: ManagedOptions,
  authHeader: ManagedAuthHeader = bearer,
) {
  const exchange = managedHttpExchange(origin, options, authHeader);

  return async (...args: Parameters<typeof exchange>): Promise<JsonValue> =>
    (await exchange(...args)).body;
}

/**
 * Decode the answer to a dispatched write inside the uncertain-write boundary. The request's
 * own errors keep their classification: an HTTP error status stays a definite failure. Once the
 * write got a 2xx, a body the decoder throws on cannot prove what happened, so it is
 * `ambiguous_outcome` with `reconcile-first`. A `SocialError` the decoder raises on purpose,
 * such as a provider's stated rejection or its own unconfirmed error, is kept.
 */
export async function acknowledged<T>(
  operation: string,
  sent: Promise<JsonValue>,
  decode: (body: JsonValue) => T,
): Promise<T> {
  const body = await sent;

  try {
    return decode(body);
  } catch (error) {
    if (error instanceof SocialError) throw error;

    throw new SocialError({
      code: "ambiguous_outcome",
      operation,
      message: "The provider did not confirm the change. Reconcile before retrying.",
      retryDisposition: { kind: "reconcile-first" },
    });
  }
}

export type PublishFormats = (platform: KnownPlatform) => CapabilityDeclaration["formats"];

export const publishFormats: PublishFormats = (platform) => {
  if (platform === "youtube" || platform === "snapchat") return ["video"];

  if (platform === "instagram" || platform === "tiktok" || platform === "pinterest")
    return ["image", "video", "carousel"];

  if (platform === "twitch") return ["text"];

  return ["text", "image", "video", "carousel"];
};

/** The default formats plus `document` on LinkedIn, for backends that publish LinkedIn documents. */
export const linkedinDocumentFormats: PublishFormats = (platform) =>
  platform === "linkedin"
    ? [...(publishFormats(platform) ?? []), "document"]
    : publishFormats(platform);

const managedEligibility = [
  "A connected account returned by the managed provider is required.",
] as const;

const managedApproval = [
  "Provider account eligibility and application approval are checked by the managed provider.",
] as const;

export function managedConstraints(
  operation: string,
  mediaSources?: readonly CapabilityMediaSource[],
): CapabilityConstraints {
  return {
    approval: managedApproval,
    ...definedFields({
      eligibility:
        operation === "accounts.read" || operation === "webhooks.verify"
          ? undefined
          : managedEligibility,
      mediaSources,
    }),
  };
}

export type CapabilityConstraintsFor = (
  platform: KnownPlatform,
  operation: string,
) => CapabilityConstraints;

export function capabilityManifest(
  backend: ManagedProvider,
  platforms: readonly KnownPlatform[],
  apiRevision: string,
  operations: readonly string[],
  formats: PublishFormats = publishFormats,
  constraintsFor: CapabilityConstraintsFor = (_platform, operation) =>
    managedConstraints(operation),
  platformNotes: Partial<Record<Platform, string>> = {},
): CapabilityManifest {
  return {
    schemaVersion: 1,
    backend,
    apiRevision,
    runtime: ["node22", "node24", "bun"],
    capabilities: [
      {
        platform: "*",
        operation: "accounts.read",
        availability: "available",
        surface: "normalized",
        constraints: { approval: managedApproval },
      },
      ...platforms.flatMap((platform) =>
        operations.map((operation) => ({
          platform,
          operation,
          availability: "available" as const,
          surface: "normalized" as const,
          ...definedFields({
            formats: operation === "posts.publish" ? formats(platform) : undefined,
            constraints: constraintsFor(platform, operation),
          }),
          notes: [
            "Contract implementation; live account verification and provider/platform eligibility are separate.",
            platformNotes[platform],
          ]
            .filter((value): value is string => value !== undefined)
            .join(" "),
        })),
      ),
    ],
  };
}

export function optionsObject(target: PreparedPublishTarget): JsonObject {
  const options = target.options;

  if (options === undefined) return {};

  // Reject exactly as `object` does, including options with members JSON cannot represent.
  if (!isJsonValue(options))
    throw new HttpError("Upstream response must be an object.", "invalid-response", true);

  return object(options);
}

/**
 * What one managed adapter publishes and maps beyond the shared publish checks. Each adapter
 * declares its own, so an adapter's bundle carries no other provider's rules.
 */
export interface ManagedPublishRules {
  /**
   * Platforms the backend documents for publishing. Accounts on other known platforms are still
   * listed, but `prepareTarget` rejects them.
   */
  readonly platforms: readonly KnownPlatform[];
  /** Option keys the adapter maps beyond the shared ones, by platform. */
  readonly optionKeys?: Partial<Record<Platform, readonly string[]>>;
  /** X reply audiences the backend documents beyond everyone, following and mentionedUsers. */
  readonly replyAudiences?: readonly string[];
  /** True where the backend documents publishing a reply to an existing native post. */
  readonly replies?: (target: Pick<PreparedPublishTarget, "account">) => boolean;
  /** The backend takes no TikTok consent, privacy, interaction or disclosure choices. */
  readonly withoutTiktokChoices?: boolean;
  /**
   * Further TikTok option checks, run after the shared ones on the same options and media.
   * `video` is true for a post with exactly one attachment, a video.
   */
  readonly tiktokChecks?: (check: {
    readonly target: PreparedPublishTarget;
    readonly config: JsonObject;
    readonly media: NonNullable<PreparedPublishTarget["content"]["media"]>;
    readonly video: boolean;
    readonly fail: (code: string, message: string) => void;
  }) => void;
  /**
   * Stricter rules for options the shared checks treat as optional text, by issue code: the
   * failure message for the option's non-empty text value, or `undefined` when it passes. A
   * `pinterest.board` rule replaces the optional check; the others run before it.
   */
  readonly requiredText?: Readonly<
    Record<string, (value: string | undefined) => string | undefined>
  >;
}

/** TikTok consent, privacy, interaction, disclosure and draft choices, for backends that take them. */
export const tiktokChoiceKeys: readonly string[] = [
  "privacy",
  "consentGiven",
  "disableComments",
  "disableDuet",
  "disableStitch",
  "brandedContent",
  "ownBrand",
  "draft",
];

/** Rejects a missing Pinterest board, for backends that need one to publish. */
export const requirePinterestBoard = (board: string | undefined): string | undefined =>
  board === undefined ? "Select the Pinterest board by its ID before publishing." : undefined;

const sharedOptionKeys: Partial<Record<Platform, readonly string[]>> = {
  pinterest: ["boardId", "link"],
  reddit: ["subreddit", "title"],
  discord: ["channelId"],
  snapchat: ["contentType"],
  youtube: ["title", "visibility", "madeForKids"],
  instagram: ["shareToFeed"],
  tiktok: ["aiGenerated"],
};

/** Every accepted normalized option has an intentional provider mapping. */
export function managedOptionIssues(
  target: PreparedPublishTarget,
  rules: ManagedPublishRules,
): PreparationIssue[] {
  const config = optionsObject(target);

  const issues: PreparationIssue[] = [];

  const fail = (code: string, message: string) =>
    issues.push({ code, message, severity: "error", targetIndex: target.targetIndex });

  const allowed = [
    ...(sharedOptionKeys[target.account.platform] ?? []),
    ...(rules.optionKeys?.[target.account.platform] ?? []),
  ];

  if (Object.keys(config).some((key) => !allowed.includes(key)))
    fail(
      "options.unmapped",
      "A supplied platform option has no verified mapping in this managed adapter.",
    );

  for (const key of [
    "shareToFeed",
    "madeForKids",
    "consentGiven",
    "disableComments",
    "disableDuet",
    "disableStitch",
    "brandedContent",
    "ownBrand",
    "aiGenerated",
    "draft",
    "nsfw",
    "isShort",
  ]) {
    if (config[key] !== undefined && !isBoolean(config[key]))
      fail(
        "options.boolean",
        "Consent, audience, interaction and disclosure choices must be booleans.",
      );
  }

  if (
    config["replySettings"] !== undefined &&
    !["everyone", "following", "mentionedUsers", ...(rules.replyAudiences ?? [])].includes(
      String(config["replySettings"]),
    )
  )
    fail("x.reply_settings", "Select a supported reply setting explicitly.");

  const text = (key: string) => {
    const value = config[key];

    return isString(value) && value.trim() !== "" ? value : undefined;
  };

  const optionalText = (key: string, code: string) => {
    const required = rules.requiredText?.[code]?.(text(key));

    if (required !== undefined) fail(code, required);
    else if (config[key] !== undefined && text(key) === undefined)
      fail(code, `${key} must be a non-empty string when set.`);
  };

  const publicLink = (key: string, code: string) => {
    const value = text(key);

    if (value === undefined) return;

    try {
      httpsUrl(value);
    } catch {
      fail(code, `${key} must be a public HTTPS URL.`);
    }
  };

  if (target.account.platform === "pinterest") {
    const board = text("boardId");
    const boardRule = rules.requiredText?.["pinterest.board"];

    if (boardRule === undefined) optionalText("boardId", "pinterest.board");
    else {
      const boardIssue = boardRule(board);

      if (boardIssue !== undefined) fail("pinterest.board", boardIssue);
    }

    optionalText("title", "pinterest.title");

    if ((text("title")?.length ?? 0) > 100)
      fail("pinterest.title", "Pinterest pin titles are limited to 100 characters.");
    publicLink("link", "pinterest.link");
  }

  if (target.account.platform === "reddit") {
    if (text("subreddit") === undefined)
      fail("reddit.subreddit", "Select the subreddit to post to.");

    optionalText("title", "reddit.title");

    if ((text("title")?.length ?? 0) > 300)
      fail("reddit.title", "Reddit titles are limited to 300 characters.");
    optionalText("flairId", "reddit.flair");
  }

  if (target.account.platform === "discord" && text("channelId") === undefined)
    fail("discord.channel", "Select the Discord channel ID to post to.");

  if (target.account.platform === "google-business")
    optionalText("locationId", "google_business.location");

  if (
    target.account.platform === "snapchat" &&
    config["contentType"] !== undefined &&
    !["story", "saved_story", "spotlight"].includes(String(config["contentType"]))
  )
    fail("snapchat.content_type", "Select story, saved_story, or spotlight.");

  if (target.account.platform === "tiktok") {
    if (!rules.withoutTiktokChoices) {
      for (const key of [
        "disableComments",
        "disableDuet",
        "disableStitch",
        "brandedContent",
        "ownBrand",
        "aiGenerated",
        "draft",
      ])
        if (!isBoolean(config[key]))
          fail(
            "tiktok.explicit_choice",
            "Select every interaction, disclosure, AI-content and draft/direct-post choice before submission.",
          );

      if (config["brandedContent"] === true && config["privacy"] === "SELF_ONLY")
        fail("tiktok.branded_privacy", "TikTok branded content cannot use private visibility.");
    }

    const media = target.content.media ?? [];
    const video = media.length === 1 && media[0]?.kind === "video";

    if (
      media.some((item) => item.kind === "video") &&
      (media.length !== 1 || media[0]?.kind !== "video")
    )
      fail("tiktok.media_mix", "Select one video or an image-only photo post.");

    if (media.length > 35)
      fail("tiktok.media_count", "TikTok photo posts support at most 35 images.");

    if (
      config["photoCoverIndex"] !== undefined &&
      (!Number.isInteger(config["photoCoverIndex"]) ||
        Number(config["photoCoverIndex"]) < 0 ||
        Number(config["photoCoverIndex"]) >= media.length ||
        media.some((item) => item.kind !== "image"))
    )
      fail("tiktok.cover", "Choose an existing photo index for the cover.");

    rules.tiktokChecks?.({ target, config, media, video, fail });
  }

  return issues;
}

export function managedPreparation(
  target: PreparedPublishTarget,
  rules: ManagedPublishRules,
): PreparationIssue[] {
  const issues: PreparationIssue[] = [];

  const fail = (code: string, message: string) =>
    issues.push({ code, message, severity: "error", targetIndex: target.targetIndex });

  if (!rules.platforms.some((value) => value === target.account.platform))
    fail("platform.unsupported", "This platform is outside the selected adapter coverage.");

  if (target.replyTo?.kind === "comment")
    fail(
      "reply.use_comments",
      "Use the supported comment reply operation rather than publishing a comment reply through managed post creation.",
    );
  else if (target.replyTo && !rules.replies?.(target))
    fail(
      "reply.use_comments",
      "This managed provider documents no reply-to-post mapping for this destination and content. Use the comment reply operation or a backend that supports reply chains here.",
    );
  const media = target.content.media ?? [];

  if (!target.content.text && media.length === 0)
    fail("content.empty", "Text or media is required.");

  if (target.content.link)
    fail(
      "link.explicit_text",
      "Include the link in text; this adapter does not silently discard structured link metadata.",
    );

  for (const item of media) {
    // Each provider decides whether it maps documents; any document it does map is a paged type.
    if (
      item.kind === "document"
        ? !documentMimeTypes.includes(item.mimeType ?? "")
        : !item.mimeType || !item.mimeType.startsWith(`${item.kind}/`)
    )
      fail(
        "media.mime",
        "Provide the actual MIME type matching the attachment kind: image/*, video/*, or a PDF, PPT, PPTX, DOC or DOCX document where the provider accepts documents.",
      );

    if (item.source.kind === "https-url") {
      try {
        httpsUrl(item.source.url);
      } catch {
        fail(
          "media.url",
          "Provide a public HTTPS media URL without local hosts, credentials, or a custom port.",
        );
      }
    } else if (item.source.kind === "media-ref") {
      const ref = item.source.ref;

      if (
        ref.backend !== target.account.backend ||
        ref.accountId !== target.account.accountId ||
        ref.platform !== target.account.platform
      )
        fail("media.handle_scope", "Media reference belongs to another account or backend.");
    } else if (!item.filename) fail("media.filename", "Uploadable bytes require a filename.");
  }

  if (target.account.platform === "youtube") {
    const options = optionsObject(target);

    if (media.length !== 1 || media[0]?.kind !== "video")
      fail("youtube.video", "YouTube requires exactly one video.");

    if (!isString(options["title"]) || !options["title"])
      fail("youtube.title", "Select a YouTube title explicitly.");

    if (!["public", "unlisted", "private"].includes(String(options["visibility"])))
      fail("youtube.visibility", "Select public, unlisted, or private visibility explicitly.");

    if (!isBoolean(options["madeForKids"]))
      fail("youtube.audience", "Declare whether the video is made for kids.");
  }

  if (
    ["instagram", "tiktok", "pinterest", "snapchat"].includes(target.account.platform) &&
    media.length === 0
  )
    fail("media.required", "This destination requires image or video media.");

  if (target.account.platform === "tiktok" && !rules.withoutTiktokChoices) {
    const options = optionsObject(target);

    if (options["consentGiven"] !== true)
      fail("tiktok.consent", "Obtain creator consent after preview and before uploading.");

    if (
      !["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "PUBLIC_TO_EVERYONE"].includes(
        String(options["privacy"]),
      )
    )
      fail("tiktok.privacy", "Select a privacy level offered by the current creator information.");
  }

  return issues;
}

type AccountScope = Pick<ConnectedAccountRef, "backend" | "platform" | "accountId">;

/** True when both references name the same backend, account and platform. */
export function sameAccount(a: AccountScope, b: AccountScope): boolean {
  return a.backend === b.backend && a.accountId === b.accountId && a.platform === b.platform;
}

export function accountMatches(
  ref: Pick<ConnectedAccountRef, "backend" | "platform" | "accountId">,
  context: AdapterOperationContext,
): void {
  if (ref.backend !== context.backendInstance)
    throw new SocialError({
      code: "unauthorized",
      operation: "accounts.read",
      message: "Account reference belongs to another backend instance.",
    });
}

export function publicFields(value: JsonField, fields: readonly string[]): JsonObject {
  const data = object(value);
  const result: Record<string, JsonValue> = {};

  for (const field of fields) {
    const value = data[field];

    if (value !== undefined && !isJsonObject(value) && !isJsonArray(value)) result[field] = value;
  }

  return result;
}
