import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, describe, expect, it } from "vitest";
import type { UserActor } from "../actor";
import { type DomainContext, executeCommand } from "../commands/command";
import { executeQuery } from "../commands/query";
import { ConsumerRegistry } from "../outbox/consumer";
import { anonymousActor } from "../actor";
import {
  connectAdminTestDatabase,
  connectTestDatabase,
} from "../testing/database";
import { registerTestUser } from "../testing/identities";
import { listSignedInDevices, signOutDevice } from "./devices";

/**
 * Mine enheter (ADR-0012 §9): the devices signed in to an account are its
 * own sign-in sessions at the provider; each account sees and signs out
 * only its own.
 */
const db = connectTestDatabase();
// Auth's sessions are out of the server role's reach.
const admin = connectAdminTestDatabase();
afterAll(() => Promise.all([db.destroy(), admin.destroy()]));
const domain: DomainContext = { db, consumers: new ConsumerRegistry() };

const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

/**
 * A registered account signed in on this device (its actor's session) and
 * on `others` more, as the provider holds them.
 */
async function signedIn(others = 1) {
  const { actor, identity } = await registerTestUser(domain);
  await sql`insert into auth.users (id) values (${identity.subject}::uuid)`.execute(
    admin,
  );
  const sessions = [
    actor.authentication.sessionId,
    ...Array.from({ length: others }, () => randomUUID()),
  ];

  for (const [index, id] of sessions.entries()) {
    await sql`
      insert into auth.sessions (id, user_id, created_at, updated_at, user_agent)
      values (${id}::uuid, ${identity.subject}::uuid,
        now() - make_interval(days => ${index}), now() - make_interval(days => ${index}),
        ${index === 1 ? iphone : null})
    `.execute(admin);
  }

  return { actor, sessions };
}

const list = (actor: UserActor) =>
  executeQuery(domain, listSignedInDevices, { actor, input: {} });

const signOut = (actor: UserActor, sessionId: string) =>
  executeCommand(domain, signOutDevice, { actor, input: { sessionId } });

const sessionLives = async (id: string) =>
  (await sql`select 1 from auth.sessions where id = ${id}::uuid`.execute(admin))
    .rows.length === 1;

describe("signed-in devices", () => {
  it("lists the account's own sign-ins, this one first, with what each browser said", async () => {
    const { actor, sessions } = await signedIn(2);
    await signedIn();

    const { devices } = await list(actor);

    expect(devices.map((device) => device.sessionId)).toEqual(sessions);
    expect(devices.map((device) => device.current)).toEqual([
      true,
      false,
      false,
    ]);
    expect(devices[1]).toMatchObject({ userAgent: iphone });
    expect(devices[0]).toMatchObject({ userAgent: null });
  });

  it("signs one of the account's devices out, and only that one", async () => {
    const { actor, sessions } = await signedIn(2);

    await expect(signOut(actor, sessions[1]!)).resolves.toMatchObject({
      output: {},
    });

    expect(await sessionLives(sessions[1]!)).toBe(false);
    expect(await sessionLives(sessions[2]!)).toBe(true);
    expect((await list(actor)).devices).toHaveLength(2);
  });

  it("cannot reach another account's device, which looks like none at all", async () => {
    const { actor } = await signedIn();
    const other = await signedIn();
    const theirs = other.sessions[1]!;

    const refused = await signOut(actor, theirs).catch((error) => error);
    const nothing = await signOut(actor, randomUUID()).catch((error) => error);

    expect(refused).toMatchObject({ code: "not_found" });
    expect(nothing).toMatchObject({ code: "not_found" });
    expect(refused.message).toBe(nothing.message);
    expect(await sessionLives(theirs)).toBe(true);
  });

  it("is open to an account that is not active, but not to anyone signed out", async () => {
    const { actor, sessions } = await signedIn();
    const resting: UserActor = { ...actor, accountStatus: "deactivated" };

    await expect(list(resting)).resolves.toMatchObject({
      devices: [{ current: true }, { current: false }],
    });
    await expect(signOut(resting, sessions[1]!)).resolves.toBeDefined();

    await expect(
      executeQuery(domain, listSignedInDevices, {
        actor: anonymousActor,
        input: {},
      }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });
});
