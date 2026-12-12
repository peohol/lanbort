import type { Database } from "@lanbort/database";
import type { Kysely } from "kysely";
import { serializeTests } from "./serial";

/**
 * Publishing is one job for every loan's review window (PS-TRUST-003): a
 * file that moves its clock past the 14 days and runs it closes other files'
 * open windows mid-test. Every test that runs the job, or that opens a
 * window and reviews, responds or reads it afterwards, holds this lock
 * (`serializeTests`).
 */
export function serializeReviewWindows(db: Kysely<Database>) {
  serializeTests(db, "review_windows");
}
