import { SocialError } from "../core/errors.js";
import type {
  AdapterOperationContext,
  BackendPostRef,
  JsonObject,
  JsonValue,
  PlatformPostRef,
  ScheduleCancellation,
  ScheduledJobRef,
} from "../core/types.js";
import { array, isString, object, string, type JsonField } from "../transport/validation.js";
import {
  accountMatches,
  acknowledged,
  postForMePlatform,
  samePlatform,
  zernioPlatform,
  type managedHttp,
} from "./common.js";

type ScopedRef = BackendPostRef | ScheduledJobRef | PlatformPostRef;

type Request = ReturnType<typeof managedHttp>;

// A declaration, not an arrow, so a call narrows like a throw statement.
function reject(message: string): never {
  throw new SocialError({
    code: "invalid_input",
    operation: "posts.lifecycle",
    message,
  });
}

const unconfirmed = (): never => {
  throw new SocialError({
    code: "ambiguous_outcome",
    operation: "posts.lifecycle",
    message: "The provider did not confirm the mutation. Reconcile before retrying.",
    retryDisposition: { kind: "reconcile-first" },
  });
};

/**
 * Platforms where Zernio's unpublish deletes the native post. Zernio documents every connected
 * platform except Instagram, TikTok and Snapchat (docs.zernio.com/posts/unpublish-post, 2026-11-04).
 */
export const zernioRemovablePlatforms: readonly string[] = [
  "x",
  "threads",
  "bluesky",
  "youtube",
  "linkedin",
  "facebook",
  "pinterest",
  "reddit",
  "discord",
  "telegram",
  "google-business",
];

/**
 * Decode the answer to a dispatched lifecycle write. An HTTP error status keeps its definite
 * classification; once a 2xx arrived, a body that is not the documented object (null, an array,
 * missing or wrong-type fields) is `ambiguous_outcome` with `reconcile-first`.
 */
const confirmWrite = (sent: Promise<JsonValue>, confirmed: (answer: JsonObject) => boolean) =>
  acknowledged("posts.lifecycle", sent, (body) => {
    if (!confirmed(object(body))) unconfirmed();
  });

/** Where one backend keeps the fields of its post records. */
interface RecordFields {
  readonly path: string;
  readonly id: string;
  readonly destinations: string;
  readonly accountId: string;
  readonly platform: (value: JsonField) => JsonField;
  readonly scheduledAt: string;
  readonly deleted: (response: JsonObject) => boolean;
  /** Statuses a record can be deleted in, and how a rejection names them. */
  readonly deletable: readonly string[];
  readonly deletableLabel: string;
}

/** Mutations affect whole provider records. Reject records shared by destinations. */
function recordLifecycle(fields: RecordFields, request: Request, now: () => string) {
  const path = (id: string) => `${fields.path}/${encodeURIComponent(id)}`;

  async function owned(
    ref: ScopedRef,
    id: string,
    context: AdapterOperationContext,
  ): Promise<JsonObject> {
    accountMatches(ref, context);

    if (!id) reject("A backend record identifier is required.");
    const response = object(await request(path(id), context));
    const record = object(response["post"] ?? response);

    if (record[fields.id] !== id) reject("Provider returned a different backend record.");

    const entries = array(record[fields.destinations]).map(object);

    const [entry] = entries;

    if (entries.length !== 1 || entry === undefined)
      reject("This operation requires a backend record with exactly one destination.");
    const rawId = entry[fields.accountId];
    const accountId = isString(rawId) ? rawId : object(rawId)["_id"];
    const entryPlatform = fields.platform(entry["platform"]);

    if (accountId !== ref.accountId || !samePlatform(entryPlatform, ref.platform))
      throw new SocialError({
        code: "unauthorized",
        operation: "posts.lifecycle",
        message: "Backend record does not belong to the authorized account and platform.",
      });

    return record;
  }

  async function deleteRecord(id: string, context: AdapterOperationContext): Promise<void> {
    await confirmWrite(request(path(id), context, undefined, {}, "DELETE"), fields.deleted);
  }

  return {
    path,
    owned,
    deleteRecord,
    /** Rejects a record whose schedule is not still in the future. */
    requireFutureSchedule(record: JsonObject): string {
      const scheduledAt = record[fields.scheduledAt];

      if (
        record["status"] !== "scheduled" ||
        !isString(scheduledAt) ||
        !Number.isFinite(Date.parse(scheduledAt)) ||
        Date.parse(scheduledAt) <= Date.parse(now())
      )
        reject(
          "Only a future scheduled record can be cancelled. Reconcile a due or dispatched post.",
        );

      return scheduledAt;
    },
    async deleteBackendRecord(
      ref: BackendPostRef,
      context: AdapterOperationContext,
    ): Promise<void> {
      const record = await owned(ref, ref.recordId, context);

      if (!fields.deletable.includes(String(record["status"])))
        reject(
          `Delete only a ${fields.deletableLabel} backend record. Cancel a future schedule explicitly; never infer native deletion.`,
        );
      await deleteRecord(ref.recordId, context);
    },
  };
}

