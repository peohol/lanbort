import { z } from "zod";

// What a device is, for people to recognise it

/**
 * What can be told about a device: what kind of device, which system and
 * which browser, each null when it cannot be told. Only for people to know
 * their devices apart; nothing ever trusts it. A fixed set of values, so
 * nobody can put their own words in front of the person who reads it.
 */
export const deviceKinds = ["mobile", "tablet", "computer"] as const;
export const deviceSystems = [
  "windows",
  "macos",
  "ios",
  "ipados",
  "android",
  "chromeos",
  "linux",
] as const;
export const deviceBrowsers = [
  "chrome",
  "edge",
  "firefox",
  "safari",
  "opera",
  "samsung",
  "brave",
] as const;

export const deviceKindSchema = z.enum(deviceKinds);

export const deviceDescriptionSchema = z.strictObject({
  kind: deviceKindSchema.nullable(),
  system: z.enum(deviceSystems).nullable(),
  browser: z.enum(deviceBrowsers).nullable(),
});

export type DeviceKind = z.infer<typeof deviceKindSchema>;
export type DeviceSystem = (typeof deviceSystems)[number];
export type DeviceBrowser = (typeof deviceBrowsers)[number];
export type DeviceDescription = z.infer<typeof deviceDescriptionSchema>;

// The devices signed in to the account (ADR-0012 §9)

export const signInSessionIdSchema = z.uuid();

/**
 * One sign-in to the account, on some device: when it began, when it was
 * last in use, and what the browser said it is when it was (its user
 * agent, null when it said nothing). `current` is the one asking.
 */
export const signedInDeviceSchema = z.strictObject({
  sessionId: signInSessionIdSchema,
  current: z.boolean(),
  signedInAt: z.iso.datetime(),
  lastActiveAt: z.iso.datetime(),
  userAgent: z.string().nullable(),
});

/** The account's own sign-ins, the one asking first, then the latest used. */
export const ownSignedInDevicesSchema = z.strictObject({
  devices: z.array(signedInDeviceSchema),
});

/** The person signs one of their devices out. */
export const signOutDeviceSchema = z.strictObject({
  sessionId: signInSessionIdSchema,
});

export type SignedInDevice = z.infer<typeof signedInDeviceSchema>;
export type OwnSignedInDevices = z.infer<typeof ownSignedInDevicesSchema>;
