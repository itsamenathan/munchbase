import { submitMutationData } from "@/lib/mutation-client";
import { createOfflineMutationId, getQueuedActions, removeQueuedAction, updateQueuedActionFailure } from "@/lib/offline-db";
import { restoreMutationFormData } from "@/lib/offline-mutations";
import type { EditConflict } from "@/lib/entry-edit";

type Blocker =
  | { kind: "conflict"; actionId: number; message: string; fields: EditConflict[] }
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

export async function replayQueue(userId: number): Promise<{ succeeded: number; blocker?: Blocker }> {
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
          : { kind: "response", message: result.message };
        return { succeeded, blocker };
      }
      await removeQueuedAction(action.id);
      succeeded++;
    }
    return { succeeded };
  } catch (error) {
    return { succeeded, blocker: { kind: "storage", message: message(error) } };
  }
}