/** The lifecycle operations of a backend that keeps one record per post. */
interface RecordLifecycle {
  removeFromPlatform?: (ref: PlatformPostRef, context: AdapterOperationContext) => Promise<void>;
  cancelScheduled(
    ref: ScheduledJobRef,
    context: AdapterOperationContext,
  ): Promise<ScheduleCancellation>;
  deleteBackendRecord(ref: BackendPostRef, context: AdapterOperationContext): Promise<void>;
}

export function zernioLifecycle(request: Request, now: () => string): RecordLifecycle {
  const records = recordLifecycle(
    {
      path: "/v1/posts",
      id: "_id",
      destinations: "platforms",
      accountId: "accountId",
      platform: (value) => value,
      scheduledAt: "scheduledFor",
      deleted: (response) => response["message"] === "Post deleted successfully",
      // Zernio deletes any record that never reached a platform.
      deletable: ["draft", "failed", "cancelled"],
      deletableLabel: "draft, failed or cancelled",
    },
    request,
    now,
  );

  return {
    async cancelScheduled(
      ref: ScheduledJobRef,
      context: AdapterOperationContext,
    ): Promise<ScheduleCancellation> {
      records.requireFutureSchedule(await records.owned(ref, ref.jobId, context));
      await records.deleteRecord(ref.jobId, context);

      return { state: "cancelled", backendRecord: "deleted" };
    },
    deleteBackendRecord: records.deleteBackendRecord,
    async removeFromPlatform(
      ref: PlatformPostRef,
      context: AdapterOperationContext,
    ): Promise<void> {
      if (!zernioRemovablePlatforms.includes(ref.platform))
        reject("Zernio does not support native removal for this platform.");
      const id = string(ref.native?.["backendRecordId"]);
      const record = await records.owned(ref, id, context);
      const entry = object(array(record["platforms"])[0]);

      if (entry["status"] !== "published" || entry["platformPostId"] !== ref.postId)
        reject("The backend record does not identify this published native post.");

      await confirmWrite(
        request(`${records.path(id)}/unpublish`, context, {
          platform: zernioPlatform(ref.platform),
        }),
        (result) => result["success"] === true,
      );
    },
  };
}

export function postForMeLifecycle(request: Request, now: () => string): RecordLifecycle {
  const records = recordLifecycle(
    {
      path: "/v1/social-posts",
      id: "id",
      destinations: "social_accounts",
      accountId: "id",
      platform: postForMePlatform,
      scheduledAt: "scheduled_at",
      deleted: (response) => response["success"] === true,
      // Post for Me records stay draft-only.
      deletable: ["draft"],
      deletableLabel: "draft",
    },
    request,
    now,
  );

  return {
    async cancelScheduled(
      ref: ScheduledJobRef,
      context: AdapterOperationContext,
    ): Promise<ScheduleCancellation> {
      const record = await records.owned(ref, ref.jobId, context);
      const scheduledAt = records.requireFutureSchedule(record);

      // A missing/null scheduled_at means publish immediately. Keep the timestamp.
      const copied: Record<string, JsonValue> = {};

      for (const key of [
        "media",
        "platform_configurations",
        "account_configurations",
        "external_id",
      ]) {
        const value = record[key];

        if (value !== undefined && value !== null) copied[key] = value;
      }

      const body = {
        // A media-only schedule has an empty caption. Missing or malformed fields still fail.
        caption: record["caption"] === "" ? "" : string(record["caption"]),
        social_accounts: [ref.accountId],
        scheduled_at: scheduledAt,
        isDraft: true,
        ...copied,
      };

      await confirmWrite(
        request(records.path(ref.jobId), context, body, {}, "PUT"),
        (result) => result["id"] === ref.jobId && result["status"] === "draft",
      );

      return { state: "cancelled", backendRecord: "retained" };
    },
    deleteBackendRecord: records.deleteBackendRecord,
  };
}

/** The lifecycle operations for one of the backends that keep a record per post. */
export function managedLifecycle(
  provider: "zernio" | "post-for-me",
  request: Request,
  now: () => string,
): RecordLifecycle {
  return provider === "zernio" ? zernioLifecycle(request, now) : postForMeLifecycle(request, now);
}
