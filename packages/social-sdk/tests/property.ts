import { strict as assert } from "node:assert";

export interface Random {
  readonly next: () => number;
}

export type Gen<T> = (random: Random) => T;

function mulberry32(seed: number): Random {
  let state = seed >>> 0;

  return {
    next: () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    },
  };
}

export function integer(min: number, max: number): Gen<number> {
  return (random) => min + Math.floor(random.next() * (max - min + 1));
}

export function boolean(): Gen<boolean> {
  return (random) => random.next() < 0.5;
}

export function constantFrom<T>(...values: readonly [T, ...T[]]): Gen<T> {
  return (random) => values[Math.floor(random.next() * values.length)] ?? values[0];
}

export function array<T>(item: Gen<T>, minLength: number, maxLength: number): Gen<T[]> {
  return (random) => {
    const length = integer(minLength, maxLength)(random);

    return Array.from({ length }, () => item(random));
  };
}

export function string(alphabet: string, minLength: number, maxLength: number): Gen<string> {
  const characters = Array.from(alphabet);
  const pick = (random: Random) => characters[Math.floor(random.next() * characters.length)] ?? "";

  return (random) => array(pick, minLength, maxLength)(random).join("");
}

export function map<T, U>(gen: Gen<T>, transform: (value: T) => U): Gen<U> {
  return (random) => transform(gen(random));
}

const defaultSeed = 0x5eed;

export async function check<T>(
  gen: Gen<T>,
  predicate: (value: T) => void | Promise<void>,
  runs = 100,
): Promise<void> {
  const random = mulberry32(defaultSeed);

  for (let run = 0; run < runs; run += 1) {
    const value = gen(random);

    try {
      await predicate(value);
    } catch (error) {
      if (
        error instanceof TypeError ||
        error instanceof ReferenceError ||
        error instanceof SyntaxError
      )
        throw error;

      assert.fail(
        `property failed on run ${String(run)} (seed ${String(defaultSeed)}) for ${JSON.stringify(value, (_key, inner) => (inner instanceof Blob ? `Blob(${String(inner.size)})` : inner))}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
