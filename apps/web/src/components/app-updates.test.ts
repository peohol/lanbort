import { beforeEach, describe, expect, it, vi } from "vitest";
import { appVersion } from "@/app-version";

// The state lasts as long as the tab, so each test gets a fresh one.
let updates: typeof import("./app-updates");

beforeEach(async () => {
  vi.resetModules();
  updates = await import("./app-updates");
});

describe("app updates", () => {
  it("are not suspected from this tab's own version or a missing one", () => {
    expect(updates.noteServerVersion(appVersion)).toBe(false);
    expect(updates.noteServerVersion(null)).toBe(false);
    expect(updates.isOutdated()).toBe(false);
  });

  it("are told once, and the tab stays out of date until it is loaded again", () => {
    const listener = vi.fn();
    updates.subscribeToUpdates(listener);

    expect(updates.noteServerVersion("ny1234")).toBe(true);
    expect(updates.noteServerVersion("ny5678")).toBe(true);
    expect(updates.noteServerVersion(appVersion)).toBe(false);

    expect(updates.isOutdated()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("take an answer without a version as from another once the tab is out of date", () => {
    expect(updates.noteServerVersion(null)).toBe(false);
    updates.noteServerVersion("ny1234");

    expect(updates.noteServerVersion(null)).toBe(true);
  });

  it("are no longer told to a page that is gone", () => {
    const listener = vi.fn();
    updates.subscribeToUpdates(listener)();

    updates.noteServerVersion("ny1234");

    expect(listener).not.toHaveBeenCalled();
  });
});
