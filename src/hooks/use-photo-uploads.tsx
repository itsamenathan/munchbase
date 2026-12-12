"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createPhotoUploads, isSaved } from "@/lib/photo-uploads";
import type { Restaurant } from "@/lib/types";

const Uploads = createContext<ReturnType<typeof createPhotoUploads> | null>(null);

// Stay above the mobile and split layouts, but release previews when leaving the Restaurant.
export function PhotoUploadProvider({ restaurantId, children }: { restaurantId: number | null; children: ReactNode }) {
  const router = useRouter();
  const session = useMemo(() => restaurantId === null ? null : createPhotoUploads(restaurantId, () => router.refresh()),
    [restaurantId, router]);
  useEffect(() => () => session?.clear(), [session]);
  return <Uploads.Provider value={session}>{children}</Uploads.Provider>;
}

export function usePhotoUploads(saved: Restaurant["photos"]) {
  const session = useContext(Uploads);
  if (!session) throw new Error("Photo uploads require an open Restaurant.");
  const pending = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  useEffect(() => session.reconcile(saved), [session, saved, pending]);
  return {
    addFiles: session.addFiles,
    retry: session.retry,
    remove: session.remove,
    visiblePending: pending.filter((item) => !isSaved(item, saved)),
  };
}
