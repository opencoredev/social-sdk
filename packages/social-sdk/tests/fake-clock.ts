import assert from "node:assert/strict";
import type { TestContext } from "node:test";

/**
 * Puts setTimeout and Date on one fake clock for the rest of the test and records the delay of
 * every timer scheduled after this call. Fake time moves only when the test ticks it, so a test
 * waits until code is parked on a timer before it fires that timer.
 */
export function fakeClock(t: TestContext): readonly number[] {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });

  const schedule = globalThis.setTimeout;
  const delays: number[] = [];

  t.mock.method(globalThis, "setTimeout", (handler: () => void, delay?: number) => {
    delays.push(delay ?? 0);

    return schedule(handler, delay);
  });

  return delays;
}

/** Real time allowed for work that needs no fake time, such as WebCrypto digests under load. */
const realLimitNs = 10_000_000_000n;

/**
 * Lets promise chains and real asynchronous work run while fake time stands still, until
 * `condition` holds. Fails after 10 s of real time instead of hanging.
 */
export async function until(condition: () => boolean): Promise<void> {
  const started = process.hrtime.bigint();

  while (!condition() && process.hrtime.bigint() - started < realLimitNs)
    await new Promise((resolve) => setImmediate(resolve));

  assert.ok(condition(), "The condition never held.");
}

/** Waits, without moving fake time, until `promise` settles, then returns it. */
export async function settled<T>(promise: Promise<T>): Promise<T> {
  let done = false;

  void promise.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );

  await until(() => done);

  return promise;
}
