// Changes that have not reached the server yet, and what the screen shows because of
// them: always the server's state with the queued changes applied on top. A reload, a
// refresh or a failed sync can therefore never hide a change that is still waiting.
import type { AppMutationResult } from "@/hooks/use-app-mutation";
import { submitMutationData, type MutationOptions } from "@/lib/mutation-client";
import {
  cacheAppStateSnapshot,
  createOfflineMutationId,
  enqueueMutationWithState,
  getQueuedActions,
  removeQueuedAction,
  reportCacheFailure,
  resolveQueuedConflict,
  restaurantIdFromPayload,
  restaurantIdFromQueuedAction,
  type QueuedAction,
  type SerializedFormData,
} from "@/lib/offline-db";
import {
  applyOfflineMutation,
  restoreMutationFormData,
  serializeMutationFormData,
  supportsOfflineMutation,
  UnsupportedOfflineMutationError,
} from "@/lib/offline-mutations";
import { replayQueue, type Blocker } from "@/lib/offline-replay";
import type { AppState } from "@/lib/types";

export type PendingSnapshot = {
  /** What to show: the server's state plus every queued change. */
  state: AppState;
  queue: QueuedAction[];
  syncing: boolean;
  /** Why the last sync stopped, or null. */
  blocker: Blocker | null;
};

type SubmitOptions = MutationOptions & {
  online: boolean;
  /** Where the app is now, for results that do not navigate. */
  currentHref: string;
  /** The server could not be reached, so callers should stop treating it as online. */
  onUnreachable: () => void;
};

type Change = Pick<QueuedAction, "action" | "payload" | "mutationId">;

/** Applies a change, or leaves the state alone when it no longer fits, such as an edit to a deleted Restaurant. */
function applyIfPossible(state: AppState, { action, payload, mutationId }: Change) {
  try {
    return applyOfflineMutation(state, action, serializeMutationFormData(restoreMutationFormData(payload)), mutationId);
  } catch {
    return state;
  }
}

export class PendingChanges {
  private readonly userId: number;
  private server: AppState;
  private snapshot: PendingSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(serverState: AppState) {
    this.userId = serverState.user.id;
    this.server = serverState;
    this.snapshot = { state: serverState, queue: [], syncing: false, blocker: null };
  }

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(change: Partial<Omit<PendingSnapshot, "state">> = {}) {
    const next = { ...this.snapshot, ...change };
    this.snapshot = { ...next, state: next.queue.reduce(applyIfPossible, this.server) };
    for (const listener of this.listeners) listener();
  }

  private async readQueue() {
    this.publish({ queue: await getQueuedActions(this.userId) });
  }

  /** Reads changes left from an earlier visit and saves this state for offline use. */
  async load() {
    await Promise.all([this.readQueue(), cacheAppStateSnapshot(this.server)]);
  }

  /** Takes a newer copy from the server. */
  setServerState(state: AppState) {
    if (state === this.server) return;
    this.server = state;
    this.publish();
    void cacheAppStateSnapshot(state).catch(reportCacheFailure);
  }

  /** The server has this change now, so it stays visible until the next copy arrives. */
  private confirm(change: Change) {
    this.server = applyIfPossible(this.server, change);
    void cacheAppStateSnapshot(this.server).catch(reportCacheFailure);
  }

  private async enqueue(action: string, payload: SerializedFormData, mutationId: string) {
    if (!supportsOfflineMutation(action)) throw new UnsupportedOfflineMutationError();
    // Throws when the change is not valid, before it is stored.
    applyOfflineMutation(this.snapshot.state, action, payload, mutationId);
    await enqueueMutationWithState(this.userId, action, payload, this.server, mutationId);
    await this.readQueue();
  }

  /**
   * Sends a change, or queues it when the server cannot be reached or an older change
   * to the same Restaurant is still waiting. Call `sync` when it was queued while online.
   */
  async submit(formData: FormData, { online, currentHref, onUnreachable, ...options }: SubmitOptions): Promise<AppMutationResult> {
    const action = String(formData.get("__action") ?? "");
    const queueable = supportsOfflineMutation(action);
    const mutationId = createOfflineMutationId();
    if (queueable) formData.set("__mutationId", mutationId);
    const queued: AppMutationResult = { ok: true, redirectTo: currentHref, queued: true };
    try {
      const payload = serializeMutationFormData(formData);
      if (!online) {
        await this.enqueue(action, payload, mutationId);
        return queued;
      }
      const restaurantId = restaurantIdFromPayload(payload);
      if (queueable && restaurantId !== null && this.snapshot.queue.some((item) => restaurantIdFromQueuedAction(item) === restaurantId)) {
        // An older change to this Restaurant is still waiting. Sending this one first would let that one overwrite it.
        await this.enqueue(action, payload, mutationId);
        return queued;
      }
      try {
        const result = await submitMutationData(formData, options);
        if (result.ok && queueable) {
          this.confirm({ action, payload, mutationId });
          this.publish();
        }
        return { ...result, queued: false };
      } catch (error) {
        if (!queueable) throw error;
        onUnreachable();
        await this.enqueue(action, payload, mutationId);
        return queued;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "This change needs a connection.";
      return { ok: false, code: "offline", message, redirectTo: currentHref, queued: false };
    }
  }

  /** Sends everything that is waiting. Resolves to how many changes went through. */
  async sync(): Promise<number> {
    if (this.snapshot.syncing) return 0;
    this.publish({ syncing: true, blocker: null });
    let total = 0;
    let blocker: Blocker | null = null;
    try {
      // Changes made while syncing join the queue, so look again until it is empty.
      for (;;) {
        const result = await replayQueue(this.userId, (action) => {
          this.confirm(action);
          this.publish({ queue: this.snapshot.queue.filter((item) => item.id !== action.id) });
        });
        total += result.succeeded;
        blocker = result.blocker ?? null;
        await this.readQueue();
        if (blocker || !result.succeeded || !this.snapshot.queue.length) break;
      }
    } catch (error) {
      blocker = { kind: "storage", message: error instanceof Error ? error.message : "Sync failed." };
    } finally {
      this.publish({ syncing: false, blocker });
    }
    return total;
  }

  /** "keep" sends the blocked change again, over someone else's when it conflicted. "discard" drops what was refused. */
  async resolveBlocker(choice: "keep" | "discard") {
    const { blocker } = this.snapshot;
    if (blocker?.kind === "conflict") await resolveQueuedConflict(blocker.actionId, blocker.fields, choice);
    else if (blocker?.kind === "rejected" && choice === "discard") await removeQueuedAction(blocker.actionId);
    await this.readQueue();
    this.publish({ blocker: null });
  }
}
