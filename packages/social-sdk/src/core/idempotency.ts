import { isObjectInput } from "./client-support.js";
import { hex } from "./hex.js";
import type { DeliveryOutcome, JsonValue } from "./types.js";

export interface IdempotencyClaimInput {
  readonly scope: string;
  readonly key: string;
  readonly fingerprint: string;
  readonly targetKeys: readonly string[];
}

export type IdempotencyClaim =
  | {
      readonly kind: "new" | "existing";
      readonly claimId: string;
      readonly outcomes: Readonly<Record<string, DeliveryOutcome>>;
    }
  | { readonly kind: "conflict" };

export interface IdempotencyStore {
  /** Atomically creates or reads a logical operation claim. */
  claim(input: IdempotencyClaimInput): Promise<IdempotencyClaim>;
  /** Atomically persists one target outcome without replacing other target outcomes. */
  saveOutcome(input: {
    readonly claimId: string;
    readonly targetKey: string;
    readonly outcome: DeliveryOutcome;
  }): Promise<void>;
  /**
   * Atomically replaces one target outcome only when the stored outcome still equals
   * `expected` (compared by {@link stableSerialize}; `undefined` means none was recorded).
   * Returns false without writing when another writer changed it first. Optional so
   * existing stores stay source-compatible; `posts.reconcile` and `posts.retryFailed`
   * require it.
   */
  compareAndSetOutcome?(input: {
    readonly claimId: string;
    readonly targetKey: string;
    readonly expected: DeliveryOutcome | undefined;
    readonly outcome: DeliveryOutcome;
  }): Promise<boolean>;
}

type JsonScalar = string | boolean | null;

function isJsonScalar<Value>(value: Value): value is Value & JsonScalar {
  return value === null || typeof value === "string" || typeof value === "boolean";
}

function isNumber<Value>(value: Value): value is Value & number {
  return typeof value === "number";
}

/**
 * Parses an arbitrary caller value into canonical JSON: object keys are sorted,
 * undefined properties are dropped, and values JSON cannot represent throw a TypeError.
 */
function normalizeForJson<Payload>(
  value: Payload,
  seen: Set<object>,
  compare: (left: string, right: string) => number,
): JsonValue | undefined {
  if (isJsonScalar(value)) return value;

  if (isNumber(value)) {
    if (!Number.isFinite(value)) throw new TypeError("Idempotency payload numbers must be finite");

    return value;
  }

  if (value === undefined) return undefined;

  if (!isObjectInput(value)) throw new TypeError("Idempotency payload must be JSON-safe");

  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError("Idempotency payload must not contain cycles");
    seen.add(value);
    // JSON.stringify writes an undefined array entry as null, so mapping it here keeps the output identical.
    const result = value.map((entry) => normalizeForJson(entry, seen, compare) ?? null);
    seen.delete(value);

    return result;
  }

  if (typeof Blob !== "undefined" && value instanceof Blob) {
    throw new TypeError("Blob inputs require a caller-provided media fingerprint");
  }

  if (seen.has(value)) throw new TypeError("Idempotency payload must not contain cycles");
  seen.add(value);
  const entries = Object.entries(value);

  entries.sort(([left], [right]) => compare(left, right));

  const result: { [key: string]: JsonValue } = {};

  for (const [key, entry] of entries) {
    const normalized = normalizeForJson(entry, seen, compare);

    if (normalized !== undefined) result[key] = normalized;
  }

  seen.delete(value);

  return result;
}

/**
 * Serializes any caller value to canonical JSON. The input is parsed at runtime:
 * non-finite numbers, bigints, symbols, functions, `Blob`s, and cycles throw a TypeError.
 */
export function stableSerialize<Payload>(value: Payload): string {
  return JSON.stringify(
    normalizeForJson(
      value,
      new Set<object>(),
      (left, right) => left.localeCompare(right) || (left < right ? -1 : left > right ? 1 : 0),
    ),
  );
}

/** SHA-256 hex digest of {@link stableSerialize}. */
export async function fingerprint<Payload>(value: Payload): Promise<string> {
  return digestJson(stableSerialize(value));
}

async function digestJson(json: string): Promise<string> {
  const bytes = new TextEncoder().encode(json);

  return hex(await crypto.subtle.digest("SHA-256", bytes));
}

// Normalize once in the previous order. Only collating ties can change the digest.
export async function publicationIdentity<Payload>(value: Payload, durable: boolean) {
  let tied = false;

  const legacy = normalizeForJson(value, new Set<object>(), (left, right) => {
    const order = left.localeCompare(right);

    if (order === 0 && left !== right) tied = true;

    return order;
  });

  const previous = await digestJson(JSON.stringify(legacy));

  // Without a store the provider key is the only fence against resubmission.
  if (!durable || !tied) return { payloadFingerprint: previous };

  return { payloadFingerprint: await fingerprint(legacy), legacyFingerprint: previous };
}

export async function claimPublication(
  store: IdempotencyStore,
  input: IdempotencyClaimInput,
  legacyFingerprint: string | undefined,
) {
  const claim = await store.claim(input);

  if (
    claim.kind === "conflict" &&
    legacyFingerprint !== undefined &&
    legacyFingerprint !== input.fingerprint
  ) {
    const previous = await store.claim({ ...input, fingerprint: legacyFingerprint });

    // Only replay an existing claim. Never dispatch on a second, newly created claim.
    if (previous.kind === "existing")
      return { claim: previous, payloadFingerprint: legacyFingerprint };
  }

  return { claim, payloadFingerprint: input.fingerprint };
}

export async function deriveTargetIdempotencyKey(input: {
  readonly logicalKey: string;
  readonly scope?: string;
  readonly backend: string;
  readonly targetKey: string;
  readonly payloadFingerprint: string;
}): Promise<string> {
  const digest = await fingerprint(input);

  return `social-${digest}`;
}
