import {
  type ChatContext,
  type ChatConversation,
  chatContactSchema,
  chatConversationListSchema,
  chatConversationStartedSchema,
  chatConversationTargetSchema,
  chatDoneSchema,
  chatHistoryQuerySchema,
  chatHistorySchema,
  chatLimits,
  chatMessageCharacters,
  chatMessageSentSchema,
  muteChatConversationSchema,
  readChatConversationSchema,
  sendChatMessageSchema,
  startChatConversationSchema,
} from "@lanbort/contracts";
import type { Database } from "@lanbort/database";
import { type Kysely, sql } from "kysely";
import { z } from "zod";
import { rateLimits } from "../abuse/rate-limits";
import { takesNewActivity } from "../account/model";
import { accountStatuses, realNames } from "../account/store";
import type { Actor } from "../actor";
import { defineCommand } from "../commands/command";
import { defineQuery } from "../commands/query";
import { DomainError } from "../errors";
import { loadLenderScope, visibleToLender } from "../loans/store";
import {
  markChatMessagesRead,
  recordChatMessage,
} from "../notifications/store";
import { actingUserId } from "../objects/state";
import { linkIn, type PersonLinks, personLinks } from "../people/queries";
import { loadQuestion, seesQuestion } from "../questions/store";
import { loadPair, lockPair } from "../social/pair";
import { chatConversationStarted } from "./events";
import {
  hideChatConversationPolicy,
  listChatConversationsPolicy,
  markChatConversationReadPolicy,
  muteChatConversationPolicy,
  readChatContactPolicy,
  readChatConversationPolicy,
  readChatHistoryPolicy,
  sendChatMessagePolicy,
  startChatConversationPolicy,
} from "./policies";
import {
  type ConversationRecord,
  conversationOpen,
  loadConversation,
  type MessageRow,
  messageColumns,
  presentMessage,
} from "./store";

type Db = Kysely<Database>;

const orderedPair = (a: string, b: string): [string, string] =>
  a < b ? [a, b] : [b, a];

/**
 * PS-COM-006, PS-USR-005: a non-friend's first contact is the structured
 * one the product already has. Only the person who received it may open a
 * free conversation from it, so the sender cannot turn it into a stream of
 * messages:
 * - a loan request: the caller sees it as a lender, and the other is its
 *   borrower;
 * - an object question: the caller owns the object and sees the question
 *   there, and the other asked it.
 */
async function invitedByContext(
  tx: Db,
  callerId: string,
  otherId: string,
  context: ChatContext | undefined,
  now: Date,
): Promise<boolean> {
  switch (context?.kind) {
    case undefined:
      return false;
    case "loan_request": {
      const scope = await loadLenderScope(tx, callerId, now);
      const row = await tx
        .selectFrom("app.loan_requests as request")
        .select("request.id")
        .where("request.id", "=", context.requestId)
        .where("request.borrower_user_id", "=", otherId)
        .where(visibleToLender(scope))
        .executeTakeFirst();

      return row !== undefined;
    }
    case "object_question": {
      const question = await loadQuestion(tx, context.questionId);

      if (question?.askedByUserId !== otherId) {
        return false;
      }

      const owner = await tx
        .selectFrom("app.object_owners")
        .select("user_id")
        .where("object_id", "=", question.objectId)
        .where("user_id", "=", callerId)
        .executeTakeFirst();

      return (
        owner !== undefined && (await seesQuestion(tx, question, callerId, now))
      );
    }
  }
}

async function existingConversation(
  db: Db,
  a: string,
  b: string,
): Promise<string | null> {
  const [low, high] = orderedPair(a, b);
  const row = await db
    .selectFrom("app.chat_conversations")
    .select("id")
    .where("kind", "=", "private")
    .where("user_low_id", "=", low)
    .where("user_high_id", "=", high)
    .executeTakeFirst();

  return row?.id ?? null;
}

/**
 * How the caller relates to someone they want to write to: whether they
 * are reachable, may write by friendship or an existing conversation, or
 * received the structured contact `context` names; and the conversation
 * they already have. Null for the caller themselves or no one.
 */
