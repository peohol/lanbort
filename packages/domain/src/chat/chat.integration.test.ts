import { randomUUID } from "node:crypto";
import { chatLimits } from "@lanbort/contracts";
import { sql } from "kysely";
import { afterAll, describe, expect, it } from "vitest";
import { deleteOwnAccount } from "../account/deletion";
import type { UserActor } from "../actor";
import { executeQuery } from "../commands/query";
import { readNotificationCentre } from "../notification-centre/queries";
import { setNotificationPreference } from "../notifications/commands";
import { notificationGenerator } from "../notifications/generator";
import { chatMessageEmailDelayMs } from "../notifications/store";
import { ConsumerRegistry } from "../outbox/consumer";
import { askObjectQuestion } from "../questions/commands";
import { blockUser, liftUserBlock, removeFriend } from "../social/commands";
import { connectTestDatabase } from "../testing/database";
import { loanTestKit } from "../testing/loans";
import {
  hideChatConversation,
  listChatConversations,
  markChatConversationRead,
  muteChatConversation,
  readChatContact,
  readChatConversation,
  readChatHistory,
  sendChatMessage,
  startChatConversation,
} from "./conversations";

/**
 * WP-43 (ADR-0012): private chat as an ordinary server-based messaging
 * service. These tests check what the server decides: who may start a
 * conversation, who reads and writes in it, from which session, and what
 * is told to whom — and just as much that no one else gets anything, and
 * that what is said goes nowhere but into the conversation.
 *
 * The clock starts far ahead, so the jobs other files run at once act on
 * their own rows and not on these.
 */
const db = connectTestDatabase();
afterAll(() => db.destroy());

const consumers = new ConsumerRegistry([
  notificationGenerator({ db: () => db }),
]);
const kit = loanTestKit(db, { startInDays: 2000, consumers });
const { run, tick, now, user, friends, environment, join } = kit;

const notFound = { code: "not_found" };
const forbidden = { code: "forbidden" };
const invalid = { code: "invalid_input" };

/** Another sign-in session, on another device, of the same account. */
const otherDevice = (actor: UserActor): UserActor => ({
  ...actor,
  authentication: { ...actor.authentication, sessionId: randomUUID() },
});

const start = (actor: UserActor, other: UserActor, context?: object) =>
  run(startChatConversation, actor, {
    userId: other.userId,
    ...(context ? { context } : {}),
  });

const read = (actor: UserActor, conversationId: string) =>
  executeQuery(tick(), readChatConversation, {
    actor,
    input: { conversationId },
  });

const history = (
  actor: UserActor,
  conversationId: string,
  page: { before?: string; after?: string } = {},
) =>
  executeQuery(tick(), readChatHistory, {
    actor,
    input: { conversationId, ...page },
  });

const texts = async (actor: UserActor, conversationId: string) =>
  (await history(actor, conversationId)).messages.map(({ text }) => text);

const contact = (
  actor: UserActor,
  other: UserActor,
  context?: Record<string, string>,
) =>
  executeQuery(tick(), readChatContact, {
    actor,
    input: { userId: other.userId, ...(context && { context }) },
  });

const listed = async (actor: UserActor) =>
  (await executeQuery(tick(), listChatConversations, { actor, input: {} }))
    .conversations;

const list = async (actor: UserActor) =>
  (await listed(actor)).map(({ conversationId }) => conversationId);

const send = (actor: UserActor, conversationId: string, text = "Hei!") =>
  run(sendChatMessage, actor, { conversationId, text });

const markRead = (
  actor: UserActor,
  conversationId: string,
  upTo: string | null,
) => run(markChatConversationRead, actor, { conversationId, upTo });

/** Two friends in a conversation. */
async function pairInConversation() {
  const alice = await user();
  const bob = await user();
  await friends(alice, bob);
  const { conversationId } = await start(alice, bob);

  return { alice, bob, conversationId };
}

