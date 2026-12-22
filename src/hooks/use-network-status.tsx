"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import type { AppMutationResult } from "@/hooks/use-app-mutation";
import { CSRF_FIELD } from "@/lib/csrf-constants";
import { readCsrfToken } from "@/lib/csrf-client";
import type { MutationOptions } from "@/lib/mutation-client";
import { getOfflineMetadata, markOfflineDataSynced, restaurantIdFromQueuedAction } from "@/lib/offline-db";
import type { Blocker } from "@/lib/offline-replay";
import { PendingChanges } from "@/lib/pending-changes";
import type { AppState } from "@/lib/types";

type NetworkState = {
  online: boolean;
  /** What to show: the server's state plus changes still waiting on this device. */
  state: AppState;
  submit: (formData: FormData, options?: MutationOptions) => Promise<AppMutationResult>;
  queuedCount: number;
  pendingRestaurantIds: number[];
  blockedMessage: string | null;
  syncedMessage: string | null;
  /** Why the last sync stopped, or null. */
  syncBlocker: Blocker | null;
  /** Name of the Restaurant whose change stopped the sync, when it is known. */
  blockedRestaurantName: string | null;
  /** "keep" sends the stopped change again; "discard" drops the fields or the change the server refused. */
  resolveSyncBlocker: (choice: "keep" | "discard") => Promise<void>;
  syncing: boolean;
  lastSyncedAt: number | null;
  /** The connection came back and waiting changes were sent, so the page can reload once nothing is being edited. */
  reloadDue: boolean;
  reportBlocked: (message: string) => void;
};

const NetworkContext = createContext<NetworkState | null>(null);

function onlineSnapshot() {
  return navigator.onLine;
}

