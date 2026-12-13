/**
 * What the user has filled in but not sent yet, kept in this tab
 * (PS-NFR-006, UX-P22): through going elsewhere and back, reloading and
 * signing in again. One entry per form, named by the form and tied to the
 * signed-in account. It stays on the user's own device, in this tab only,
 * and never goes to the server, logs or analytics; it is gone once sent,
 * cancelled, the tab is closed or the user signs out.
 */

/** A draft's fields: plain JSON values, by the form's own names. */
export type DraftFields = Record<string, unknown>;

const prefix = "lanbort-utkast:";

const entryKey = (userId: string, name: string) => `${prefix}${userId}:${name}`;

/** The browser's tab storage, or none where it cannot be used. */
export function tabStorage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    // Storage the browser refuses, such as with every cookie blocked.
    return null;
  }
}

export function readDraft(
  storage: Storage,
  userId: string,
  name: string,
): DraftFields {
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(entryKey(userId, name)) ?? "null",
    );

    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as DraftFields)
      : {};
  } catch {
    return {};
  }
}

/**
 * Sets fields of a draft; a field set to `undefined` is removed, and a
 * draft with no fields left is removed with it. False when it could not be
 * kept, such as when the storage is full.
 */
export function updateDraft(
  storage: Storage,
  userId: string,
  name: string,
  change: DraftFields,
): boolean {
  const fields = { ...readDraft(storage, userId, name), ...change };

  for (const [field, value] of Object.entries(fields)) {
    if (value === undefined) delete fields[field];
  }

  try {
    if (Object.keys(fields).length === 0) {
      storage.removeItem(entryKey(userId, name));
    } else {
      storage.setItem(entryKey(userId, name), JSON.stringify(fields));
    }
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(storage: Storage, userId: string, name: string) {
  try {
    storage.removeItem(entryKey(userId, name));
  } catch {
    // Nothing kept, nothing to remove.
  }
}

/**
 * Removes the drafts in this tab: all of them when the user signs out, or,
 * with `keep`, those of any other account, so a draft is never shown to
 * someone else who signs in here.
 */
export function forgetDrafts(storage: Storage, keep?: string) {
  try {
    const keys = Array.from({ length: storage.length }, (_, index) =>
      storage.key(index),
    );

    for (const key of keys) {
      if (
        key?.startsWith(prefix) &&
        (keep === undefined || !key.startsWith(`${prefix}${keep}:`))
      ) {
        storage.removeItem(key);
      }
    }
  } catch {
    // Nothing kept, nothing to remove.
  }
}

/** Whether a restored value can stand where `initial` stands. */
export function sameShape(value: unknown, initial: unknown): boolean {
  return (
    value !== null &&
    value !== undefined &&
    typeof value === typeof initial &&
    Array.isArray(value) === Array.isArray(initial)
  );
}

/** Whether two draft values are the same, as they would be kept. */
export const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
