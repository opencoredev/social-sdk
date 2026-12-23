import { SocialError } from "../core/errors.js";
import type { JsonObject, MediaAttachment } from "../core/types.js";
import { readJson } from "../transport/http.js";
import { isJsonValue } from "../transport/json.js";
import { fetchWithoutRedirects } from "../transport/redirect.js";
import {
  array,
  isJsonObject,
  isString,
  object,
  optionalString,
  string,
  type JsonField,
} from "../transport/validation.js";

export interface YouTubeUploadSession {
  /** Secret upload URI. Store server-side; never serialize into public references. */
  readonly url: string;
  readonly size: number;
  readonly mimeType: string;
  readonly channelId: string;
}

export interface YouTubeUploadOptions {
  accessToken: string;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  /**
   * Absolute deadline in epoch milliseconds shared by several calls of one invocation, such as
   * begin then send. Without it, each call gets its own `timeoutMs` budget from when it starts.
   */
  readonly deadlineAt?: number;
  /** Current time in epoch milliseconds. Defaults to `Date.now`; inject it in tests. */
  readonly now?: () => number;
}

/** Options for one begin, query, or send call, with its absolute deadline fixed at entry. */
type DeadlineOptions = YouTubeUploadOptions & { readonly deadlineAt: number };

/** Largest delay `setTimeout` honors; Node and Bun fire a longer one after 1 ms. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Fix the deadline when a call starts. A reused options object therefore never inherits the
 * deadline of an earlier, possibly expired, call. The deadline is capped at the timer limit,
 * so every request and read timeout below it stays a single valid timer.
 */
export function withYouTubeUploadDeadline(options: YouTubeUploadOptions): DeadlineOptions {
  const startedAt = (options.now ?? Date.now)();

  const deadlineAt = Math.min(
    options.deadlineAt ?? startedAt + (options.timeoutMs ?? 120_000),
    startedAt + MAX_TIMER_MS,
  );

  return { ...options, deadlineAt };
}

function remaining(options: DeadlineOptions): number {
  return options.deadlineAt - (options.now ?? Date.now)();
}

