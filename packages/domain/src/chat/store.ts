import {
  type ChatConversationKind,
  type ChatMessage,
  chatLimits,
} from "@lanbort/contracts";
import type { Database } from "@lanbort/database";
import type { Kysely } from "kysely";
import { takesNewActivity } from "../account/model";
import { accountStatuses } from "../account/store";
import { findChannel } from "../loans/logistics-store";
import { blockedWithAny } from "../social/pair";

type Db = Kysely<Database>;

export interface ConversationRecord {
  readonly id: string;
  readonly kind: ChatConversationKind;
  readonly participantIds: readonly string[];
  readonly createdAt: Date;
  readonly lastActivityAt: Date;
  /** A `loan_logistics` conversation's channel and loan (WP-44). */
  readonly loanLogistics: {
    readonly channelId: string;
    readonly loanId: string;
  } | null;
}

/**
 * The conversation and its participants. `lock` holds the conversation row
 * for update, so the messages sent in it are decided one at a time.
 */
export async function loadConversation(
  db: Db,
  conversationId: string,
  options: { lock?: boolean } = {},
): Promise<ConversationRecord | null> {
  let query = db
    .selectFrom("app.chat_conversations as conversation")
    .select((eb) => [
      "conversation.id",
      "conversation.kind",
      "conversation.created_at",
      "conversation.last_activity_at",
      "conversation.loan_logistics_channel_id",
      eb
        .selectFrom("app.loan_logistics_channels as channel")
        .select("channel.loan_id")
        .whereRef("channel.id", "=", "conversation.loan_logistics_channel_id")
        .as("loan_id"),
    ])
    .where("conversation.id", "=", conversationId);

  if (options.lock) {
    query = query.forUpdate();
  }

  const row = await query.executeTakeFirst();

  if (!row) {
    return null;
  }

  const participants = await db
    .selectFrom("app.chat_participants")
    .select("user_id")
    .where("conversation_id", "=", conversationId)
    .orderBy("user_id")
    .execute();

  return {
    id: row.id,
    kind: row.kind as ChatConversationKind,
    participantIds: participants.map((p) => p.user_id),
    createdAt: row.created_at,
    lastActivityAt: row.last_activity_at,
    loanLogistics:
      row.loan_logistics_channel_id && row.loan_id
        ? { channelId: row.loan_logistics_channel_id, loanId: row.loan_id }
        : null,
  };
}

/**
 * Whether the conversation takes messages now. Every participant's account
 * must take new activity (PS-ADM-001), and then:
 * - private chat: no two of them have blocked each other (PS-USR-006,
 *   PS-COM-007); a lifted block opens it again;
 * - loan logistics: its channel is open (WP-44). A block is what the channel
 *   is for, so it does not close it. With `lock` the channel is held for
 *   share, so a closing waits until what this accepts is in.
 */
export async function conversationOpen(
  db: Db,
  conversation: ConversationRecord,
  options: { lock?: boolean } = {},
): Promise<boolean> {
  const statuses = await accountStatuses(db, conversation.participantIds);

  if (
    conversation.participantIds.some(
      (id) => !takesNewActivity(statuses.get(id) ?? "deleted"),
    )
  ) {
    return false;
  }

  if (conversation.loanLogistics) {
    const channel = await findChannel(
      db,
      conversation.loanLogistics.channelId,
      options.lock ? { lock: "share" } : {},
    );

    return channel?.closedAt === null;
  }

  const [first, ...rest] = conversation.participantIds;

  return first === undefined || !(await blockedWithAny(db, first, rest));
}

/** The columns a message is shown from. */
export const messageColumns = [
  "message.id",
  "message.position",
  "message.conversation_id",
  "message.sender_user_id",
  "message.body",
  "message.created_at",
] as const;

export interface MessageRow {
  readonly id: string;
  readonly position: string;
  readonly sender_user_id: string;
  readonly body: string;
  readonly created_at: Date;
}

/** A message as `viewerId` sees it; `cut` shortens the text to a preview. */
export const presentMessage = (
  row: MessageRow,
  viewerId: string,
  options: { cut?: boolean } = {},
): ChatMessage => ({
  messageId: row.id,
  position: row.position,
  senderUserId: row.sender_user_id,
  own: row.sender_user_id === viewerId,
  text: options.cut
    ? row.body.slice(0, chatLimits.previewCharacters)
    : row.body,
  sentAt: row.created_at.toISOString(),
});
