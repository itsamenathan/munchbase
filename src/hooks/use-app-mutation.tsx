"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { MutationOptions, MutationResponse } from "@/lib/mutation-client";

export type AppMutationResult = MutationResponse & { queued: boolean };

type AppMutationContextValue = {
  submit: (formData: FormData, options?: MutationOptions) => Promise<AppMutationResult>;
};

const AppMutationContext = createContext<AppMutationContextValue | null>(null);

export function AppMutationProvider({
  children,
  submit,
}: {
  children?: ReactNode;
  submit: AppMutationContextValue["submit"];
}) {
  return <AppMutationContext.Provider value={{ submit }}>{children}</AppMutationContext.Provider>;
}

export function useAppMutation() {
  const context = useContext(AppMutationContext);
  if (!context) throw new Error("useAppMutation must be used inside AppMutationProvider.");
  return context;
}

/**
 * Saves a change from code rather than a plain `/mutate` form, then refreshes.
 * Resolves to null once saved, or to the message to show when it was not. The
 * caller must show it: never treat a save as done without checking.
 */
export function useSaveChange() {
  const { submit } = useAppMutation();
  const router = useRouter();
  return useCallback(async (change: FormData | Record<string, string>, options?: MutationOptions): Promise<string | null> => {
    let formData: FormData;
    if (change instanceof FormData) formData = change;
    else {
      formData = new FormData();
      for (const [key, value] of Object.entries(change)) formData.set(key, value);
    }
    const result = await submit(formData, options);
    if (!result.ok) return result.message;
    if (!result.queued) router.refresh();
    return null;
  }, [router, submit]);
}
