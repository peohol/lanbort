import { z } from "zod";
import { caseEntryBodySchema } from "./cases";
import { personLinkShape } from "./social";

/**
 * Private chat (PS-COM-004–007, PS-COM-009, PS-COM-017, PS-COM-018,
 * ADR-0012): an ordinary, server-based messaging service. Only a
 * conversation's participants read and write in it, through the server.
 */

const lowerUuid = z.uuid().transform((id) => id.toLowerCase());

export const chatConversationIdSchema = z.uuid();

/**
 * The kinds of conversation. Each has its own rules for who may start it and
 * when it is open:
 * - `private`: ordinary private chat (PS-COM-004–006);
 * - `loan_logistics`: the narrow channel between a loan's parties while they
 *   are blocked (WP-44, PS-COM-007), only for short practical messages about
 *   that loan, open only while the server keeps its channel open.
 */
export const chatConversationKinds = ["private", "loan_logistics"] as const;
export const chatConversationKindSchema = z.enum(chatConversationKinds);

export const chatLimits = {
  /**
   * The longest message, as long as a case entry, so any message can be put
   * before a case (PS-COM-013).
   */
  messageCharacters: 4000,
  /** «Korte meldinger» in a loan logistics conversation (PS-COM-007). */
  logisticsMessageCharacters: 500,
  /** How many messages one page of a conversation's history holds. */
  historyPageSize: 100,
  /** How much of the newest message the list of conversations shows. */
  previewCharacters: 200,
} as const;

/** How long a message in a conversation of this kind may be. */
export const chatMessageCharacters = (kind: ChatConversationKind) =>
  kind === "loan_logistics"
    ? chatLimits.logisticsMessageCharacters
    : chatLimits.messageCharacters;

/** A message's place in the order of all messages: a bigint, as digits. */
export const chatPositionSchema = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  // Within a bigint: digit strings of one length compare like numbers.
  .refine(
    (position) =>
      position.length < 19 ||
      (position.length === 19 && position <= "9223372036854775807"),
  );

/** A message's text: what a case entry takes, so it can be submitted. */
export const chatMessageTextSchema = caseEntryBodySchema;

/**
 * The structured contact a non-friend's conversation is opened from
 * (PS-COM-006): the caller received it from the other person, and opening
 * the conversation is the caller's own choice.
 */
export const chatContextSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("loan_request"), requestId: z.uuid() }),
  z.strictObject({ kind: z.literal("object_question"), questionId: z.uuid() }),
]);

export const startChatConversationSchema = z.strictObject({
  userId: lowerUuid,
  context: chatContextSchema.optional(),
});

/**
 * Whether the caller can write to someone, asked with the context a page
 * shows them in (PS-COM-006, PS-COM-017): the conversation they have, or
 * whether they may start one. Someone blocked either way, gone or missing
 * has neither.
 */
export const chatContactSchema = z.strictObject({
  conversationId: chatConversationIdSchema.nullable(),
  canStart: z.boolean(),
});

export const chatConversationTargetSchema = z.strictObject({
  conversationId: chatConversationIdSchema,
});

/**
 * Mutes or unmutes notifications of new messages in one conversation, for
 * the caller only (PS-COM-018). Required notifications are never muted.
 */
export const muteChatConversationSchema = z.strictObject({
  conversationId: chatConversationIdSchema,
  muted: z.boolean(),
});

export const chatConversationStartedSchema = z.strictObject({
  conversationId: chatConversationIdSchema,
});

export const chatParticipantSchema = z.strictObject({
  userId: z.uuid(),
  /** Null once the account is deleted (PS-ADM-006). */
  realName: z.string().nullable(),
  ...personLinkShape,
});

/** One message, as a participant sees it. */
export const chatMessageSchema = z.strictObject({
  messageId: z.uuid(),
  position: chatPositionSchema,
  senderUserId: z.uuid(),
  /** Written by the caller. */
  own: z.boolean(),
  text: z.string(),
  sentAt: z.iso.datetime(),
});

export const chatConversationSchema = z.strictObject({
  conversationId: chatConversationIdSchema,
  kind: chatConversationKindSchema,
  /** Everyone in it but the caller. */
  others: z.array(chatParticipantSchema),
  /**
   * The loan a `loan_logistics` conversation is about, so it can be shown
   * as only for wrapping up that loan; null for private chat.
   */
  loanId: z.uuid().nullable(),
  /**
   * Messages are accepted. Private chat closes on a block or an inactive
   * account; loan logistics when its channel closes or an account is
   * inactive.
   */
  open: z.boolean(),
  /** The caller gets no notifications of its messages (PS-COM-018). */
  muted: z.boolean(),
  /**
   * The newest message, its text cut to `chatLimits.previewCharacters`, or
   * null before the first.
   */
  last: chatMessageSchema.nullable(),
  /**
   * Messages from the others the caller has not read yet, on any of their
   * devices. Never told to anyone else (PS-COM-004).
   */
  unread: z.number().int().nonnegative(),
  /** The newest message the caller has read, or null for none. */
  readPosition: chatPositionSchema.nullable(),
  startedAt: z.iso.datetime(),
  lastActivityAt: z.iso.datetime(),
});

export const chatConversationListSchema = z.strictObject({
  conversations: z.array(chatConversationSchema),
});

/**
 * A page of a conversation's messages, oldest first: the newest page, the
 * one `before` a position (to read further back), or everything `after` one
 * (what came since).
 */
export const chatHistoryQuerySchema = z
  .strictObject({
    conversationId: chatConversationIdSchema,
    before: chatPositionSchema.optional(),
    after: chatPositionSchema.optional(),
  })
  .refine((query) => !(query.before && query.after), {
    message: "Either before or after",
  });

export const chatHistorySchema = z.strictObject({
  messages: z.array(chatMessageSchema),
  /**
   * There is more beyond this page: older messages for the newest page or
   * one `before`, newer ones for one `after`.
   */
  more: z.boolean(),
});

export const sendChatMessageSchema = z.strictObject({
  conversationId: chatConversationIdSchema,
  text: chatMessageTextSchema,
});

/**
 * Where the sent message landed. It carries no text: a command's answer is
 * kept for retries, and what is said is kept only in the conversation
 * (ADR-0012 §6). The sender has the text already.
 */
export const chatMessageSentSchema = chatMessageSchema.pick({
  messageId: true,
  position: true,
  sentAt: true,
});

/**
 * The caller has read the conversation up to a message they were shown: its
 * notification of new messages is read too (PS-COM-018). The other
 * participants are never told (PS-COM-004).
 */
export const readChatConversationSchema = z.strictObject({
  conversationId: chatConversationIdSchema,
  upTo: chatPositionSchema.nullable(),
});

export const chatDoneSchema = z.strictObject({});

export type ChatConversationKind = z.infer<typeof chatConversationKindSchema>;
export type ChatContext = z.infer<typeof chatContextSchema>;
export type ChatContact = z.infer<typeof chatContactSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type ChatMessageSent = z.infer<typeof chatMessageSentSchema>;
export type ChatConversation = z.infer<typeof chatConversationSchema>;
export type ChatConversationList = z.infer<typeof chatConversationListSchema>;
export type ChatHistory = z.infer<typeof chatHistorySchema>;
export type ChatHistoryQuery = z.infer<typeof chatHistoryQuerySchema>;