describe("first contact (PS-COM-006, PS-USR-005–006)", () => {
  it("lets friends start one conversation per pair", async () => {
    const alice = await user();
    const bob = await user();
    const eve = await user();

    await expect(start(alice, bob)).rejects.toMatchObject(forbidden);
    await friends(alice, bob);

    const { conversationId } = await start(alice, bob);
    expect(await start(bob, alice)).toEqual({ conversationId });
    expect(await list(bob)).toEqual([conversationId]);
    await expect(read(eve, conversationId)).rejects.toMatchObject(notFound);
    await expect(start(alice, alice)).rejects.toMatchObject(notFound);
    await expect(
      start(alice, { ...eve, userId: randomUUID() }),
    ).rejects.toMatchObject(notFound);
  });

  it("lets a lender answer a loan request in chat, but not the borrower start one", async () => {
    const { owner, borrower, objectId, environmentId } = await kit.published();
    const { requestId } = await kit.ask(
      borrower,
      objectId,
      kit.environmentOrigin(environmentId),
    );
    const context = { kind: "loan_request", requestId };

    await expect(start(borrower, owner, context)).rejects.toMatchObject(
      forbidden,
    );
    const outsider = await user();
    await expect(start(outsider, borrower, context)).rejects.toMatchObject(
      forbidden,
    );

    const { conversationId } = await start(owner, borrower, context);
    // Once it exists, either may come back to it.
    expect(await start(borrower, owner)).toEqual({ conversationId });
  });

  it("lets an owner answer an object question in chat", async () => {
    const { owner, borrower, objectId, environmentId } = await kit.published();
    const { questionId } = await run(askObjectQuestion, borrower, {
      environmentId,
      objectId,
      body: "Følger det med lader?",
    });
    const context = { kind: "object_question", questionId };

    await expect(start(borrower, owner, context)).rejects.toMatchObject(
      forbidden,
    );
    await expect(start(owner, borrower, context)).resolves.toMatchObject({
      conversationId: expect.any(String),
    });
  });

  it("tells a page where the caller can write, by the same rules", async () => {
    const none = { conversationId: null, canStart: false };
    const alice = await user();
    const bob = await user();

    expect(await contact(alice, bob)).toEqual(none);
    expect(await contact(alice, alice)).toEqual(none);
    await friends(alice, bob);
    expect(await contact(alice, bob)).toEqual({
      conversationId: null,
      canStart: true,
    });
    const { conversationId } = await start(alice, bob);
    expect(await contact(bob, alice)).toEqual({
      conversationId,
      canStart: false,
    });

    // A received request lets the lender start it, never the borrower.
    const { owner, borrower, objectId, environmentId } = await kit.published();
    const { requestId } = await kit.ask(
      borrower,
      objectId,
      kit.environmentOrigin(environmentId),
    );
    const context = { kind: "loan_request", requestId };
    expect(await contact(borrower, owner, context)).toEqual(none);
    expect(await contact(owner, borrower)).toEqual(none);
    expect(await contact(owner, borrower, context)).toEqual({
      conversationId: null,
      canStart: true,
    });

    // A block either way hides even the conversation they had.
    await run(blockUser, bob, { userId: alice.userId });
    expect(await contact(alice, bob)).toEqual(none);
    expect(await contact(bob, alice)).toEqual(none);
  });
});

