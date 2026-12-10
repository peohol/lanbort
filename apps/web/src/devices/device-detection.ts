import type {
  DeviceBrowser,
  DeviceDescription,
  DeviceKind,
  DeviceSystem,
} from "@lanbort/contracts";

/**
 * What the browser tells about the device it runs on: its user agent and,
 * in Chromium browsers, the client hints that need no permission (the
 * brands, the platform and whether it is a phone). No version, model or
 * other high-entropy hint is asked for.
 */
export interface Agent {
  readonly userAgent: string;
  /** Unknown where only the user agent is told, as to the server. */
  readonly maxTouchPoints?: number;
  readonly hints?: {
    readonly brands: readonly { readonly brand: string }[];
    readonly platform: string;
    readonly mobile: boolean;
  };
}

const hintedSystems: Record<string, DeviceSystem> = {
  Windows: "windows",
  macOS: "macos",
  Android: "android",
  "Chrome OS": "chromeos",
  ChromeOS: "chromeos",
  Linux: "linux",
};

/**
 * Brands a Chromium browser names itself by. One that only says
 * «Chromium» could be any of many, so it says nothing.
 */
const hintedBrowsers: Record<string, DeviceBrowser> = {
  "Microsoft Edge": "edge",
  "Google Chrome": "chrome",
  Opera: "opera",
  Brave: "brave",
  "Samsung Internet": "samsung",
};

/**
 * The browser by its user agent, first match wins. Chromium browsers that
 * read exactly like Chrome are told apart only by their hints, so a user
 * agent with another known browser's token is no browser we name, nor is an
 * app's built-in web view.
 */
const agentBrowsers: readonly [RegExp, DeviceBrowser | null][] = [
  [/; wv\)|FBAN|FBAV|Instagram|Line\/|YaBrowser|Vivaldi|UCBrowser/, null],
  [/Edg(?:e|A|iOS)?\//, "edge"],
  [/OPR\/|OPiOS\//, "opera"],
  [/SamsungBrowser\//, "samsung"],
  [/Firefox\/|FxiOS\//, "firefox"],
  [/CriOS\/|Chrome\//, "chrome"],
  [/Version\/[\d.]+.* Safari\//, "safari"],
];

function systemAndKind(agent: Agent): {
  system: DeviceSystem | null;
  kind: DeviceKind | null;
} {
  const ua = agent.userAgent;
  if (/iPhone|iPod/.test(ua)) return { system: "ios", kind: "mobile" };
  if (/iPad/.test(ua)) return { system: "ipados", kind: "tablet" };
  // An iPad asks for desktop pages as a Mac; no Mac has a touch screen.
  // Without the screen to ask, the two read alike: the system is what the
  // device says, its kind unknown.
  if (/Macintosh/.test(ua)) {
    if (agent.maxTouchPoints === undefined) {
      return { system: "macos", kind: null };
    }
    return agent.maxTouchPoints > 1
      ? { system: "ipados", kind: "tablet" }
      : { system: "macos", kind: "computer" };
  }

  const system =
    (agent.hints && hintedSystems[agent.hints.platform]) ??
    (/Android/.test(ua)
      ? "android"
      : /CrOS/.test(ua)
        ? "chromeos"
        : /Windows/.test(ua)
          ? "windows"
          : /Linux/.test(ua)
            ? "linux"
            : null);

  if (system === "android") {
    // Android's own rule: a phone's browser says «Mobile», a tablet's not.
    const mobile = agent.hints?.mobile ?? /Mobile/.test(ua);
    return { system, kind: mobile ? "mobile" : "tablet" };
  }
  return { system, kind: system ? "computer" : null };
}

function browser(agent: Agent): DeviceBrowser | null {
  if (agent.hints) {
    for (const { brand } of agent.hints.brands) {
      const named = hintedBrowsers[brand];
      if (named) return named;
    }
    return null;
  }
  return (
    agentBrowsers.find(([pattern]) => pattern.test(agent.userAgent))?.[1] ??
    null
  );
}

/**
 * What kind of device this is, its system and its browser, as far as the
 * browser tells. What it cannot tell for sure is null, never a guess: it is
 * only a suggestion the person can change.
 */
export function describeAgent(agent: Agent): DeviceDescription {
  return { ...systemAndKind(agent), browser: browser(agent) };
}

interface HintedNavigator {
  userAgentData?: Agent["hints"];
}

/**
 * A signed-in device, from the user agent its browser last gave the
 * server; null when it gave none.
 */
export const describeUserAgent = (userAgent: string | null) =>
  userAgent ? describeAgent({ userAgent }) : null;

/** This browser's device, described by itself. */
export function describeThisDevice(): DeviceDescription {
  const { userAgent, maxTouchPoints, userAgentData } = navigator as Navigator &
    HintedNavigator;
  return describeAgent({
    userAgent,
    maxTouchPoints,
    ...(userAgentData && { hints: userAgentData }),
  });
}
