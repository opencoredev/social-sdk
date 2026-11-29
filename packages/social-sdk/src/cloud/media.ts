import { SocialError } from "../core/errors.js";
import type {
  AdapterOperationContext,
  ConnectedAccountRef,
  JsonObject,
  JsonValue,
  MediaAttachment,
  MediaRef,
} from "../core/types.js";
import { definedFields } from "../core/fields.js";
import { remainingBudget } from "../transport/budget.js";
import { httpsUrl, upload } from "../transport/upload.js";
import { object, string } from "../transport/validation.js";
import { accountMatches, type ManagedOptions } from "./common.js";

/** Keep this record server-side. A provider storage URL may grant access to the asset. */
export interface ManagedMediaRecord {
  readonly ref: MediaRef;
  readonly publicUrl: string;
  /** Storage key for providers that reference uploads by key rather than URL, such as PostFast. */
  readonly providerKey?: string;
  readonly expiresAt?: string;
  /** Provider uploads are consumed on submission when cleanup can occur on publication. */
  readonly singleUse?: boolean;
  /** Successful claims are permanent, even if the caller clock moves backwards. */
  readonly consumedAt?: string;
  readonly kind: "image" | "video";
  readonly mimeType: string;
}

export interface ManagedMediaStore {
  put(record: ManagedMediaRecord): Promise<void>;
  get(mediaId: string): Promise<ManagedMediaRecord | undefined>;
  /**
   * Atomically claim an unexpired single-use record and persist consumedAt and expiresAt = claimedAt.
   * Return false for missing, reusable, expired, or already claimed records. Compare
   * and update must be indivisible across every client/process sharing the store.
   * Resolve true only after durable persistence; never release a successful claim.
   * Stores without this method cannot submit single-use provider-uploaded refs.
   */
  claimSingleUse?(mediaId: string, claimedAt: string): Promise<boolean>;
}

export class MemoryManagedMediaStore implements ManagedMediaStore {
  private readonly records = new Map<string, ManagedMediaRecord>();
  async put(record: ManagedMediaRecord) {
    this.records.set(record.ref.mediaId, structuredClone(record));
  }
  async claimSingleUse(mediaId: string, claimedAt: string) {
    const record = this.records.get(mediaId);

    if (
      !record?.singleUse ||
      record.consumedAt !== undefined ||
      (record.expiresAt !== undefined && Date.parse(record.expiresAt) <= Date.parse(claimedAt))
    )
      return false;

    this.records.set(mediaId, { ...record, consumedAt: claimedAt, expiresAt: claimedAt });

    return true;
  }
  async get(mediaId: string) {
    const record = this.records.get(mediaId);

    return record ? structuredClone(record) : undefined;
  }
}

/** Look up an uploaded asset and prove it belongs to this account and matches the attachment. */
export async function storedMedia(
  item: MediaAttachment,
  ref: MediaRef,
  account: ConnectedAccountRef,
  store: ManagedMediaStore,
  options: Pick<ManagedOptions, "clock">,
): Promise<ManagedMediaRecord> {
  if (
    ref.backend !== account.backend ||
    ref.accountId !== account.accountId ||
    ref.platform !== account.platform
  )
    throw new SocialError({
      code: "unauthorized",
      operation: "media.resolve",
      message: "Media reference belongs to another account or backend.",
    });
  const record = await store.get(ref.mediaId);

  if (
    !record ||
    record.ref.backend !== ref.backend ||
    record.ref.accountId !== ref.accountId ||
    record.ref.platform !== ref.platform
  )
    throw new SocialError({
      code: "media_error",
      operation: "media.resolve",
      message: "Media reference is unknown to this server-side store.",
    });

  if (
    record.consumedAt !== undefined ||
    (record.expiresAt &&
      Date.parse(record.expiresAt) <= (options.clock?.() ?? new Date()).getTime())
  )
    throw new SocialError({
      code: "media_error",
      operation: "media.resolve",
      message: "Stored media has expired. Upload a new asset explicitly.",
    });

  if (
    record.kind !== item.kind ||
    (item.mimeType !== undefined && item.mimeType !== record.mimeType)
  )
    throw new SocialError({
      code: "media_error",
      operation: "media.resolve",
      message: "Media kind or MIME type differs from the stored asset.",
    });

  return record;
}

/** What differs between the backends that presign uploads for this pipeline. */
interface UploadSpec {
  /** Presign request body for uploadable bytes. */
  readonly presignBody: (file: {
    readonly filename: string;
    readonly mimeType: string;
    readonly size: number | undefined;
  }) => JsonObject;
  /** Response fields naming the upload target and the resulting public URL. */
  readonly uploadUrlField: string;
  readonly publicUrlField: string;
  /** Default allowed upload host suffix when `uploadHostAllowed` is not configured. */
  readonly hostSuffix: string;
  /** Days an uploaded asset stays usable. */
  readonly retentionDays: number;
  readonly singleUse: boolean;
}

async function uploadMedia(
  item: MediaAttachment,
  presign: (body: JsonObject) => Promise<JsonValue>,
  spec: UploadSpec,
  options: ManagedOptions,
  context: AdapterOperationContext,
): Promise<string> {
  if (item.source.kind === "https-url") return httpsUrl(item.source.url).href;

  if (item.source.kind === "media-ref")
    throw new SocialError({
      code: "media_error",
      operation: "media.upload",
      message: "Unvalidated media references cannot cross account/backend boundaries.",
    });
  const mimeType = string(item.mimeType);
  const filename = string(item.filename);
  const source = item.source;
  const size = item.byteSize ?? (source.kind === "blob" ? source.blob.size : undefined);

  const data = object(await presign(spec.presignBody({ filename, mimeType, size })));

  const uploadUrl = string(data[spec.uploadUrlField]);
  const publicUrl = string(data[spec.publicUrlField]);

  await upload({
    url: uploadUrl,
    source: {
      mimeType,
      ...definedFields({ size, body: source.kind === "blob" ? source.blob : undefined }),
      open: source.kind === "blob" ? () => source.blob.stream() : source.open,
    },
    allowHost: options.uploadHostAllowed ?? ((host) => host.endsWith(spec.hostSuffix)),
    maxBytes: 5 * 1024 * 1024 * 1024,
    timeoutMs: remainingBudget(context),
    ...definedFields({ fetch: options.fetch, signal: context.signal }),
  });

  return httpsUrl(publicUrl).href;
}

