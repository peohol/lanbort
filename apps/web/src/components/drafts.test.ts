import { describe, expect, it } from "vitest";
import {
  clearDraft,
  forgetDrafts,
  readDraft,
  sameShape,
  updateDraft,
} from "./drafts";

/** The tab's storage, as the browser keeps it. */
function memoryStorage(limit = Infinity): Storage {
  const items = new Map<string, string>();

  return {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > limit)
        throw new DOMException("full", "QuotaExceededError");
      items.set(key, value);
    },
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
  };
}

describe("drafts", () => {
  it("keeps a form's fields for its account and gives them back", () => {
    const storage = memoryStorage();
    updateDraft(storage, "kari", "foresporsel:1", { message: "Hei" });
    updateDraft(storage, "kari", "foresporsel:1", { days: "3" });

    expect(readDraft(storage, "kari", "foresporsel:1")).toEqual({
      message: "Hei",
      days: "3",
    });
    expect(readDraft(storage, "kari", "foresporsel:2")).toEqual({});
    expect(readDraft(storage, "ola", "foresporsel:1")).toEqual({});
  });

  it("removes a field set to nothing, and the draft once it is empty", () => {
    const storage = memoryStorage();
    updateDraft(storage, "kari", "a", { message: "Hei", days: "3" });
    updateDraft(storage, "kari", "a", { message: undefined });
    expect(readDraft(storage, "kari", "a")).toEqual({ days: "3" });

    updateDraft(storage, "kari", "a", { days: undefined });
    expect(storage.length).toBe(0);
  });

  it("is gone once cleared", () => {
    const storage = memoryStorage();
    updateDraft(storage, "kari", "a", { message: "Hei" });
    updateDraft(storage, "kari", "b", { message: "Hallo" });
    clearDraft(storage, "kari", "a");

    expect(readDraft(storage, "kari", "a")).toEqual({});
    expect(readDraft(storage, "kari", "b")).toEqual({ message: "Hallo" });
  });

  it("forgets every draft on sign-out, and other accounts' on sign-in", () => {
    const storage = memoryStorage();
    storage.setItem("lanbort-tema", "mørkt");
    updateDraft(storage, "kari", "a", { message: "Hei" });
    updateDraft(storage, "ola", "a", { message: "Hallo" });
    // An account whose id begins with another's is still another.
    updateDraft(storage, "kari2", "a", { message: "Hade" });

    forgetDrafts(storage, "kari");
    expect(readDraft(storage, "kari", "a")).toEqual({ message: "Hei" });
    expect(readDraft(storage, "ola", "a")).toEqual({});
    expect(readDraft(storage, "kari2", "a")).toEqual({});

    forgetDrafts(storage);
    expect(readDraft(storage, "kari", "a")).toEqual({});
    // Nothing but drafts is touched.
    expect(storage.getItem("lanbort-tema")).toBe("mørkt");
  });

  it("says so when the draft cannot be kept, and reads nothing broken", () => {
    const storage = memoryStorage(20);
    expect(updateDraft(storage, "kari", "a", { message: "Hei" })).toBe(true);
    expect(
      updateDraft(storage, "kari", "a", { message: "Et langt utkast" }),
    ).toBe(false);
    expect(readDraft(storage, "kari", "a")).toEqual({ message: "Hei" });

    storage.setItem("lanbort-utkast:kari:b", "{ikke json");
    expect(readDraft(storage, "kari", "b")).toEqual({});
    storage.setItem("lanbort-utkast:kari:c", "[1]");
    expect(readDraft(storage, "kari", "c")).toEqual({});
  });

  it("puts back only a value of the same kind", () => {
    expect(sameShape("tekst", "")).toBe(true);
    expect(sameShape(3, "")).toBe(false);
    expect(sameShape(null, "")).toBe(false);
    expect(sameShape([1], [])).toBe(true);
    expect(sameShape({}, [])).toBe(false);
    expect(sameShape([], {})).toBe(false);
    expect(sameShape(true, false)).toBe(true);
  });
});