describe("messages (ADR-0012 §1–3)", () => {
  it("are kept on the server and read on any of a participant's devices at once", async () => {
    const { alice, bob, conversationId } = await pairInConversation();

    const sent = await send(
      alice,
      conversationId,
      "  Kan jeg hente i kveld?  ",
    );
    expect(sent).toEqual({
      messageId: expect.any(String),
      position: expect.any(String),
      sentAt: now().toISOString(),
    });
    await send(bob, conversationId, "Ja, etter fem.");

    // A newly signed-in device of either gets the whole history.
    // Stored as written, without the space around it.
    for (const device of [otherDevice(alice), otherDevice(bob)]) {
      expect(await texts(device, conversationId)).toEqual([
        "Kan jeg hente i kveld?",
        "Ja, etter fem.",
      ]);
    }
    const { messages } = await history(bob, conversationId);
    expect(messages.map(({ own }) => own)).toEqual([false, true]);
  });

  it("are read and written by the participants alone", async () => {
    const { alice, bob, conversationId } = await pairInConversation();
    await send(alice, conversationId);
    const eve = await user();
    // Not even a friend of both, the administrator of an environment both
    // are members of, or a steward, sees into it.
    const admin = await user();
    const environmentId = await environment(admin);
    await join(environmentId, admin, alice);
    await join(environmentId, admin, bob);
    const steward = { ...(await user()), platformRoles: ["platform_steward"] };

    for (const outsider of [eve, admin, steward] as UserActor[]) {
      await expect(read(outsider, conversationId)).rejects.toMatchObject(
        notFound,
      );
      await expect(history(outsider, conversationId)).rejects.toMatchObject(
        notFound,
      );
      await expect(send(outsider, conversationId)).rejects.toMatchObject(
        notFound,
      );
      await expect(
        markRead(outsider, conversationId, null),
      ).rejects.toMatchObject(notFound);
      await expect(
        run(hideChatConversation, outsider, { conversationId }),
      ).rejects.toMatchObject(notFound);
      await expect(
        run(muteChatConversation, outsider, { conversationId, muted: true }),
      ).rejects.toMatchObject(notFound);
      expect(await list(outsider)).toEqual([]);
    }
    // No conversation at all looks the same.
    await expect(history(alice, randomUUID())).rejects.toMatchObject(notFound);
  });

  it("refuses an empty or too long message", async () => {
    const { alice, conversationId } = await pairInConversation();

    await expect(send(alice, conversationId, "   ")).rejects.toMatchObject(
      invalid,
    );
    await expect(
      send(alice, conversationId, "x".repeat(chatLimits.messageCharacters + 1)),
    ).rejects.toMatchObject(invalid);
    await expect(
      send(alice, conversationId, "x".repeat(chatLimits.messageCharacters)),
    ).resolves.toMatchObject({ messageId: expect.any(String) });

    // The database holds the same limits, whoever writes.
    await expect(
      db
        .insertInto("app.chat_messages")
        .values({
          conversation_id: conversationId,
          sender_user_id: alice.userId,
          body: " padded ",
        })
        .execute(),
    ).rejects.toThrow();
  });

  it("is never changed or removed by anyone", async () => {
    const { alice, conversationId } = await pairInConversation();
    const { messageId } = await send(alice, conversationId, "Opprinnelig");

    await expect(
      db
        .updateTable("app.chat_messages")
        .set({ body: "Endret" })
        .where("id", "=", messageId)
        .execute(),
    ).rejects.toThrow();
    expect(await texts(alice, conversationId)).toEqual(["Opprinnelig"]);
  });

  it("is written only by a participant, even straight into the database", async () => {
    const { conversationId } = await pairInConversation();
    const eve = await user();

    await expect(
      db
        .insertInto("app.chat_messages")
        .values({
          conversation_id: conversationId,
          sender_user_id: eve.userId,
          body: "Hei",
        })
        .execute(),
    ).rejects.toThrow();
  });

  it("pages the history from the newest, oldest first in each page", async () => {
    const { alice, bob, conversationId } = await pairInConversation();
    const total = chatLimits.historyPageSize + 5;
    // Written straight in: the same rows, without a request for each.
    await db
      .insertInto("app.chat_messages")
      .values(
        Array.from({ length: total }, (_, index) => ({
          conversation_id: conversationId,
          sender_user_id: index % 2 === 0 ? alice.userId : bob.userId,
          body: `Melding ${index + 1}`,
        })),
      )
      .execute();

    const newest = await history(bob, conversationId);
    expect(newest.more).toBe(true);
    expect(newest.messages).toHaveLength(chatLimits.historyPageSize);
    expect(newest.messages.at(-1)!.text).toBe(`Melding ${total}`);
    expect(newest.messages[0]!.text).toBe("Melding 6");

    const older = await history(bob, conversationId, {
      before: newest.messages[0]!.position,
    });
    expect(older).toMatchObject({ more: false });
    expect(older.messages.map(({ text }) => text)).toEqual(
      ["1", "2", "3", "4", "5"].map((n) => `Melding ${n}`),
    );

    // What came after the newest the caller has: nothing yet, then the new.
    const last = newest.messages.at(-1)!.position;
    expect(await history(bob, conversationId, { after: last })).toEqual({
      messages: [],
      more: false,
    });
    await send(alice, conversationId, "Ny");
    expect(
      (await history(bob, conversationId, { after: last })).messages.map(
        ({ text }) => text,
      ),
    ).toEqual(["Ny"]);
  });

  it("closes for a block and opens again when it is lifted (PS-USR-006)", async () => {
    const { alice, bob, conversationId } = await pairInConversation();
    await send(alice, conversationId, "Før blokkeringen");

    await run(blockUser, bob, { userId: alice.userId });
    await expect(start(alice, bob)).rejects.toMatchObject(notFound);
    await expect(send(alice, conversationId)).rejects.toMatchObject(forbidden);
    await expect(send(bob, conversationId)).rejects.toMatchObject(forbidden);
    // Both still see the conversation they had.
    expect(await read(alice, conversationId)).toMatchObject({ open: false });
    expect(await texts(alice, conversationId)).toEqual(["Før blokkeringen"]);

    await run(liftUserBlock, bob, { userId: alice.userId });
    expect(await read(alice, conversationId)).toMatchObject({ open: true });
    await expect(send(alice, conversationId)).resolves.toMatchObject({
      messageId: expect.any(String),
    });
  });
});

