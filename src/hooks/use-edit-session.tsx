"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EditConflict } from "@/lib/entry-edit";
import type { RatingValue } from "@/lib/types";

/** A save the server refused. `fields` is empty when the reason was not someone else's change. */
export type EditProblem = { restaurantId: number; message: string; fields: EditConflict[] };

/** The stored notes and ratings, loaded when the Edit button was pressed. */
export type FreshEditStart = { restaurantId: number; notes: string | null; ratings: RatingValue[] };

/** Asks before an unsaved draft is lost. Returns true when it asked; `proceed` then runs if the person discards. */
type LeaveGuard = (proceed: () => void) => boolean;

type EditSessionContextValue = {
  /** A rejected save, kept so the edit form that is still on screen can say so. */
  problem: EditProblem | null;
  setProblem: (problem: EditProblem | null) => void;
  /**
   * Freshly loaded values for an edit that is about to start. The Restaurant
   * detail remounts when edit mode opens, so they have to live above it.
   */
  freshStart: FreshEditStart | null;
  setFreshStart: (start: FreshEditStart | null) => void;
  /** Installs the edit form's guard while it is on screen. Returns the cleanup. */
  guardLeaving: (guard: LeaveGuard) => () => void;
  /** False once the edit was saved or discarded, even while its form is still on screen. */
  isGuarding: () => boolean;
  /** The edit is saved, discarded or gone, so leaving it needs no question. */
  endEdit: () => void;
};

const EditSessionContext = createContext<EditSessionContextValue>({
  problem: null,
  setProblem: () => undefined,
  freshStart: null,
  setFreshStart: () => undefined,
  guardLeaving: () => () => undefined,
  isGuarding: () => false,
  endEdit: () => undefined,
});

export function EditSessionProvider({ value, children }: { value: EditSessionContextValue; children?: ReactNode }) {
  return <EditSessionContext.Provider value={value}>{children}</EditSessionContext.Provider>;
}

export function useEditSession() {
  return useContext(EditSessionContext);
}

type Navigation = {
  push: (href: string) => void;
  replace: (href: string) => void;
  back: () => void;
  refresh: () => void;
};

/** True when `href` would close the edit form that is open now. */
function leavesEdit(href: string) {
  const target = new URL(href, window.location.href);
  return target.pathname !== window.location.pathname || !target.searchParams.has("edit");
}

/**
 * Wraps navigation so an unsaved draft is never dropped without asking, whichever
 * way someone leaves: a tab, a List, another Restaurant or a panel. Back is
 * guarded by the edit form itself, since it can only be caught after it happened.
 */
export function useGuardedNavigation(navigation: Navigation) {
  const guardRef = useRef<LeaveGuard | null>(null);

  const guardLeaving = useCallback((guard: LeaveGuard) => {
    guardRef.current = guard;
    return () => {
      if (guardRef.current === guard) guardRef.current = null;
    };
  }, []);

  /** Returns true when leaving for `href` has to wait for an answer. */
  const askBeforeLeaving = useCallback((href: string, proceed: () => void) =>
    Boolean(guardRef.current && leavesEdit(href) && guardRef.current(proceed)), []);

  const isGuarding = useCallback(() => guardRef.current !== null, []);
  const endEdit = useCallback(() => { guardRef.current = null; }, []);

  const navigate = useMemo(() => ({
    ...navigation,
    push: (href: string) => {
      if (!askBeforeLeaving(href, () => navigation.push(href))) navigation.push(href);
    },
    replace: (href: string) => {
      if (!askBeforeLeaving(href, () => navigation.replace(href))) navigation.replace(href);
    },
  }), [askBeforeLeaving, navigation]);

  const guard = useMemo(() => ({ guardLeaving, isGuarding, endEdit }), [endEdit, guardLeaving, isGuarding]);
  return { navigate, askBeforeLeaving, guard };
}

/**
 * Owns one edit of a Restaurant's notes and ratings from AppShell's side: opening
 * and closing it through history, the values it starts from, and a refused save.
 */
export function useEditSessionState({ editing, previewHref, editHref, navigate, guard }: {
  editing: boolean;
  /** Null when no Restaurant is open. */
  previewHref: string | null;
  editHref: string | null;
  navigate: Navigation;
  guard: Pick<EditSessionContextValue, "guardLeaving" | "isGuarding" | "endEdit">;
}) {
  const [problem, setProblem] = useState<EditProblem | null>(null);
  const [freshStart, setFreshStart] = useState<FreshEditStart | null>(null);
  const hasPreviewRef = useRef(false);
  const openedFromPreviewRef = useRef(false);
  const pendingRefreshRef = useRef(false);

  // An edit link opened directly has no preview behind it. Add one, so Back closes the edit rather than the app.
  useEffect(() => {
    if (!editing || !previewHref || !editHref) return;
    if (!openedFromPreviewRef.current) {
      const currentState = window.history.state;
      window.history.replaceState(currentState, "", previewHref);
      window.history.pushState(currentState, "", editHref);
    }
    openedFromPreviewRef.current = false;
    hasPreviewRef.current = true;
  }, [editHref, editing, previewHref]);

  useEffect(() => {
    if (editing || !pendingRefreshRef.current) return;
    pendingRefreshRef.current = false;
    navigate.refresh();
  }, [editing, navigate]);

  const setEditing = (edit: boolean) => {
    if (!editHref) return;
    if (!edit) {
      navigate.back();
      return;
    }
    openedFromPreviewRef.current = true;
    hasPreviewRef.current = true;
    navigate.push(editHref);
  };

  /** Closes the edit after a save. The refresh waits until edit mode is gone. */
  const finish = useCallback((refresh: boolean) => {
    guard.endEdit();
    setProblem(null);
    setFreshStart(null);
    if (refresh) pendingRefreshRef.current = true;
    navigate.back();
  }, [guard, navigate]);

  const hasPreview = useCallback(() => hasPreviewRef.current, []);
  const forgetPreview = useCallback(() => { hasPreviewRef.current = false; }, []);

  const value = useMemo(
    () => ({ problem, setProblem, freshStart, setFreshStart, ...guard }),
    [freshStart, guard, problem],
  );
  return { value, setEditing, finish, hasPreview, forgetPreview };
}
