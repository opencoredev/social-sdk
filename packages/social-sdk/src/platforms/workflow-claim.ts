import type { DeliveryOutcome } from "../core/types.js";

/** Run a continuation after its atomic claim and always attempt to release that claim. */
export async function runClaimedWorkflow(
  store: { release?(id: string): Promise<void> },
  id: string,
  run: () => Promise<DeliveryOutcome>,
): Promise<DeliveryOutcome> {
  let outcome: DeliveryOutcome | undefined;

  try {
    outcome = await run();
  } finally {
    try {
      await store.release?.(id);
    } catch (error) {
      if (outcome?.state !== "published") throw error;

      // Keep provider warnings and any separate workflow save failure.
      outcome = {
        ...outcome,
        issues: [
          ...(outcome.issues ?? []),
          {
            code: "workflow.claim_release_failed",
            message: "The post was published. Check the workflow claim before continuing.",
            severity: "warning",
          },
        ],
      };
    }
  }

  return outcome;
}
