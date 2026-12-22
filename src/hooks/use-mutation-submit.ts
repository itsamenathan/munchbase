"use client";

import { useCallback, type FormEvent } from "react";
import type { AppMutationResult } from "@/hooks/use-app-mutation";
import type { EditProblem } from "@/hooks/use-edit-session";
import { hasEntryChanges, pruneUnchangedFields } from "@/lib/entry-edit";
import { addListHistoryDepth, restaurantOriginHref, type AddListStep, type RestaurantOrigin } from "@/lib/routes";
import type { RatingDefinition } from "@/lib/types";

type Options = {
  activeListId: number | null;
  restaurantOrigin: RestaurantOrigin;
  addListStep: AddListStep;
  /** True when the Add list wizard was opened in-app, so its history can be rewound. */
  addListOpenedInApp: () => boolean;
  submitMutation: (formData: FormData) => Promise<AppMutationResult>;
  /** Used to tell which ratings changed when an edit is saved. */
  ratingDefinitions: RatingDefinition[];
  /** The notes and ratings edit is done; closes it, refreshing when the server has something new. */
  onEditSaved: (refresh: boolean) => void;
  /** The server refused the edit. The form stays open, so nothing typed is lost. */
  onEditRejected: (problem: EditProblem) => void;
  onRestaurantDeleted: () => void;
  /** Any other change the server refused. */
  onFailure: (result: { message: string; redirectTo: string }) => void;
  navigate: {
    back: () => void;
    push: (href: string) => void;
    replace: (href: string) => void;
    refresh: () => void;
  };
};

/**
 * Intercepts every `/mutate` form submission bubbling up through AppShell and
 * routes the response, instead of letting the browser do a full page POST.
 *
 * Attach the returned handler to a container's onSubmit — the app has no Server
 * Actions, so all writes are plain forms posting to `/mutate`.
 */
export function useMutationSubmit({
  activeListId,
  restaurantOrigin,
  addListStep,
  addListOpenedInApp,
  submitMutation,
  ratingDefinitions,
  onEditSaved,
  onEditRejected,
  onRestaurantDeleted,
  onFailure,
  navigate,
}: Options) {
  return useCallback(
    async (event: FormEvent<HTMLElement>) => {
      if (event.defaultPrevented) return;
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || new URL(form.action, window.location.href).pathname !== "/mutate") return;
      event.preventDefault();

      const action = String(new FormData(form).get("__action") ?? "");
      // The sheet is a mobile overlay: replace so it does not stack another entry.
      const fromAddSheet = form.closest(".add-restaurant-sheet") !== null;
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      if (submitter instanceof HTMLButtonElement) submitter.disabled = true;

      try {
        const formData = new FormData(form);
        if (action === "updateEntryAndRatings") {
          // Send only what was changed, so a save cannot overwrite what someone else changed in a field left alone.
          pruneUnchangedFields(formData, ratingDefinitions);
          if (!hasEntryChanges(formData)) {
            onEditSaved(false);
            return;
          }
        }
        const result = await submitMutation(formData);
        if (!result.ok) {
          if (result.code === "offline") return;
          if (action === "updateEntryAndRatings") {
            onEditRejected({
              restaurantId: Number(formData.get("restaurantId")),
              message: result.message,
              fields: result.conflicts ?? [],
            });
          } else {
            onFailure(result);
          }
          return;
        }
        if (action === "updateEntryAndRatings") {
          onEditSaved(!result.queued);
        } else if (action === "createList" && addListOpenedInApp()) {
          // Rewind past every wizard step, then redirect once the pop lands.
          window.addEventListener("popstate", () => {
            navigate.replace(result.redirectTo);
            navigate.refresh();
          }, { once: true });
          window.history.go(-addListHistoryDepth(addListStep));
        } else if (["addRestaurant", "attachRestaurantToList"].includes(action)) {
          if (fromAddSheet) navigate.replace(result.redirectTo);
          else navigate.push(result.redirectTo);
          if (!result.queued) navigate.refresh();
        } else if (action === "deleteRestaurant") {
          onRestaurantDeleted();
          navigate.replace(restaurantOriginHref(restaurantOrigin, activeListId));
          if (!result.queued) navigate.refresh();
        } else if (["createList", "deleteList"].includes(action)) {
          navigate.replace(result.redirectTo);
          if (!result.queued) navigate.refresh();
        } else if (result.redirectTo !== `${window.location.pathname}${window.location.search}`) {
          navigate.replace(result.redirectTo);
          if (!result.queued) navigate.refresh();
        } else if (!result.queued) {
          navigate.refresh();
        }
      } finally {
        if (submitter instanceof HTMLButtonElement) submitter.disabled = false;
      }
    },
    [activeListId, addListOpenedInApp, addListStep, navigate, onEditRejected, onEditSaved, onFailure, onRestaurantDeleted, ratingDefinitions, restaurantOrigin, submitMutation],
  );
}
