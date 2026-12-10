import {
  type OwnSignedInDevices,
  ownSignedInDevicesSchema,
  type SignedInDevice,
  signOutDeviceSchema,
} from "@lanbort/contracts";
import { type Kysely, sql } from "kysely";
import { z } from "zod";
import type { Database } from "@lanbort/database";
import { defineCommand } from "../commands/command";
import { defineQuery } from "../commands/query";
import { readOwnSignedInDevices, signOutOwnDevice } from "./policies";

/**
 * Mine enheter (ADR-0012 §9): the devices signed in to the account, each a
 * sign-in session at the auth provider. Only the account's own are ever
 * read, and only through the database's two functions for it.
 */

interface SessionRow {
  session_id: string;
  signed_in_at: Date | string;
  last_active_at: Date | string;
  user_agent: string | null;
}

const iso = (value: Date | string) => new Date(value).toISOString();

async function signedInSessions(db: Kysely<Database>, userId: string) {
  const { rows } = await sql<SessionRow>`
    select * from app.signed_in_sessions(${userId}::uuid)
  `.execute(db);

  return rows;
}

/** The account's signed-in devices, the one asking first, then the latest used. */
export const listSignedInDevices = defineQuery({
  name: "account.signed_in_devices",
  input: z.strictObject({}),
  policy: readOwnSignedInDevices,
  load: async ({ db, actor }) => {
    if (actor.kind !== "user") {
      return null;
    }

    return {
      resource: {
        userId: actor.userId,
        sessions: await signedInSessions(db, actor.userId),
        currentSessionId: actor.authentication.sessionId,
      },
      context: undefined,
    };
  },
  present: ({ resource }): OwnSignedInDevices => {
    const devices = resource.sessions.map((row): SignedInDevice => ({
      sessionId: row.session_id,
      current: row.session_id === resource.currentSessionId,
      signedInAt: iso(row.signed_in_at),
      lastActiveAt: iso(row.last_active_at),
      userAgent: row.user_agent,
    }));

    return ownSignedInDevicesSchema.parse({
      devices: devices.sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          b.lastActiveAt.localeCompare(a.lastActiveAt),
      ),
    });
  },
});

/**
 * Signs one of the account's devices out, such as a lost phone: the auth
 * provider refuses its session from its next request on. A device that is
 * not the account's own is not found, the same as one that does not exist.
 */
export const signOutDevice = defineCommand({
  name: "account.sign_out_device",
  input: signOutDeviceSchema,
  output: z.strictObject({}),
  policy: signOutOwnDevice,
  // Signing a device out twice changes nothing more.
  idempotency: "none",
  load: async ({ tx, actor, input }) => {
    if (actor.kind !== "user") {
      return null;
    }

    const own = await signedInSessions(tx, actor.userId);

    return own.some((row) => row.session_id === input.sessionId)
      ? { resource: { userId: actor.userId }, context: undefined }
      : null;
  },
  execute: async ({ tx, input, resource }) => {
    await sql`
      select app.end_signed_in_session(${resource.userId}::uuid, ${input.sessionId}::uuid)
    `.execute(tx);

    return {};
  },
});