describe("the list and what is read (PS-COM-009, PS-COM-018)", () => {
  it("shows the newest message, shortened, and how many are unread, on every device", async () => {
    const { alice, bob, conversationId } = await pairInConversation();
    const long = "a".repeat(chatLimits.previewCharacters + 50);

    const first = await send(alice, conversationId, "Første");
    const last = await send(alice, conversationId, long);

    const [seen] = await listed(otherDevice(bob));
    expect(seen).toMatchObject({
      conversationId,
      kind: "private",
      open: true,
      muted: false,
      unread: 2,
      readPosition: null,
      last: {
        messageId: last.messageId,
        own: false,
        text: "a".repeat(chatLimits.previewCharacters),
      },
      others: [expect.objectContaining({ userId: alice.userId })],
    });
    // The sender has read their own.
    expect((await read(alice, conversationId)).unread).toBe(0);

    // Read on one device: read on all of them, and never back.
    await markRead(bob, conversationId, first.position);
    expect((await read(otherDevice(bob), conversationId)).unread).toBe(1);
    await markRead(bob, conversationId, last.position);
    await markRead(bob, conversationId, first.position);
    expect(await read(bob, conversationId)).toMatchObject({
      unread: 0,
      readPosition: last.position,
    });

    // Answering is reading: the reply's own place.
    await send(alice, conversationId, "Er du der?");
    const reply = await send(bob, conversationId, "Ja");
    expect(await read(bob, conversationId)).toMatchObject({
      unread: 0,
      readPosition: reply.position,
    });
  });

  it("reads no further than the conversation's own messages", async () => {
    const { alice, bob, conversationId } = await pairInConversation();
    const other = await pairInConversation();
    await send(alice, conversationId, "Her");
    const elsewhere = await send(other.alice, other.conversationId, "Der");

    await markRead(bob, conversationId, elsewhere.position);
    await send(alice, conversationId, "Etterpå");
    expect((await read(bob, conversationId)).unread).toBe(1);
  });

  it("removes a conversation from one participant's list until a new message", async () => {
    const { alice, bob, conversationId } = await pairInConversation();
    await send(alice, conversationId);

    await run(hideChatConversation, bob, { conversationId });
    expect(await list(bob)).toEqual([]);
    expect(await list(alice)).toEqual([conversationId]);
    // Nothing is deleted.
    expect(await texts(bob, conversationId)).toHaveLength(1);

    tick();
    await send(alice, conversationId);
    expect(await list(bob)).toEqual([conversationId]);
  });
});