async function bounded<T>(
  operation: Promise<T>,
  timeoutMs: number,
  message: string,
  signal?: AbortSignal,
): Promise<T> {
  if (timeoutMs <= 0) {
    operation.catch(() => undefined);
    throw new SocialError({
      code: "timeout",
      operation: "youtube.upload",
      message,
      retryDisposition: { kind: "reconcile-first" },
    });
  }

  let timer: ReturnType<typeof setTimeout> | undefined;

  let abort: () => void = () => {};

  const interrupted = new Promise<never>((_, reject) => {
    abort = () =>
      reject(
        new SocialError({
          code: "cancelled",
          operation: "youtube.upload",
          message: "Upload was cancelled.",
          retryDisposition: { kind: "never" },
        }),
      );

    if (signal?.aborted) return abort();

    signal?.addEventListener("abort", abort, { once: true });
    timer = setTimeout(
      () =>
        reject(
          new SocialError({
            code: "timeout",
            operation: "youtube.upload",
            message,
            retryDisposition: { kind: "reconcile-first" },
          }),
        ),
      timeoutMs,
    );
  });

  try {
    return await Promise.race([operation, interrupted]);
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

function sessionUrl(value: string): URL {
  const url = new URL(value);

  if (
    url.origin !== "https://www.googleapis.com" ||
    url.pathname !== "/upload/youtube/v3/videos" ||
    url.username ||
    url.password
  ) {
    throw new SocialError({
      code: "media_error",
      operation: "youtube.upload",
      message: "YouTube returned an unexpected upload origin or route.",
    });
  }

  return url;
}

async function uploadRequest(
  url: URL,
  init: RequestInit,
  options: DeadlineOptions,
): Promise<Response> {
  if (options.signal?.aborted)
    throw new SocialError({
      code: "cancelled",
      operation: "youtube.upload",
      message: "Upload was cancelled before this request.",
    });

  if (remaining(options) <= 0)
    throw new SocialError({
      code: "timeout",
      operation: "youtube.upload",
      message: "YouTube upload deadline expired before dispatch.",
      retryDisposition: { kind: "reconcile-first" },
    });
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), remaining(options));

  try {
    const response = await bounded(
      // YouTube answers `308 Resume Incomplete` without a Location header; it is not a redirect.
      fetchWithoutRedirects(
        options.fetch ?? globalThis.fetch,
        url,
        {
          ...init,
          headers: { Authorization: `Bearer ${options.accessToken}`, ...init.headers },
          signal: controller.signal,
        },
        [308],
      ),
      remaining(options),
      "YouTube upload request exceeded its total deadline.",
      options.signal,
    );

    // Read response within the deadline, then return a bounded in-memory response.
    if (response.status === 308) {
      void response.body?.cancel().catch(() => undefined);

      return new Response(null, { status: response.status, headers: response.headers });
    }

    if (!response.ok) {
      let reason: string | undefined;

      try {
        const payload = object(await readJson(response, 64 * 1024, controller.signal));

        // Google nests reasons under error.errors; accept a top-level list too.
        const errors = array(
          payload["error"] === undefined ? payload["errors"] : object(payload["error"])["errors"],
        );

        const first = errors[0];

        if (first !== undefined) reason = optionalString(object(first)["reason"]);
      } catch {
        if (controller.signal.aborted) {
          const cancelled = options.signal?.aborted;

          throw new SocialError({
            code: cancelled ? "cancelled" : "timeout",
            operation: "youtube.upload",
            message: cancelled
              ? "Upload was cancelled."
              : "YouTube upload response exceeded its total deadline.",
            upstreamStatus: response.status,
            retryDisposition: cancelled ? { kind: "never" } : { kind: "reconcile-first" },
          });
        }
        // Preserve the HTTP status when the provider omits a parseable error body.
      }

      throw new SocialError({
        code:
          response.status === 401
            ? "reconnect_required"
            : reason === "quotaExceeded" || reason === "uploadLimitExceeded"
              ? "rate_limited"
              : response.status >= 500
                ? "ambiguous_outcome"
                : "media_error",
        operation: "youtube.upload",
        message: `YouTube upload request failed with HTTP ${response.status}${
          reason !== undefined && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(reason)
            ? ` (${reason})`
            : ""
        }.`,
        upstreamStatus: response.status,
        upstreamCode:
          reason === "quotaExceeded" || reason === "uploadLimitExceeded" ? reason : undefined,
        retryDisposition:
          response.status >= 500
            ? { kind: "reconcile-first" }
            : response.status === 401
              ? { kind: "after-reconnect" }
              : { kind: "never" },
      });
    }

    if (response.status === 204 || response.headers.get("content-length") === "0") {
      void response.body?.cancel().catch(() => undefined);

      return new Response(null, { status: response.status, headers: response.headers });
    }

    if (init.method === "POST") {
      void response.body?.cancel().catch(() => undefined);

      return new Response(null, { status: response.status, headers: response.headers });
    }

    const body = await bounded(
      readJson(response, 2 * 1024 * 1024, controller.signal),
      remaining(options),
      "YouTube upload response exceeded its total deadline.",
      options.signal,
    );

    return Response.json(body, { status: response.status, headers: response.headers });
  } catch (error) {
    if (error instanceof SocialError) throw error;
    throw new SocialError({
      code: "ambiguous_outcome",
      operation: "youtube.upload",
      message: "YouTube upload acceptance is uncertain. Query the saved session before resuming.",
      retryDisposition: { kind: "reconcile-first" },
    });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
  }
}

/** videos.insert parts whose writable properties the upload metadata may carry. */
const uploadParts = [
  "snippet",
  "status",
  "recordingDetails",
  "localizations",
  "paidProductPlacementDetails",
] as const;

