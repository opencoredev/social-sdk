import { SocialError } from "../core/errors.js";
import type {
  BackendPostRef,
  DeliveryRef,
  JsonObject,
  PreparationIssue,
  PreparedPublishTarget,
  ScheduledJobRef,
} from "../core/types.js";
import { httpsUrl } from "../transport/upload.js";
import { isBoolean, isJsonObject, isString, type JsonField } from "../transport/validation.js";

export const reject = (operation: string, message: string): never => {
  throw new SocialError({ code: "invalid_input", operation, message });
};

export function withoutKeys(config: JsonObject, keys: readonly string[]): JsonObject {
  return Object.fromEntries(Object.entries(config).filter(([key]) => !keys.includes(key)));
}

export function isPublicHttps(value: JsonField): value is string {
  if (!isString(value)) return false;

  try {
    httpsUrl(value);

    return true;
  } catch {
    return false;
  }
}

/** An HTTPS URL without credentials, query, or fragment; otherwise `invalid_config` with `message`. */
export function httpsOrigin(value: string, operation: string, message: string): URL {
  let url: URL | undefined;

  try {
    url = new URL(value);
  } catch {
    url = undefined;
  }

  if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new SocialError({ code: "invalid_config", operation, message });

  return url;
}

export function postRecordId(ref: DeliveryRef | ScheduledJobRef | BackendPostRef): string {
  switch (ref.kind) {
    case "delivery":
      return ref.deliveryId;
    case "scheduled-job":
      return ref.jobId;
    case "backend-post":
      return ref.recordId;
    default: {
      const exhaustive: never = ref;

      return exhaustive;
    }
  }
}

/**
 * The option checks the Buffer and Postiz plans share. Each records an issue and returns
 * `undefined` for a value it rejects.
 */
export function planChecks(target: PreparedPublishTarget, config: JsonObject) {
  const issues: PreparationIssue[] = [];

  const fail = (code: string, message: string) =>
    issues.push({ code, message, severity: "error", targetIndex: target.targetIndex });

  const flag = (key: string): boolean | undefined => {
    const value = config[key];

    if (value === undefined || isBoolean(value)) return value;

    fail("options.boolean", `${key} must be a boolean.`);

    return undefined;
  };

  const text = (key: string, code: string): string | undefined => {
    const value = config[key];

    if (value === undefined) return undefined;

    if (isString(value) && value.trim() !== "") return value;

    fail(code, `${key} must be a non-empty string when set.`);

    return undefined;
  };

  const objectOption = (key: string, code: string, allowed: readonly string[]) => {
    const value = config[key];

    if (value === undefined) return undefined;

    if (isJsonObject(value) && Object.keys(value).every((field) => allowed.includes(field)))
      return value;

    fail(code, `${key} takes only ${allowed.join(", ")}.`);

    return undefined;
  };

  return { issues, fail, flag, text, objectOption };
}