describe("a deleted account (PS-ADM-006, ADR-0012 §3)", () => {
  it("leaves the conversation to the other, closed, and it goes with the last account", async () => {
    const { alice, bob, conversationId } = await pairInConversation();
    await send(alice, conversationId, "Hei");
    await send(bob, conversationId, "Hei selv");

    await run(deleteOwnAccount, bob, {});
    expect(await read(alice, conversationId)).toMatchObject({
      conversationId,
      open: false,
    });
    expect(await texts(alice, conversationId)).toEqual(["Hei", "Hei selv"]);

    await run(deleteOwnAccount, alice, {});
    const remaining = await db
      .selectFrom("app.chat_messages")
      .select("id")
      .where("conversation_id", "=", conversationId)
      .execute();
    expect(remaining).toEqual([]);
    const conversation = await db
      .selectFrom("app.chat_conversations")
      .select("id")
      .where("id", "=", conversationId)
      .executeTakeFirst();
    expect(conversation).toBeUndefined();
  });
  it("goes when both accounts are deleted at the same time", async () => {
    // No friendship or other shared row puts the two deletions in order.
    const { alice, bob, conversationId } = await pairInConversation();
    await send(alice, conversationId, "Hei");
    await run(removeFriend, alice, { userId: bob.userId });

    // The conversation is held while both deletions get to it, so each has
    // marked its own account deleted before either looks at the other's.
    let release!: () => void;
    let held!: () => void;
    const isHeld = new Promise<void>((resolve) => (held = resolve));
    const holder = db.transaction().execute(async (tx) => {
      await sql`select id from app.chat_conversations where id = ${conversationId} for update`.execute(
        tx,
      );
      held();
      await new Promise<void>((resolve) => (release = resolve));
    });
    await isHeld;
    let done = false;
    const deletions = Promise.all([
      run(deleteOwnAccount, alice, {}),
      run(deleteOwnAccount, bob, {}),
    ]).finally(() => (done = true));
    const waiting = async () =>
      (
        await sql<{ waiting: number }>`
          select count(*)::int as waiting from pg_stat_activity
          where wait_event_type = 'Lock' and query like '%chat_conversations%'
        `.execute(db)
      ).rows[0]!.waiting;
    // Both wait for it, unless they went past it without looking.
    await expect
      .poll(async () => done || (await waiting()) === 2, { timeout: 3_000 })
      .toBe(true);
    release();
    await holder;
    await deletions;

    const conversation = await db
      .selectFrom("app.chat_conversations")
      .select("id")
      .where("id", "=", conversationId)
      .executeTakeFirst();
    expect(conversation).toBeUndefined();
  });
});

describe("what is said goes nowhere else (ADR-0012 §6)", () => {
  it("never reaches events, notifications or the answers kept for retries", async () => {
    const { alice, conversationId } = await pairInConversation();
    const secret = `hemmelig-${randomUUID()}`;
    await send(alice, conversationId, `Koden er ${secret}`);

    const pattern = `%${secret}%`;
    const found = await sql<{ place: string }>`
      select 'audit_events' as place from app.audit_events where payload::text like ${pattern}
      union all
      select 'idempotency_records' from app.idempotency_records where response::text like ${pattern}
      union all
      select 'notifications' from app.notifications where coalesce(detail, '') like ${pattern}
    `.execute(db);
    expect(found.rows).toEqual([]);
  });
});