export async function beginYouTubeUpload(
  input: {
    channelId: string;
    size: number;
    mimeType: string;
    /** Resource body. Its top-level keys select the `part` parameter. */
    metadata: JsonObject;
    /** Sent as the `notifySubscribers` query parameter when set; YouTube defaults to true. */
    notifySubscribers?: boolean;
  },
  options: YouTubeUploadOptions,
): Promise<YouTubeUploadSession> {
  const keys = Object.keys(input.metadata);

  const selected = uploadParts.filter((part) => keys.includes(part));

  // An empty body keeps the long-standing snippet,status selection.
  const parts = keys.length === 0 ? ["snippet", "status"] : selected;

  if (
    !Number.isSafeInteger(input.size) ||
    input.size <= 0 ||
    input.size > 274877906944 ||
    !input.mimeType.startsWith("video/")
  )
    throw new SocialError({
      code: "invalid_input",
      operation: "youtube.upload",
      message: "Provide a positive video byte size no larger than 256 GiB and its video MIME type.",
    });

  if (keys.length !== 0 && selected.length !== keys.length)
    throw new SocialError({
      code: "invalid_input",
      operation: "youtube.upload",
      message:
        "Upload metadata may contain only snippet, status, recordingDetails, localizations and paidProductPlacementDetails.",
    });

  const notify =
    input.notifySubscribers === undefined ? "" : `&notifySubscribers=${input.notifySubscribers}`;

  const response = await uploadRequest(
    new URL(
      `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=${parts.join(",")}${notify}`,
    ),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(input.size),
        "X-Upload-Content-Type": input.mimeType,
      },
      body: JSON.stringify(input.metadata),
    },
    withYouTubeUploadDeadline(options),
  );

  const url = string(response.headers.get("location"));
  sessionUrl(url);

  return { url, size: input.size, mimeType: input.mimeType, channelId: input.channelId };
}

export type YouTubeUploadStatus =
  | { state: "incomplete"; nextByte: number }
  | { state: "complete"; video: JsonObject };

/**
 * The final upload answer is the created video resource. It confirms the upload only with a
 * non-empty string ID and an object status part whose uploadStatus, when present, is a string.
 * Anything else after the bytes were sent is reconcile-first: the video may exist.
 * https://developers.google.com/youtube/v3/docs/videos/insert#response
 */
function uploadedVideo(body: JsonField): JsonObject {
  const video = isJsonObject(body) ? body : undefined;
  const id = video?.["id"];
  const status = video?.["status"];

  if (
    video !== undefined &&
    isString(id) &&
    id.trim() !== "" &&
    // `status` is present only when the session requested that part (snippet-only uploads omit it).
    (status === undefined ||
      (isJsonObject(status) &&
        (status["uploadStatus"] === undefined || isString(status["uploadStatus"]))))
  )
    return video;

  throw new SocialError({
    code: "ambiguous_outcome",
    operation: "youtube.upload",
    message:
      "YouTube finished the upload without a usable video resource. Query the saved session or list the channel's videos before retrying.",
    retryDisposition: { kind: "reconcile-first" },
  });
}

async function statusFrom(response: Response): Promise<YouTubeUploadStatus> {
  if (response.status !== 308) {
    let body: JsonField;

    try {
      const parsed: unknown = await response.json();
      body = isJsonValue(parsed) ? parsed : undefined;
    } catch {
      body = undefined;
    }

    return { state: "complete", video: uploadedVideo(body) };
  }

  const range = response.headers.get("range");

  if (!range) return { state: "incomplete", nextByte: 0 };
  const matched = /^bytes=0-(\d+)$/.exec(range);

  if (!matched?.[1])
    throw new SocialError({
      code: "media_error",
      operation: "youtube.upload",
      message: "YouTube returned an invalid upload range.",
    });
  const nextByte = Number(matched[1]) + 1;

  if (!Number.isSafeInteger(nextByte))
    throw new SocialError({
      code: "media_error",
      operation: "youtube.upload",
      message: "YouTube returned an invalid upload offset.",
    });

  return { state: "incomplete", nextByte };
}

