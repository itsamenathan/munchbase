import { submitMutationData } from "@/lib/mutation-client";

export type PendingPhoto = {
  key: string;
  preview: string;
  status: "uploading" | "failed" | "done";
  photoId?: number;
  error?: string;
};

export function isSaved(item: PendingPhoto, saved: { id: number }[]) {
  return item.status === "done" && saved.some((photo) => photo.id === item.photoId);
}

/** One in-memory session per open Restaurant. A grid can detach without ending the session. */
export function createPhotoUploads(restaurantId: number, refresh: () => void) {
  let pending: PendingPhoto[] = [];
  const listeners = new Set<() => void>();
  const files = new Map<string, File>();

  function publish(next: PendingPhoto[]) {
    pending = next;
    listeners.forEach((listener) => listener());
  }

  function remove(key: string) {
    const item = pending.find((photo) => photo.key === key);
    if (!item) return;
    URL.revokeObjectURL(item.preview);
    files.delete(key);
    publish(pending.filter((photo) => photo !== item));
  }

  async function upload(key: string, retry = false) {
    const file = files.get(key);
    if (!file) return;
    const patch = (change: Partial<PendingPhoto>) => {
      if (files.has(key)) publish(pending.map((item) => item.key === key ? { ...item, ...change } : item));
    };
    if (retry) patch({ status: "uploading", error: undefined });
    const form = new FormData();
    form.set("__action", "uploadRestaurantPhoto");
    form.set("restaurantId", String(restaurantId));
    form.set("photo", file);
    try {
      const result = await submitMutationData(form);
      if (!result.ok) throw new Error(result.message);
      patch({ status: "done", photoId: result.photoId });
      files.delete(key);
      refresh();
    } catch (error) {
      patch({ status: "failed", error: error instanceof Error ? error.message : "Photo failed to upload." });
    }
  }

  return {
    snapshot: () => pending,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    addFiles(batch: File[]) {
      for (const file of batch) {
        const key = URL.createObjectURL(file);
        files.set(key, file);
        publish([...pending, { key, preview: key, status: "uploading" }]);
        void upload(key);
      }
    },
    retry(key: string) {
      if (pending.some((item) => item.key === key && item.status === "failed")) void upload(key, true);
    },
    remove,
    reconcile(saved: { id: number }[]) {
      for (const item of pending) {
        if (isSaved(item, saved)) remove(item.key);
      }
    },
    clear() {
      for (const item of pending) remove(item.key);
    },
  };
}
