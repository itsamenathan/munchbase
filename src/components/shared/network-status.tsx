"use client";

import { useNetworkStatus } from "@/hooks/use-network-status";

export function NetworkStatus() {
  const { online, queuedCount, blockedMessage, syncedMessage, syncBlocker, blockedRestaurantName, resolveSyncBlocker, syncing, lastSyncedAt } = useNetworkStatus();

  if (syncBlocker?.kind === "conflict" && online) {
    return (
      <div className="offline-banner conflict-sync-banner" role="alert">
        <strong>{syncBlocker.message}</strong>
        <span>
          Your change while offline: {syncBlocker.fields.map((field) => `${field.label} (now: ${field.display})`).join(", ")}.
        </span>
        <span className="conflict-actions">
          <button type="button" onClick={() => void resolveSyncBlocker("keep")}>Keep my changes</button>
          <button type="button" className="ghost-button" onClick={() => void resolveSyncBlocker("discard")}>Use their version</button>
        </span>
      </div>
    );
  }

  if (syncBlocker?.kind === "rejected" && online) {
    const behind = queuedCount - 1;
    return (
      <div className="offline-banner conflict-sync-banner" role="alert">
        <strong>A change{blockedRestaurantName ? ` to ${blockedRestaurantName}` : ""} couldn’t be saved: {syncBlocker.message}</strong>
        {behind > 0 ? <span>{behind} other change{behind === 1 ? " is" : "s are"} waiting behind it.</span> : null}
        <span className="conflict-actions">
          <button type="button" onClick={() => void resolveSyncBlocker("keep")}>Try again</button>
          <button
            type="button"
            className="ghost-button"
            onClick={() => { if (confirm("Discard this change? It was made offline and is only on this device.")) void resolveSyncBlocker("discard"); }}
          >
            Discard change
          </button>
        </span>
      </div>
    );
  }

  if (blockedMessage) {
    return <div className="offline-banner" role="alert">{blockedMessage}</div>;
  }

  if (online) {
    if (syncBlocker) {
      return (
        <div className="offline-banner" role="alert">
          {queuedCount > 0 ? `${queuedCount} pending. ` : ""}Sync failed: {syncBlocker.message}
        </div>
      );
    }
    if (syncing && queuedCount > 0) {
      return <div className="offline-banner" role="status">Syncing {queuedCount} pending change{queuedCount === 1 ? "" : "s"}...</div>;
    }
    if (queuedCount > 0) {
      return <div className="offline-banner" role="status">{queuedCount} change{queuedCount === 1 ? "" : "s"} saved on this device.</div>;
    }
    if (!syncedMessage) return null;
    return (
      <div className="offline-banner" role="status">
        {syncedMessage}
      </div>
    );
  }

  return (
    <div className="offline-banner" role="alert">
      {queuedCount > 0
        ? `You're offline. ${queuedCount} change${queuedCount === 1 ? "" : "s"} saved on this device and waiting to sync.`
        : `You're offline.${lastSyncedAt ? ` Last synced ${new Date(lastSyncedAt).toLocaleString()}.` : ""}`}
    </div>
  );
}