export async function queryYouTubeUpload(
  session: YouTubeUploadSession,
  options: YouTubeUploadOptions,
): Promise<YouTubeUploadStatus> {
  return statusFrom(
    await uploadRequest(
      sessionUrl(session.url),
      {
        method: "PUT",
        headers: { "Content-Range": `bytes */${session.size}`, "Content-Length": "0" },
      },
      withYouTubeUploadDeadline(options),
    ),
  );
}

/** Explicit resumption reopens the caller's replayable source and skips confirmed bytes. */
export async function sendYouTubeUpload(
  session: YouTubeUploadSession,
  media: MediaAttachment,
  options: YouTubeUploadOptions,
  startByte = 0,
): Promise<YouTubeUploadStatus> {
  if (!Number.isSafeInteger(startByte) || startByte < 0 || startByte >= session.size)
    throw new SocialError({
      code: "invalid_input",
      operation: "youtube.upload",
      message: "Resume at a confirmed offset within the file.",
    });
  // One deadline covers every source read and chunk of this call.
  const operationOptions = withYouTubeUploadDeadline(options);
  const source = media.source;

  if (source.kind !== "blob" && source.kind !== "stream")
    throw new SocialError({
      code: "invalid_input",
      operation: "youtube.upload",
      message:
        "Direct YouTube uploads require a Blob or replayable stream; remote URLs are not fetched.",
    });
  const reader = (source.kind === "blob" ? source.blob.stream() : source.open()).getReader();
  const chunkBytes = 8 * 1024 * 1024;
  let buffered = new Uint8Array(0);
  let cursor = 0;
  let offset = startByte;
  let skipped = 0;
  let ended = false;

  try {
    while (offset < session.size) {
      const wanted = Math.min(chunkBytes, session.size - offset);
      const chunk = new Uint8Array(wanted);
      let written = 0;

      while (written < wanted) {
        operationOptions.signal?.throwIfAborted();

        if (cursor === buffered.byteLength) {
          const next = await bounded(
            reader.read(),
            remaining(operationOptions),
            "YouTube upload source exceeded its total deadline.",
            operationOptions.signal,
          );

          if (next.done) {
            ended = true;
            break;
          }

          buffered = new Uint8Array(next.value);
          cursor = 0;
        }

        if (skipped < startByte) {
          const skip = Math.min(startByte - skipped, buffered.byteLength - cursor);
          skipped += skip;
          cursor += skip;
          continue;
        }

        const take = Math.min(wanted - written, buffered.byteLength - cursor);
        chunk.set(buffered.subarray(cursor, cursor + take), written);
        written += take;
        cursor += take;
      }

      if (ended || written !== wanted)
        throw new SocialError({
          code: "media_error",
          operation: "youtube.upload",
          message: "Source ended before its declared byte size.",
        });

      if (offset + wanted === session.size) {
        // Confirm the declared size before sending the chunk that finalizes publication.
        if (
          cursor < buffered.byteLength ||
          !(
            await bounded(
              reader.read(),
              remaining(operationOptions),
              "YouTube upload source exceeded its total deadline.",
              operationOptions.signal,
            )
          ).done
        ) {
          throw new SocialError({
            code: "media_error",
            operation: "youtube.upload",
            message: "Source exceeds its declared byte size.",
          });
        }
      }

      const result = await statusFrom(
        await uploadRequest(
          sessionUrl(session.url),
          {
            method: "PUT",
            headers: {
              "Content-Type": session.mimeType,
              "Content-Length": String(wanted),
              "Content-Range": `bytes ${offset}-${offset + wanted - 1}/${session.size}`,
            },
            body: chunk,
          },
          operationOptions,
        ),
      );

      if (result.state === "complete") return result;

      if (result.nextByte !== offset + wanted) return result;
      offset = result.nextByte;
    }

    return { state: "incomplete", nextByte: offset };
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
