import type {
  DeviceBrowser,
  DeviceDescription,
  DeviceKind,
  DeviceSystem,
} from "@lanbort/contracts";
import { productTimeZone } from "@lanbort/contracts";
import type { DeviceIconName } from "@/components/icon";

/** What people call a device: names and icons from what can be told of it. */

const dateTimeFormat = new Intl.DateTimeFormat("nb-NO", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: productTimeZone,
});

export const deviceKindLabels: Record<DeviceKind, string> = {
  mobile: "Mobil",
  tablet: "Nettbrett",
  computer: "PC",
};

const systemLabels: Record<DeviceSystem, string> = {
  windows: "Windows",
  macos: "macOS",
  ios: "iOS",
  ipados: "iPadOS",
  android: "Android",
  chromeos: "ChromeOS",
  linux: "Linux",
};

const browserLabels: Record<DeviceBrowser, string> = {
  chrome: "Chrome",
  edge: "Edge",
  firefox: "Firefox",
  safari: "Safari",
  opera: "Opera",
  samsung: "Samsung Internet",
  brave: "Brave",
};

/** What a kind of device is called on its own system. */
const productNames: Partial<Record<string, string>> = {
  "ios mobile": "iPhone",
  "ipados tablet": "iPad",
  "macos computer": "Mac",
  "chromeos computer": "Chromebook",
};

const kindWord = (kind: DeviceKind) =>
  kind === "computer" ? "PC" : deviceKindLabels[kind].toLowerCase();

/** «iPhone», «Windows-PC», «Android-nettbrett», or just «Nettbrett». */
function deviceWord({ kind, system }: DeviceDescription) {
  if (kind && system) {
    return (
      productNames[`${system} ${kind}`] ??
      `${systemLabels[system]}-${kindWord(kind)}`
    );
  }
  return kind ? deviceKindLabels[kind] : system && systemLabels[system];
}

/**
 * The name suggested from what a device is: «Windows-PC · Edge», «iPhone ·
 * Safari». Null when nothing is known, so nothing is made up.
 */
export function suggestedName(description: DeviceDescription) {
  const word = deviceWord(description);
  if (!word) return null;
  return description.browser
    ? `${word} · ${browserLabels[description.browser]}`
    : word;
}

/** The system and browser, when known: «iOS · Safari». */
export const deviceDetails = (
  description: Partial<DeviceDescription> | null | undefined,
) =>
  [
    description?.system && systemLabels[description.system],
    description?.browser && browserLabels[description.browser],
  ]
    .filter(Boolean)
    .join(" · ");

/** The kind's own icon; a kind no one has said, a neutral one. */
export const deviceIcon = (
  description: Partial<DeviceDescription> | null | undefined,
): DeviceIconName => description?.kind ?? "anyDevice";

/** A moment in a device's life: «3. mars 2026 kl. 12:10». */
export const dateTime = (iso: string) => dateTimeFormat.format(new Date(iso));
