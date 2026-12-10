import { describe, expect, it } from "vitest";
import { suggestedName } from "./device-names";

describe("suggestedName", () => {
  it.each([
    [{ kind: "mobile", system: "ios", browser: "safari" }, "iPhone · Safari"],
    [
      { kind: "computer", system: "windows", browser: "edge" },
      "Windows-PC · Edge",
    ],
    [{ kind: "tablet", system: "android", browser: null }, "Android-nettbrett"],
    [{ kind: "tablet", system: null, browser: "chrome" }, "Nettbrett · Chrome"],
    [{ kind: null, system: "linux", browser: null }, "Linux"],
  ] as const)("names %o «%s»", (description, name) => {
    expect(suggestedName(description)).toBe(name);
  });

  it("makes up nothing when nothing is known, not even from the browser", () => {
    expect(
      suggestedName({ kind: null, system: null, browser: "firefox" }),
    ).toBeNull();
  });
});
