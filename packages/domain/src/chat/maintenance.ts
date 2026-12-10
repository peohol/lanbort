import type { AccountDeletionStep } from "../account/deletion";

/**
 * PS-ADM-006 (ADR-0012 §3): a deleted account leaves its conversations. The
 * others keep them, closed, without who the account was; a conversation
 * goes, with its messages, once none of its participants has an account.
 * The account is already marked deleted when this runs.
 *
 * The conversations are locked before anyone's account is looked at: when
 * the two participants are deleted at the same time, the second to get the
 * lock sees the first one's deletion, and the conversation goes. Nothing
 * else would delete it later.
 */
export const chatAccountDeletionStep: AccountDeletionStep = {
  name: "chat",
  run: async (db, userId) => {
    const own = await db
      .selectFrom("app.chat_conversations")
      .select("id")
      .where("id", "in", (eb) =>
        eb
          .selectFrom("app.chat_participants")
          .select("conversation_id")
          .where("user_id", "=", userId),
      )
      .orderBy("id")
      .forUpdate()
      .execute();
    if (own.length === 0) return;

    // A new statement, so it sees what was committed while it waited.
    await db
      .deleteFrom("app.chat_conversations")
      .where(
        "id",
        "in",
        own.map(({ id }) => id),
      )
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom("app.chat_participants as participant")
              .innerJoin("app.users as user", "user.id", "participant.user_id")
              .select("participant.user_id")
              .whereRef(
                "participant.conversation_id",
                "=",
                "app.chat_conversations.id",
              )
              .where("user.status", "<>", "deleted"),
          ),
        ),
      )
      .execute();
  },
};
