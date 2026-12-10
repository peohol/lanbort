import type { AccountDeletionStep } from "../account/deletion";

/**
 * PS-ADM-006 (ADR-0012 §3): a deleted account leaves its conversations. The
 * others keep them, closed, without who the account was; a conversation
 * goes, with its messages, once none of its participants has an account.
 * The account is already marked deleted when this runs.
 */
export const chatAccountDeletionStep: AccountDeletionStep = {
  name: "chat",
  run: async (db, userId) => {
    await db
      .deleteFrom("app.chat_conversations")
      .where("id", "in", (eb) =>
        eb
          .selectFrom("app.chat_participants")
          .select("conversation_id")
          .where("user_id", "=", userId),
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
