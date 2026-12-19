import type { DeliveryOutcome } from "../core/types.js";

/** Run a continuation after its atomic claim and always attempt to release that claim. */
export async function runClaimedWorkflow(
  store: { release?(id: string): Promise<void> },
  id: string,
  run: () => Promise<DeliveryOutcome>,
): Promise<DeliveryOutcome> {
  let outcome: DeliveryOutcome;
  let releaseFailed = false;

  try {
    outcome = await run();
  } finally {
    try {
      await store.release?.(id);
    } catch {
      // Let a rejected continuation propagate its original error.
      releaseFailed = true;
    }
  }

  if (!releaseFailed) return outcome;

  // Keep the delivery handle, provider warnings and any separate workflow save failure.
  return {
    ...outcome,
    issues: [
      ...(outcome.issues ?? []),
      {
        code: "workflow.claim_release_failed",
        message: "Check the workflow claim before continuing.",
        severity: "warning",
      },
    ],
  };
}