async function contactWith(
  db: Db,
  callerId: string,
  input: z.infer<typeof startChatConversationSchema>,
  now: Date,
) {
  if (input.userId === callerId) {
    return null;
  }

  const pair = await loadPair(db, callerId, input.userId);

  if (!pair) {
    return null;
  }

  const status = (await accountStatuses(db, [input.userId])).get(input.userId);
  const reachable =
    pair.otherActive &&
    status !== undefined &&
    takesNewActivity(status) &&
    !pair.blockedByActor &&
    !pair.blockedByOther;
  const existing = await existingConversation(db, callerId, input.userId);
  const friends = pair.openFriendship?.status === "active";

  return {
    reachable,
    friends: friends || existing !== null,
    invitedByContext:
      reachable &&
      !friends &&
      (await invitedByContext(db, callerId, input.userId, input.context, now)),
    existing,
    openedVia: friends ? ("friendship" as const) : input.context?.kind,
  };
}

/** Shows the conversation again in the participant's own list (PS-COM-009). */
async function showAgain(
  db: Db,
  conversationId: string,
  userId?: string,
): Promise<void> {
  let query = db
    .updateTable("app.chat_participants")
    .set({ hidden_at: null })
    .where("conversation_id", "=", conversationId);

  if (userId !== undefined) {
    query = query.where("user_id", "=", userId);
  }

  await query.execute();
}

/**
 * Starts a private conversation with a friend, or with someone whose
 * structured contact the caller received (PS-COM-006). There is one per
 * pair: asking again returns it, and shows it again in the caller's list.
 * A block in either direction, or a person who is not there, looks like no
 * one (PS-USR-006).
 */