function mediaPipeline(
  spec: UploadSpec,
  options: ManagedOptions,
  presign: (body: JsonObject, context: AdapterOperationContext) => Promise<JsonValue>,
) {
  const store = options.mediaStore ?? new MemoryManagedMediaStore();

  async function resolve(
    item: MediaAttachment,
    account: ConnectedAccountRef,
    context: AdapterOperationContext,
  ): Promise<string> {
    accountMatches(account, context);

    // Zernio and Post for Me both publish PDF and Office documents as LinkedIn document posts.
    if (
      item.kind === "document" &&
      (account.platform !== "linkedin" || item.source.kind === "media-ref")
    )
      throw new SocialError({
        code: "unsupported_capability",
        operation: "media.resolve",
        message:
          "Managed backends accept documents for LinkedIn posts only, as an HTTPS URL or uploadable bytes.",
      });

    if (item.source.kind !== "media-ref")
      return uploadMedia(item, (body) => presign(body, context), spec, options, context);

    return (await storedMedia(item, item.source.ref, account, store, options)).publicUrl;
  }

  return {
    store,
    resolve,
    async upload(
      item: MediaAttachment,
      account: ConnectedAccountRef,
      context: AdapterOperationContext,
    ): Promise<MediaRef> {
      accountMatches(account, context);

      if (item.kind === "document")
        throw new SocialError({
          code: "unsupported_capability",
          operation: "media.upload",
          message: "Managed backends accept image and video media only through this adapter.",
        });

      if (item.source.kind === "media-ref") {
        await resolve(item, account, context);

        return item.source.ref;
      }

      if (!item.mimeType)
        throw new SocialError({
          code: "invalid_input",
          operation: "media.upload",
          message: "Provide the asset MIME type.",
        });
      const publicUrl = await resolve(item, account, context);

      const ref: MediaRef = {
        kind: "media",
        version: 1,
        backend: account.backend,
        platform: account.platform,
        accountId: account.accountId,
        mediaId: crypto.randomUUID(),
      };

      const uploaded = item.source.kind !== "https-url";

      const record: ManagedMediaRecord = {
        ref,
        publicUrl,
        kind: item.kind,
        mimeType: item.mimeType,
      };

      if (uploaded) {
        const expiresAt = new Date(
          (options.clock?.() ?? new Date()).getTime() + spec.retentionDays * 86400_000,
        ).toISOString();

        await store.put({ ...record, expiresAt, singleUse: spec.singleUse });
      } else {
        await store.put(record);
      }

      return ref;
    },
  };
}

/** Zernio's media pipeline: presigned R2 uploads that stay usable for seven days. */
export function managedMedia(
  _provider: "zernio",
  options: ManagedOptions,
  presign: (body: JsonObject, context: AdapterOperationContext) => Promise<JsonValue>,
) {
  const { resolve, upload } = mediaPipeline(
    {
      presignBody: ({ filename, mimeType, size }) => ({
        filename,
        contentType: mimeType,
        ...definedFields({ size }),
      }),
      uploadUrlField: "uploadUrl",
      publicUrlField: "publicUrl",
      hostSuffix: ".r2.cloudflarestorage.com",
      retentionDays: 7,
      singleUse: false,
    },
    options,
    presign,
  );

  return { resolve, upload };
}

/** Post for Me's media pipeline: single-use Supabase uploads, claimed once on submission. */
export function postForMeMedia(
  options: ManagedOptions,
  presign: (body: JsonObject, context: AdapterOperationContext) => Promise<JsonValue>,
) {
  const { store, resolve, upload } = mediaPipeline(
    {
      presignBody: () => ({}),
      uploadUrlField: "upload_url",
      publicUrlField: "media_url",
      hostSuffix: ".supabase.co",
      retentionDays: 1,
      singleUse: true,
    },
    options,
    presign,
  );

  return {
    resolve,
    upload,
    async consume(items: readonly MediaAttachment[]) {
      const claimedIds = new Set<string>();

      for (const item of items) {
        if (item.source.kind !== "media-ref" || claimedIds.has(item.source.ref.mediaId)) continue;
        const record = await store.get(item.source.ref.mediaId);

        if (!record)
          throw new SocialError({
            code: "media_error",
            operation: "media.consume",
            message: "Media reference is unknown to this server-side store.",
          });

        if (!record.singleUse) continue;

        if (!store.claimSingleUse)
          throw new SocialError({
            code: "media_error",
            operation: "media.consume",
            message:
              "This media store cannot atomically claim single-use uploads. Implement claimSingleUse or use a caller-owned HTTPS URL.",
          });

        if (
          !(await store.claimSingleUse(
            item.source.ref.mediaId,
            (options.clock?.() ?? new Date()).toISOString(),
          ))
        )
          throw new SocialError({
            code: "media_error",
            operation: "media.consume",
            message: "Stored media is expired or already claimed. Upload a new asset explicitly.",
          });
        claimedIds.add(item.source.ref.mediaId);
      }
    },
  };
}
