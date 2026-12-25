/** Preserve integer IDs that JSON.parse would otherwise round. */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * True when every member of `value` is a JSON primitive, array, or plain object.
 * Object properties set to `undefined` pass because reading them matches an
 * absent key. `NaN`, `Infinity`, class instances such as `Date`, and cycles are
 * rejected because `JSON.stringify` would change or drop them.
 */
export function isJsonValue(value: unknown, ancestors = new Set<object>()): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;

  if (typeof value === "number") return Number.isFinite(value);

  if (typeof value !== "object" || ancestors.has(value)) return false;

  const prototype = Object.getPrototypeOf(value);

  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return false;

  ancestors.add(value);

  const valid = Array.isArray(value)
    ? value.every((item) => isJsonValue(item, ancestors))
    : Object.values(value).every((item) => item === undefined || isJsonValue(item, ancestors));

  ancestors.delete(value);

  return valid;
}

/** Strict UTF-8 decoding: malformed bytes throw a TypeError instead of becoming U+FFFD. */
export function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/**
 * True when every member of a freshly parsed document is JSON. `JSON.parse` returns a tree of plain
 * objects and arrays, so this skips the cycle and prototype checks {@link isJsonValue} needs for
 * caller values. A number too large for a double, such as `1e999`, still fails.
 */
function isParsedJson(value: unknown): value is JsonValue {
  if (typeof value !== "object")
    return typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);

  if (value === null) return true;

  return Array.isArray(value) ? value.every(isParsedJson) : hasParsedMembers(value);
}

function hasParsedMembers<Value extends object>(value: Value): boolean {
  for (const key in value) if (!isParsedJson(value[key])) return false;

  return true;
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/**
 * Whether valid JSON `text` holds a bare integer of 16 or more digits, the shortest that can exceed
 * `MAX_SAFE_INTEGER`. A run that long covers at least one of any 16 consecutive positions, so most
 * characters are never read. Digits inside a string can match too, which only costs time.
 */
function hasLongInteger(text: string): boolean {
  for (let at = 15; at < text.length; at += 16) {
    if (!isDigit(text.charCodeAt(at))) continue;
    let start = at;

    while (isDigit(text.charCodeAt(start - 1))) start -= 1;

    while (isDigit(text.charCodeAt(at + 1))) at += 1;

    // `charAt` is empty at either end of the text, where a number may also start or stop. A colon
    // before a number follows a key, unlike one in a URN such as `urn:li:share:7123456789012345678`.
    if (
      at - start >= 15 &&
      " \n\r\t,]}".includes(text.charAt(at + 1)) &&
      (" \n\r\t,[-".includes(text.charAt(start - 1)) ||
        (text.charAt(start - 1) === ":" && '" \n\r\t'.includes(text.charAt(start - 2))))
    )
      return true;
  }

  return false;
}

export function parseJson(text: string): JsonValue {
  if (!hasLongInteger(text)) {
    try {
      const parsed: unknown = JSON.parse(text);

      if (isParsedJson(parsed)) return parsed;
    } catch {
      // The lossless path below decides what invalid text means and which error it throws.
    }
  }

  return parseLosslessJson(text);
}

function parseLosslessJson(text: string): JsonValue {
  // Match quoted strings first so digits within strings are never rewritten.
  const lossless = text.replace(
    /"(?:[^"\\]|\\[\s\S])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    (token) => {
      if (token.startsWith('"') || /[.eE]/.test(token) || Number.isSafeInteger(Number(token)))
        return token;

      return `"${token}"`;
    },
  );

  const parsed: unknown = JSON.parse(lossless);

  // JSON.parse only yields this grammar; the check proves it to the type system.
  if (!isJsonValue(parsed)) throw new SyntaxError("Expected a JSON value");

  return parsed;
}

function isJsonObjectValue(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return value !== null && !Array.isArray(value) && typeof value === "object";
}

export function jsonObject(value: JsonValue): { readonly [key: string]: JsonValue } {
  if (!isJsonObjectValue(value)) throw new TypeError("Expected a JSON object");

  return value;
}
