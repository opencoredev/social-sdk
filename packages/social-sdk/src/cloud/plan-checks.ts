import type { JsonObject, PreparationIssue, PreparedPublishTarget } from "../core/types.js";
import { isBoolean, isJsonObject, isString } from "../transport/validation.js";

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