export function NetworkProvider({
  children,
  state: serverState,
  initiallyOffline = false,
  checkOrigin = true,
}: {
  children: ReactNode;
  /** The latest copy from the server, or the one saved on this device. Remount for a different user. */
  state: AppState;
  initiallyOffline?: boolean;
  checkOrigin?: boolean;
}) {
  const router = useRouter();
  const userId = serverState.user.id;
  const [changes] = useState(() => new PendingChanges(serverState));
  const { state, queue, syncing, blocker: syncBlocker } = useSyncExternalStore(changes.subscribe, changes.getSnapshot, changes.getSnapshot);
  const browserOnline = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("online", onStoreChange);
      window.addEventListener("offline", onStoreChange);
      return () => {
        window.removeEventListener("online", onStoreChange);
        window.removeEventListener("offline", onStoreChange);
      };
    },
    onlineSnapshot,
    () => true,
  );
  const [originAvailable, setOriginAvailable] = useState(!initiallyOffline);
  const online = browserOnline && originAvailable;
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const [syncedMessage, setSyncedMessage] = useState<string | null>(null);
  // Bumped to run the sync again: a stopped change was resolved, or a new one joined the queue.
  const [drainTick, setDrainTick] = useState(0);
  const [reloadDue, setReloadDue] = useState(false);
  const reconnected = useRef(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const blockedTimer = useRef<number | null>(null);

  useEffect(() => changes.setServerState(serverState), [changes, serverState]);

  const reportBlocked = useCallback((message: string) => {
    setBlockedMessage(message);
    if (blockedTimer.current !== null) window.clearTimeout(blockedTimer.current);
    blockedTimer.current = window.setTimeout(() => setBlockedMessage(null), 5000);
  }, []);

  useEffect(() => {
    if (!checkOrigin || !browserOnline || originAvailable) return;
    let cancelled = false;
    const check = async () => {
      try {
        const response = await fetch("/api/health/live", { cache: "no-store" });
        if (!cancelled && response.ok) setOriginAvailable(true);
      } catch {
        // Stay offline and try again. The queue must not drain against a dead origin.
      }
    };
    void check();
    const interval = window.setInterval(() => void check(), 10000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [browserOnline, checkOrigin, originAvailable]);

  useEffect(() => () => {
    if (blockedTimer.current !== null) window.clearTimeout(blockedTimer.current);
  }, []);

  useEffect(() => {
    const warn = (error: unknown) => console.warn("Munchbase offline queue unavailable", error);
    void changes.load().catch(warn);
    void getOfflineMetadata()
      .then((metadata) => { if (metadata?.userId === userId) setLastSyncedAt(metadata.lastSyncedAt); })
      .catch(warn);
  }, [changes, userId]);

  useEffect(() => {
    const onReconnect = () => { reconnected.current = true; };
    window.addEventListener("online", onReconnect);
    return () => window.removeEventListener("online", onReconnect);
  }, []);

  const submit = useCallback(async (formData: FormData, options?: MutationOptions) => {
    const result = await changes.submit(formData, {
      ...options,
      online,
      currentHref: `${window.location.pathname}${window.location.search}`,
      onUnreachable: () => setOriginAvailable(false),
    });
    if (!result.ok && result.code === "offline") reportBlocked(result.message);
    // Queued behind an older change to the same Restaurant, so send both now.
    if (result.ok && result.queued && online) setDrainTick((tick) => tick + 1);
    return result;
  }, [changes, online, reportBlocked]);

  // Logout remains a normal server request, but it still needs a fresh CSRF
  // token. Keep cached data when a session merely expires; explicit logout is
  // the path that clears it.
  useEffect(() => {
    function handleSubmit(event: SubmitEvent) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const url = new URL(form.action, window.location.href);
      if (url.pathname !== "/logout") return;
      if (!online) {
        event.preventDefault();
        reportBlocked("Sign out needs a connection.");
        return;
      }
      let csrfInput = form.querySelector<HTMLInputElement>(`input[name="${CSRF_FIELD}"]`);
      if (!csrfInput) {
        csrfInput = document.createElement("input");
        csrfInput.type = "hidden";
        csrfInput.name = CSRF_FIELD;
        form.prepend(csrfInput);
      }
      csrfInput.value = readCsrfToken();
    }

    document.addEventListener("submit", handleSubmit);
    return () => document.removeEventListener("submit", handleSubmit);
  }, [online, reportBlocked]);

  useEffect(() => {
    if (!online) return;
    void changes.sync().then(async (succeeded) => {
      const unreachable = changes.getSnapshot().blocker?.kind === "network";
      if (unreachable) setOriginAvailable(false);
      if (succeeded) {
        await markOfflineDataSynced(userId).catch(() => undefined);
        setLastSyncedAt(Date.now());
        setSyncedMessage(`Synced ${succeeded} change${succeeded === 1 ? "" : "s"}.`);
        window.setTimeout(() => setSyncedMessage(null), 4000);
        router.refresh();
      }
      if (reconnected.current && !unreachable) {
        reconnected.current = false;
        setReloadDue(true);
      }
    });
  }, [changes, drainTick, online, router, userId]);

  const resolveSyncBlocker = useCallback(async (choice: "keep" | "discard") => {
    await changes.resolveBlocker(choice);
    if (choice === "discard") router.refresh();
    setDrainTick((tick) => tick + 1);
  }, [changes, router]);

  const pendingRestaurantIds = useMemo(
    () => [...new Set(queue.map(restaurantIdFromQueuedAction).filter((id) => id !== null))],
    [queue],
  );
  const blockedAction = syncBlocker && "actionId" in syncBlocker ? queue.find((action) => action.id === syncBlocker.actionId) : undefined;
  const blockedRestaurantId = blockedAction ? restaurantIdFromQueuedAction(blockedAction) : null;

  return (
    <NetworkContext.Provider value={{
      online,
      state,
      submit,
      queuedCount: queue.length,
      pendingRestaurantIds,
      blockedMessage,
      syncedMessage,
      syncBlocker,
      blockedRestaurantName: state.allRestaurants.find((restaurant) => restaurant.id === blockedRestaurantId)?.name ?? null,
      resolveSyncBlocker,
      syncing,
      lastSyncedAt,
      reloadDue,
      reportBlocked,
    }}>
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetworkStatus() {
  const context = useContext(NetworkContext);
  if (!context) throw new Error("useNetworkStatus must be used inside NetworkProvider.");
  return context;
}
