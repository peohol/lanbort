import { describe, expect, it } from "vitest";
import { deviceName, distinctNames, readersText } from "./device-names";

describe("deviceName", () => {
  it("falls back on the start of the id when nothing is known", () => {
    expect(deviceName({ deviceId: "a1b2c3d4-0000", label: null })).toBe(
      "Enhet A1B2",
    );
  });
});

describe("distinctNames", () => {
  const pc = { kind: "computer", system: "windows", browser: "edge" } as const;

  it("tells two devices called alike apart by their ids, and no others", () => {
    const names = distinctNames([
      { deviceId: "aaaa1111", label: { name: null, ...pc } },
      { deviceId: "bbbb2222", label: { name: "windows-pc · edge", ...pc } },
      { deviceId: "cccc3333", label: { name: "Jobb-PC", ...pc } },
    ]);
    expect([...names.values()]).toEqual([
      "Windows-PC · Edge (AAAA)",
      "windows-pc · edge (BBBB)",
      "Jobb-PC",
    ]);
  });

  it("shows as much of the ids as tells them apart, when they start alike", () => {
    const names = distinctNames([
      { deviceId: "abcd1111", label: null },
      { deviceId: "abcd1222", label: null },
      { deviceId: "abcd2333", label: null },
    ]);
    expect([...names.values()]).toEqual([
      "Enhet ABCD (ABCD11)",
      "Enhet ABCD (ABCD12)",
      "Enhet ABCD (ABCD23)",
    ]);
  });
});

describe("readersText", () => {
  const device = (revokedAt: string | null) => ({ revokedAt });

  it("counts only the devices that can still read", () => {
    expect(readersText({ devices: [device(null)] })).toBe(
      "1 enhet kan lese samtalene dine",
    );
    expect(
      readersText({
        devices: [device(null), device("2026-10-15T10:00:00Z"), device(null)],
      }),
    ).toBe("2 enheter kan lese samtalene dine");
    expect(readersText({ devices: [] })).toBe("Privat chat er ikke slått på");
  });
});
