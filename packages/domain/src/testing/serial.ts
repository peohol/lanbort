import type { Database } from "@lanbort/database";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach } from "vitest";

/** Generous: a waiting test sits behind at most a few other files' tests. */
const lockTimeout = 120_000;

/**
 * Runs each test in the current scope alone among the tests, in any file,
 * that take the same named lock. The integration test files run at once
 * against one database, each with its own clock, and a scheduled job acts on
 * everything that is due by its caller's clock: a file that moves its clock
 * days ahead and runs the job settles what another file's test is still in
 * the middle of. Every test that runs such a job, or that leaves something
 * open the job would settle and uses it afterwards, takes the job's lock: a
 * session lock on a connection of its own, from the test's start to its end.
 *
 * A test holds at most one of these locks; two would let two tests wait on
 * each other.
 */
export function serializeTests(db: Kysely<Database>, name: string) {
  const lock = sql`hashtextextended(${`test:${name}`}, 0)`;
  let release: (() => void) | undefined;
  let held: Promise<void> | undefined;

  beforeEach(async () => {
    let acquired!: () => void;
    const locked = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    held = db.connection().execute(async (connection) => {
      await sql`select pg_advisory_lock(${lock})`.execute(connection);
      acquired();
      try {
        await released;
      } finally {
        await sql`select pg_advisory_unlock(${lock})`.execute(connection);
      }
    });
    await Promise.race([locked, held]);
  }, lockTimeout);

  afterEach(async () => {
    release?.();
    await held;
    release = undefined;
    held = undefined;
  });
}