export const startChatConversation = defineCommand({
  name: "chat.start_conversation",
  input: startChatConversationSchema,
  output: chatConversationStartedSchema,
  policy: startChatConversationPolicy,
  rateLimit: rateLimits.contact,
  idempotency: "required",
  load: async ({ tx, actor, input, now }) => {
    const callerId = actingUserId(actor);

    if (input.userId !== callerId) {
      await lockPair(tx, callerId, input.userId);
    }

    const resource = await contactWith(tx, callerId, input, now);
    return resource && { resource, context: undefined };
  },
  execute: async ({ tx, actor, input, resource, events, now }) => {
    const callerId = actingUserId(actor);

    if (resource.existing) {
      await showAgain(tx, resource.existing, callerId);
      return { conversationId: resource.existing };
    }

    const openedVia = resource.openedVia!;
    const [low, high] = orderedPair(callerId, input.userId);
    const { id } = await tx
      .insertInto("app.chat_conversations")
      .values({
        kind: "private",
        user_low_id: low,
        user_high_id: high,
        opened_via: openedVia,
        created_by_user_id: callerId,
        created_at: now,
        last_activity_at: now,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await tx
      .insertInto("app.chat_participants")
      .values([low, high].map((user_id) => ({ conversation_id: id, user_id })))
      .execute();

    events.record(chatConversationStarted, {
      resourceId: id,
      payload: { openedVia },
    });

    return { conversationId: id };
  },
});

/**
 * Where a page about someone lets the caller write to them (PS-COM-017):
 * the conversation they have, or the offer to start one by the same rules
 * as starting it (PS-COM-006). It tells nothing about anyone the caller
 * could not start a conversation with.
 */
export const readChatContact = defineQuery({
  name: "chat.read_contact",
  input: startChatConversationSchema,
  policy: readChatContactPolicy,
  load: async ({ db, actor, input, now }) => ({
    resource: await contactWith(db, actingUserId(actor), input, now),
    context: undefined,
  }),
  present: ({ resource }) =>
    chatContactSchema.parse(
      resource?.reachable
        ? {
            conversationId: resource.existing,
            canStart:
              resource.existing === null &&
              (resource.friends || resource.invitedByContext),
          }
        : { conversationId: null, canStart: false },
    ),
});

/**
 * A conversation as the caller relates to it. `lock` holds it for update,
 * so the messages sent in it are decided one at a time. A caller who is not
 * a participant learns nothing more about it.
 */
async function loadAccess(
  db: Db,
  actor: Actor,
  conversationId: string,
  options: { lock?: boolean } = {},
) {
  const conversation = await loadConversation(db, conversationId, options);
  const participant =
    conversation !== null &&
    actor.kind === "user" &&
    conversation.participantIds.includes(actor.userId);

  return {
    participant,
    open: participant && (await conversationOpen(db, conversation!, options)),
    conversation: conversation!,
  };
}

const conversationLoad =
  (options: { lock?: boolean } = {}) =>
  async <I extends { conversationId: string }>({
    tx,
    db,
    actor,
    input,
  }: {
    tx?: Db;
    db?: Db;
    actor: Actor;
    input: I;
  }) => ({
    resource: await loadAccess(tx ?? db!, actor, input.conversationId, options),
    context: undefined,
  });

/** The participants of `conversation` other than `viewerId`. */
const othersIn = (conversation: ConversationRecord, viewerId: string) =>
  conversation.participantIds.filter((id) => id !== viewerId);

/**
 * What only `viewerId` sees of each conversation: their own choices, how
 * far they have read, the newest message, and how many from the others
 * they have not read. Three queries for any number of conversations.
 */
async function ownViews(
  db: Db,
  conversationIds: readonly string[],
  viewerId: string,
) {
  if (conversationIds.length === 0) {
    return new Map<string, ReturnType<typeof emptyView>>();
  }

  const ids = [...conversationIds];
  const [own, newest, unread] = await Promise.all([
    db
      .selectFrom("app.chat_participants")
      .select(["conversation_id", "muted_at", "read_position"])
      .where("conversation_id", "in", ids)
      .where("user_id", "=", viewerId)
      .execute(),
    db
      .selectFrom("app.chat_messages as message")
      .select(messageColumns)
      .distinctOn("message.conversation_id")
      .where("message.conversation_id", "in", ids)
      .orderBy("message.conversation_id")
      .orderBy("message.position", "desc")
      .execute(),
    db
      .selectFrom("app.chat_messages as message")
      .innerJoin("app.chat_participants as participant", (join) =>
        join
          .onRef("participant.conversation_id", "=", "message.conversation_id")
          .on("participant.user_id", "=", viewerId),
      )
      .select((eb) => [
        "message.conversation_id",
        eb.fn.countAll<string>().as("count"),
      ])
      .where("message.conversation_id", "in", ids)
      .where("message.sender_user_id", "<>", viewerId)
      .whereRef("message.position", ">", "participant.read_position")
      .groupBy("message.conversation_id")
      .execute(),
  ]);
  const views = new Map(ids.map((id) => [id, emptyView()]));

  for (const row of own) {
    const view = views.get(row.conversation_id)!;
    view.muted = row.muted_at !== null;
    view.readPosition = row.read_position === "0" ? null : row.read_position;
  }

  for (const row of newest) {
    views.get(row.conversation_id)!.last = presentMessage(row, viewerId, {
      cut: true,
    });
  }

  for (const row of unread) {
    views.get(row.conversation_id)!.unread = Number(row.count);
  }

  return views;
}

const emptyView = () => ({
  muted: false,
  readPosition: null as string | null,
  last: null as ChatConversation["last"],
  unread: 0,
});

/**
 * The conversations as one participant sees them, with `links` to the
 * other participants' pages and pictures (from {@link personLinks}).
 */
async function presentConversations(
  db: Db,
  conversations: readonly { record: ConversationRecord; open: boolean }[],
  viewerId: string,
  links: PersonLinks,
): Promise<ChatConversation[]> {
  const [names, views] = await Promise.all([
    realNames(db, [
      ...new Set(
        conversations.flatMap(({ record }) => othersIn(record, viewerId)),
      ),
    ]),
    ownViews(
      db,
      conversations.map(({ record }) => record.id),
      viewerId,
    ),
  ]);

  return conversations.map(({ record, open }) => ({
    conversationId: record.id,
    kind: record.kind,
    others: othersIn(record, viewerId).map((userId) => ({
      userId,
      realName: names.get(userId) ?? null,
      ...linkIn(links, userId),
    })),
    loanId: record.loanLogistics?.loanId ?? null,
    open,
    ...views.get(record.id)!,
    startedAt: record.createdAt.toISOString(),
    lastActivityAt: record.lastActivityAt.toISOString(),
  }));
}

export const readChatConversation = defineQuery({
  name: "chat.read_conversation",
  input: chatConversationTargetSchema,
  policy: readChatConversationPolicy,
  load: async ({ db, actor, input, now }) => {
    const access = await loadAccess(db, actor, input.conversationId);
    let presented: ChatConversation | null = null;

    if (access.participant) {
      const viewerId = actingUserId(actor);
      presented =
        (
          await presentConversations(
            db,
            [{ record: access.conversation, open: access.open }],
            viewerId,
            await personLinks(
              db,
              viewerId,
              othersIn(access.conversation, viewerId),
              now,
            ),
          )
        )[0] ?? null;
    }

    return { resource: { ...access, presented }, context: undefined };
  },
  present: ({ resource }) => resource.presented!,
});

/** At most this many conversations are listed, most recent first. */
const conversationListSize = 200;

/**
 * The caller's conversations, most recent first. One the caller removed
 * from their list (PS-COM-009) comes back when a new message arrives.
 */
export const listChatConversations = defineQuery({
  name: "chat.list_conversations",
  input: z.strictObject({}),
  policy: listChatConversationsPolicy,
  load: async ({ db, actor, now }) => {
    const userId = actingUserId(actor);
    const rows = await db
      .selectFrom("app.chat_participants as participant")
      .innerJoin(
        "app.chat_conversations as conversation",
        "conversation.id",
        "participant.conversation_id",
      )
      .select("conversation.id")
      .where("participant.user_id", "=", userId)
      .where((eb) =>
        eb.or([
          eb("participant.hidden_at", "is", null),
          eb(
            "conversation.last_activity_at",
            ">",
            eb.ref("participant.hidden_at"),
          ),
        ]),
      )
      .orderBy("conversation.last_activity_at", "desc")
      .orderBy("conversation.id")
      .limit(conversationListSize)
      .execute();
    const loaded = [];

    for (const { id } of rows) {
      const record = (await loadConversation(db, id))!;
      loaded.push({ record, open: await conversationOpen(db, record) });
    }

    // Everyone the list names, looked up once for the whole list.
    const links = await personLinks(
      db,
      userId,
      [...new Set(loaded.flatMap(({ record }) => othersIn(record, userId)))],
      now,
    );

    return {
      resource: {
        conversations: await presentConversations(db, loaded, userId, links),
      },
      context: undefined,
    };
  },
  present: ({ resource }) => chatConversationListSchema.parse(resource),
});

/**
 * A page of the conversation's messages, oldest first (ADR-0012 §3). Only
 * a participant gets any, on whichever of their devices they ask.
 */
export const readChatHistory = defineQuery({
  name: "chat.read_history",
  input: chatHistoryQuerySchema,
  policy: readChatHistoryPolicy,
  load: async ({ db, actor, input }) => {
    const access = await loadAccess(db, actor, input.conversationId);

    if (!access.participant) {
      return { resource: { ...access, rows: [] }, context: undefined };
    }

    const size = chatLimits.historyPageSize;
    let query = db
      .selectFrom("app.chat_messages as message")
      .select(messageColumns)
      .where("message.conversation_id", "=", input.conversationId)
      .limit(size + 1);

    if (input.after) {
      query = query
        .where("message.position", ">", input.after)
        .orderBy("message.position", "asc");
    } else {
      query = query.orderBy("message.position", "desc");

      if (input.before) {
        query = query.where("message.position", "<", input.before);
      }
    }

    const rows: MessageRow[] = await query.execute();

    return { resource: { ...access, rows }, context: undefined };
  },
  present: ({ resource, actor, input }) => {
    const viewerId = actingUserId(actor);
    const page = resource.rows.slice(0, chatLimits.historyPageSize);

    return chatHistorySchema.parse({
      messages: (input.after ? page : page.reverse()).map((row) =>
        presentMessage(row, viewerId),
      ),
      more: resource.rows.length > chatLimits.historyPageSize,
    });
  },
});

/**
 * Removes the conversation from the caller's own list (PS-COM-009). Nothing
 * is deleted for anyone, and the other participant sees no difference.
 */
export const hideChatConversation = defineCommand({
  name: "chat.hide_conversation",
  input: chatConversationTargetSchema,
  output: chatDoneSchema,
  policy: hideChatConversationPolicy,
  idempotency: "required",
  load: conversationLoad(),
  execute: async ({ tx, actor, input, now }) => {
    await tx
      .updateTable("app.chat_participants")
      .set({ hidden_at: now })
      .where("conversation_id", "=", input.conversationId)
      .where("user_id", "=", actingUserId(actor))
      .execute();

    return {};
  },
});

/**
 * «Demp samtalen» (PS-COM-018): no notifications of new messages in this
 * conversation for the caller, or again after unmuting. Nothing else
 * changes, and the other participant sees no difference.
 */
export const muteChatConversation = defineCommand({
  name: "chat.mute_conversation",
  input: muteChatConversationSchema,
  output: chatDoneSchema,
  policy: muteChatConversationPolicy,
  idempotency: "required",
  load: conversationLoad(),
  execute: async ({ tx, actor, input, now }) => {
    await tx
      .updateTable("app.chat_participants")
      .set({ muted_at: input.muted ? now : null })
      .where("conversation_id", "=", input.conversationId)
      .where("user_id", "=", actingUserId(actor))
      .execute();

    return {};
  },
});

/**
 * The caller has read the conversation up to a message they were shown, on
 * any of their devices: what is unread moves on (never back), and the
 * notification of new messages is read (PS-COM-018). Nothing is told to
 * anyone else (PS-COM-004).
 */
export const markChatConversationRead = defineCommand({
  name: "chat.mark_read",
  input: readChatConversationSchema,
  output: chatDoneSchema,
  policy: markChatConversationReadPolicy,
  idempotency: "none",
  load: conversationLoad(),
  execute: async ({ tx, actor, input, now }) => {
    const userId = actingUserId(actor);

    if (input.upTo !== null) {
      // Only as far as a message in this conversation.
      await sql`
        update app.chat_participants
        set read_position = greatest(read_position, coalesce((
          select max(position) from app.chat_messages
          where conversation_id = ${input.conversationId}
            and position <= ${input.upTo}
        ), 0))
        where conversation_id = ${input.conversationId}
          and user_id = ${userId}
      `.execute(tx);
    }

    await markChatMessagesRead(tx, userId, input.conversationId, now);

    return {};
  },
});

/**
 * PS-COM-018: the other participants are told of the new message, unless
 * they muted the conversation. Who writes to whom, and when, is what the
 * server knows already; nothing of the message itself is used.
 */
async function notifyNewMessage(
  tx: Db,
  message: {
    conversation: ConversationRecord;
    position: string;
    senderId: string;
    now: Date;
  },
): Promise<void> {
  const muted = await tx
    .selectFrom("app.chat_participants")
    .select("user_id")
    .where("conversation_id", "=", message.conversation.id)
    .where("muted_at", "is not", null)
    .execute();
  const quiet = new Set([message.senderId, ...muted.map((row) => row.user_id)]);

  await recordChatMessage(tx, {
    conversationId: message.conversation.id,
    messageKey: message.position,
    recipientIds: message.conversation.participantIds.filter(
      (id) => !quiet.has(id),
    ),
    occurredAt: message.now,
  });
}

function invalid(field: string): never {
  throw new DomainError("invalid_input", `Invalid ${field}`, [field]);
}

/**
 * Sends a message in an open conversation (ADR-0012). A loan logistics
 * conversation takes only short ones (PS-COM-007). The text is stored once
 * and never put in an event, a notification or a log (ADR-0012 §6).
 */
export const sendChatMessage = defineCommand({
  name: "chat.send_message",
  input: sendChatMessageSchema,
  output: chatMessageSentSchema,
  policy: sendChatMessagePolicy,
  rateLimit: rateLimits.chatMessages,
  idempotency: "required",
  load: async ({ tx, actor, input }) => ({
    resource: await loadAccess(tx, actor, input.conversationId, {
      lock: true,
    }),
    context: undefined,
  }),
  execute: async ({ tx, actor, input, resource, now }) => {
    const { conversation } = resource;
    const senderId = actingUserId(actor);

    if (input.text.length > chatMessageCharacters(conversation.kind)) {
      invalid("text");
    }

    const row = await tx
      .insertInto("app.chat_messages")
      .values({
        conversation_id: conversation.id,
        sender_user_id: senderId,
        body: input.text,
        created_at: now,
      })
      .returning(["id", "position", "created_at"])
      .executeTakeFirstOrThrow();

    await notifyNewMessage(tx, {
      conversation,
      position: row.position,
      senderId,
      now,
    });

    // A new message shows the conversation again for anyone who removed it
    // from their list (PS-COM-009), and the sender has read their own.
    await tx
      .updateTable("app.chat_conversations")
      .set({ last_activity_at: now })
      .where("id", "=", conversation.id)
      .execute();
    await showAgain(tx, conversation.id);
    await tx
      .updateTable("app.chat_participants")
      .set({ read_position: row.position })
      .where("conversation_id", "=", conversation.id)
      .where("user_id", "=", senderId)
      .execute();

    return {
      messageId: row.id,
      position: row.position,
      sentAt: row.created_at.toISOString(),
    };
  },
});
