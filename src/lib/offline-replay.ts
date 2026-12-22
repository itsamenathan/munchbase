import { submitMutationData } from "@/lib/mutation-client";
import { createOfflineMutationId, getQueuedActions, removeQueuedAction, updateQueuedActionFailure, type QueuedAction } from "@/lib/offline-db";
import { restoreMutationFormData } from "@/lib/offline-mutations";
import type { EditConflict } from "@/lib/entry-edit";

export type Blocker =
  | { kind: "conflict"; actionId: number; message: string; fields: EditConflict[] }
  /** The server answered and refused the change. */
  | { kind: "rejected"; actionId: number; message: string }
  | { kind: "network" | "storage" | "response"; message: string };

function message(error: unknown) {
  return error instanceof Error ? error.message : "Sync failed.";
}

async function submit(form: FormData) {
  try {
    return await submitMutationData(form);
  } catch (error) {
    // Retry a failed fetch once with the same mutation ID. A malformed response may follow a successful write.
    if (!(error instanceof TypeError)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return submitMutationData(form);
  }
}

/** Sends queued changes in order, stopping at the first one that does not go through. */
export async function replayQueue(userId: number, onSynced?: (action: QueuedAction) => void): Promise<{ succeeded: number; blocker?: Blocker }> {
  let succeeded = 0;
  try {
    for (const action of await getQueuedActions(userId)) {
      const form = restoreMutationFormData(action.payload);
      form.set("__mutationId", action.mutationId || createOfflineMutationId());
      let result;
      try {
        result = await submit(form);
      } catch (error) {
        await updateQueuedActionFailure(action.id, message(error));
        return { succeeded, blocker: { kind: error instanceof TypeError ? "network" : "response", message: message(error) } };
      }
      if (!result.ok) {
        await updateQueuedActionFailure(action.id, result.message);
        const blocker: Blocker = result.code === "conflict"
          ? { kind: "conflict", actionId: action.id, message: result.message, fields: result.conflicts ?? [] }
          // Being signed out says nothing about this change, so it is not the one to blame.
          : result.code === "auth" || result.code === "csrf"
            ? { kind: "response", message: result.message }
            : { kind: "rejected", actionId: action.id, message: result.message };
        return { succeeded, blocker };
      }
      await removeQueuedAction(action.id);
      onSynced?.(action);
      succeeded++;
    }
    return { succeeded };
  } catch (error) {
    return { succeeded, blocker: { kind: "storage", message: message(error) } };
  }
}