describe("notifications of new messages (PS-COM-018)", () => {
  const messageNotifications = (recipientId: string, conversationId: string) =>
    db
      .selectFrom("app.notifications")
      .select(["id", "level", "detail", "target_type", "position", "read_at"])
      .where("recipient_id", "=", recipientId)
      .where("kind", "=", "chat.new_messages")
      .where("target_id", "=", conversationId)
      .orderBy("position")
      .execute();

  const emails = (notificationId: string) =>
    db
      .selectFrom("app.notification_deliveries")
      .select(["status", "available_at"])
      .where("notification_id", "=", notificationId)
      .execute();

  it("counts new messages in one notification until the conversation is read", async () => {
    const { alice, bob, conversationId } = await pairInConversation();

    await send(alice, conversationId);
    const [first] = await messageNotifications(bob.userId, conversationId);
    expect(first).toMatchObject({
      level: "information",
      detail: "messages_1",
      target_type: "chat_conversation",
      read_at: null,
    });

    await send(alice, conversationId);
    const [counted, ...more] = await messageNotifications(
      bob.userId,
      conversationId,
    );
    // The same notification, at the top of the list again.
    expect(more).toEqual([]);
    expect(counted).toMatchObject({ id: first!.id, detail: "messages_2" });
    expect(BigInt(counted!.position)).toBeGreaterThan(BigInt(first!.position));
    // The sender is told nothing about their own messages.
    expect(await messageNotifications(alice.userId, conversationId)).toEqual(
      [],
    );

    await markRead(bob, conversationId, null);
    expect(
      (await messageNotifications(bob.userId, conversationId))[0]!.read_at,
    ).not.toBeNull();

    await send(alice, conversationId);
    const after = await messageNotifications(bob.userId, conversationId);
    expect(after).toHaveLength(2);
    expect(after[1]).toMatchObject({ detail: "messages_1", read_at: null });
  });

  it("is named by the one who wrote in the reader's centre, never by what", async () => {
    const { alice, bob, conversationId } = await pairInConversation();

    await send(alice, conversationId);
    await send(alice, conversationId);
    const { notifications } = await executeQuery(
      tick(),
      readNotificationCentre,
      { actor: bob, input: {} },
    );

    expect(
      notifications.filter(({ kind }) => kind === "chat.new_messages"),
    ).toEqual([
      expect.objectContaining({
        detail: "messages_2",
        target: { type: "chat_conversation", id: conversationId },
        about: {
          thing: null,
          picture: null,
          person: expect.any(String),
          place: null,
        },
      }),
    ]);
  });

  it("tells no one who muted the conversation, until they unmute it", async () => {
    const { alice, bob, conversationId } = await pairInConversation();

    await run(muteChatConversation, bob, { conversationId, muted: true });
    expect(await read(bob, conversationId)).toMatchObject({ muted: true });
    // Only for the one who muted it.
    expect(await read(alice, conversationId)).toMatchObject({ muted: false });

    await send(alice, conversationId);
    expect(await messageNotifications(bob.userId, conversationId)).toEqual([]);
    // The message is there all the same.
    expect((await read(bob, conversationId)).unread).toBe(1);

    await run(muteChatConversation, bob, { conversationId, muted: false });
    await send(alice, conversationId);
    expect(await messageNotifications(bob.userId, conversationId)).toHaveLength(
      1,
    );
  });

  it("follows the recipient's own choices for new messages", async () => {
    const { alice, bob, conversationId } = await pairInConversation();

    // E-mail for information in general does not send these.
    await run(setNotificationPreference, bob, {
      level: "information",
      channel: "email",
      enabled: true,
    });
    await send(alice, conversationId);
    const [notification] = await messageNotifications(
      bob.userId,
      conversationId,
    );
    expect(await emails(notification!.id)).toEqual([]);
    await markRead(bob, conversationId, null);

    // Their own e-mail choice sends one, later, for the whole batch.
    await run(setNotificationPreference, bob, {
      kind: "chat.new_messages",
      channel: "email",
      enabled: true,
    });
    await send(alice, conversationId);
    const sentAt = now();
    await send(alice, conversationId);
    const unread = (await messageNotifications(bob.userId, conversationId)).at(
      -1,
    )!;
    expect(unread.detail).toBe("messages_2");
    expect(await emails(unread.id)).toEqual([
      {
        status: "pending",
        available_at: new Date(sentAt.getTime() + chatMessageEmailDelayMs),
      },
    ]);
    await markRead(bob, conversationId, null);

    // Off in the app: nothing at all.
    await run(setNotificationPreference, bob, {
      kind: "chat.new_messages",
      channel: "in_app",
      enabled: false,
    });
    const before = await messageNotifications(bob.userId, conversationId);
    await send(alice, conversationId);
    expect(await messageNotifications(bob.userId, conversationId)).toEqual(
      before,
    );
  });
});
