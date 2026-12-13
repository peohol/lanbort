"use client";

import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  clearDraft,
  type DraftFields,
  forgetDrafts,
  readDraft,
  sameShape,
  sameValue,
  tabStorage,
  updateDraft,
} from "./drafts";
import { changedFields, restoreFields } from "./form-draft";

const DraftOwner = createContext<string | null>(null);

/**
 * Drafts belong to the signed-in account (`drafts.ts`); signed out, none
 * are kept or shown. Any other account's drafts in this tab are removed
 * once one signs in, so they are never shown to someone else. Signed out
 * they stay, for the same account signing in again.
 */
export function DraftAccount({
  userId,
  children,
}: {
  userId: string | null;
  children: ReactNode;
}) {
  useEffect(() => {
    const storage = tabStorage();
    if (storage && userId) forgetDrafts(storage, userId);
  }, [userId]);

  return <DraftOwner.Provider value={userId}>{children}</DraftOwner.Provider>;
}

/** Removes every draft in this tab, as the user signs out. */
export function forgetAllDrafts() {
  const storage = tabStorage();
  if (storage) forgetDrafts(storage);
}

/** One form's draft. Without an account or storage it keeps nothing. */
export interface Draft {
  /** Whether what is filled in is kept here. */
  readonly kept: boolean;
  read(): DraftFields;
  /** Sets fields; `undefined` removes one. False if it was not kept. */
  update(change: DraftFields): boolean;
  /** Sent, or cancelled: nothing is kept any longer. */
  clear(): void;
}

const nothingKept: Draft = {
  kept: false,
  read: () => ({}),
  update: () => false,
  clear: () => {},
};

/**
 * The draft of the form named `name`, a name no other form of the
 * account's uses, such as `foresporsel:{objectId}`. «Avbryt» on a task
 * page (UX-IA-013) discards it; going elsewhere does not.
 */
export function useDraft(name: string | undefined): Draft {
  const userId = useContext(DraftOwner);
  const draft = useMemo((): Draft => {
    const storage = tabStorage();
    if (!userId || !name || !storage) return nothingKept;

    return {
      kept: true,
      read: () => readDraft(storage, userId, name),
      update: (change) => updateDraft(storage, userId, name, change),
      clear: () => clearDraft(storage, userId, name),
    };
  }, [userId, name]);

  useEffect(() => {
    if (!draft.kept) return;
    const cancel = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest?.("a.task-cancel")) {
        draft.clear();
      }
    };
    document.addEventListener("click", cancel);
    return () => document.removeEventListener("click", cancel);
  }, [draft]);

  return draft;
}

/**
 * Calls `restore` with what the draft keeps, if anything, once the form is
 * first shown (which must match the server's page) and again for another
 * draft.
 */
export function useRestoredDraft(
  draft: Draft,
  restore: (fields: DraftFields) => void,
) {
  const latest = useRef(restore);
  useEffect(() => {
    latest.current = restore;
  });
  const restored = useRef<Draft | null>(null);
  useEffect(() => {
    if (restored.current === draft) return;
    restored.current = draft;
    const fields = draft.read();
    if (Object.keys(fields).length > 0) latest.current(fields);
  }, [draft]);
}

/**
 * Like `useState`, for a value the user fills in: kept in the draft as it
 * changes, and put back from it once the page is shown again. A value back
 * where it started is not kept. `accept` says what a kept value may be;
 * by default, the same kind of value as `initial`.
 */
export function useDraftState<T>(
  draft: Draft,
  field: string,
  initial: T | (() => T),
  accept?: (value: unknown) => boolean,
): [T, (next: T | ((current: T) => T)) => void] {
  const [value, setValue] = useState(initial);
  const start = useRef(value);

  useRestoredDraft(draft, (fields) => {
    const kept = fields[field];
    const fits = accept ?? ((each) => sameShape(each, start.current));
    if (kept !== undefined && fits(kept)) setValue(kept as T);
  });

  const set = useCallback(
    (next: T | ((current: T) => T)) =>
      setValue((current) => {
        const value =
          typeof next === "function"
            ? (next as (current: T) => T)(current)
            : next;
        draft.update({
          [field]: sameValue(value, start.current) ? undefined : value,
        });
        return value;
      }),
    [draft, field],
  );

  return [value, set];
}

/** For `useDraftState`: a kept value must be one of these. */
export const oneOf =
  (values: readonly unknown[]) =>
  (value: unknown): boolean =>
    values.includes(value);

/**
 * Keeps what the user types in a form's named controls (`form-draft.ts`),
 * and puts it back once the form is shown again. A form in a closed
 * `<details>` is opened, so what was kept is seen.
 */
export function useFormDraft(
  form: RefObject<HTMLFormElement | null>,
  draft: Draft,
) {
  useEffect(() => {
    const element = form.current;
    if (!element || !draft.kept) return;
    const controls = () =>
      Array.from(element.elements).filter(
        (control) =>
          control instanceof HTMLInputElement ||
          control instanceof HTMLTextAreaElement ||
          control instanceof HTMLSelectElement,
      );

    if (restoreFields(controls(), draft.read())) {
      const details = element.closest("details");
      if (details) details.open = true;
    }

    const keep = () => draft.update(changedFields(controls()));
    element.addEventListener("input", keep);
    element.addEventListener("change", keep);
    return () => {
      element.removeEventListener("input", keep);
      element.removeEventListener("change", keep);
    };
  }, [form, draft]);
}
