import type { Database } from "@lanbort/database";
import type { Kysely } from "kysely";
import { daysAfter } from "../environment/model";
import { typeChangeDays } from "../environment/privacy";
import { serializeTests } from "./serial";

/**
 * Starts a proposal directly, without a command. Tests in other areas use it
 * to adopt a weaker type within minutes: concluding is one job for every
 * environment, so moving the clock days ahead to conclude would also
 * conclude other tests' proposals early.
 */
export const testVoteDays = typeChangeDays.vote;

export async function startTestVote(
  db: Kysely<Database>,
  vote: {
    environmentId: string;
    proposedByUserId: string;
    at: Date;
    /** Hidden → closed unless given. */
    change?: { from: "closed"; to: "open" };
    /** The deadline; `testVoteDays` after `at` unless given. */
    deadline?: Date;
  },
): Promise<string> {
  const { id } = await db
    .insertInto("app.environment_type_proposals")
    .values({
      environment_id: vote.environmentId,
      from_type: vote.change?.from ?? "hidden",
      to_type: vote.change?.to ?? "closed",
      proposed_by_user_id: vote.proposedByUserId,
      proposed_at: vote.at,
      deadline: vote.deadline ?? daysAfter(vote.at, testVoteDays),
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  return id;
}

/**
 * Concluding is one job for every environment, so a test file that moves its
 * own clock days ahead and runs it decides other files' open proposals
 * mid-vote. Every test that leaves a proposal open or runs the job holds
 * this lock (`serializeTests`).
 */
export function serializeTypeChanges(db: Kysely<Database>) {
  serializeTests(db, "type_changes");
}
