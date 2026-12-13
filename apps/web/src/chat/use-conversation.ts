"use client";

import type { ChatConversation, ChatMessage } from "@lanbort/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { announceDataChanged } from "@/components/data-changed";
import { useDraft, useRestoredDraft } from "@/components/use-draft";
import { ChatApiError, chatApi } from "./api";
import { useLiveRefresh } from "./live";
import { chatErrorMessage } from "./messages";

/** A message the reader wrote here that the server has not shown back yet. */
export interface OutgoingMessage {
  /** Its idempotency key: sent again with it, it is still sent once. */
  key: string;
  text: string;
  state: "sending" | "failed";
  /** Once sent: the message it became, until the history has it. */
  messageId?: string;
  /** The server said no, so it was not sent; not for a lost answer. */
  refused?: boolean;
}

/** The name of a conversation's draft (`useDraft`). */
export const conversationDraft = (id: string) => `samtale:${id}`;

/** Where the draft holds what was sent without an answer. */
const unansweredField = "unanswered";

const noOutgoing: OutgoingMessage[] = [];

/** A kept message that went without an answer: its key and text. */
const isUnanswered = (value: unknown): value is { key: string; text: string } =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { key?: unknown }).key === "string" &&
  typeof (value as { text?: unknown }).text === "string";

/** Whether message position `a` comes after `b` (positions are big). */
export const isAfter = (a: string, b: string | null) =>
  b === null || BigInt(a) > BigInt(b);

/**
 * One conversation as its participant reads it, on any of their devices
 * (ADR-0012 §3): what it is, its history from the server page by page, new
 * messages while the page is shown, and what the reader is sending. What
 * was sent without an answer is kept in the conversation's draft and sent
 * again with the same key once the conversation is shown anew, so it is
 * neither lost nor sent twice (PS-NFR-005–006).
 */
export function useConversation(id: string) {
  const [info, setInfo] = useState<ChatConversation>();
  const [messages, setMessages] = useState<ChatMessage[]>();
  const [older, setOlder] = useState(false);
  const [outgoing, setOutgoing] = useState(noOutgoing);
  const draft = useDraft(conversationDraft(id));
  const [error, setError] = useState<string | null>(null);
  const newest = useRef<string | null>(null);
  const fetching = useRef<Promise<void> | null>(null);
  const again = useRef(false);

  const append = useCallback((more: readonly ChatMessage[]) => {
    if (more.length === 0) return;
    newest.current = more.at(-1)!.position;
    setMessages((current) => [...(current ?? []), ...more]);
  }, []);

  /** What is new since the newest message here, or the newest page. */
  const fetchNew = useCallback(async () => {
    try {
      const [conversation] = await Promise.all([
        chatApi.conversation(id),
        (async () => {
          if (newest.current === null) {
            const page = await chatApi.history(id);
            append(page.messages);
            setOlder(page.more);
            setMessages((current) => current ?? []);
            return;
          }
          for (let more = true; more;) {
            const page = await chatApi.history(id, { after: newest.current });
            append(page.messages);
            more = page.more;
          }
        })(),
      ]);
      setInfo(conversation);
      setError(null);
    } catch (problem) {
      setError(chatErrorMessage(problem));
    }
  }, [id, append]);

  /**
   * Fetches what is new. Asked for while a fetch is under way, it fetches
   * once more after that one, so nothing sent meanwhile is missed.
   */
  const refresh = useCallback((): Promise<void> => {
    if (fetching.current) {
      again.current = true;
      return fetching.current;
    }
    fetching.current = (async () => {
      do {
        again.current = false;
        await fetchNew();
      } while (again.current);
      fetching.current = null;
    })();
    return fetching.current;
  }, [fetchNew]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useLiveRefresh(() => void refresh());

  /** The page before the oldest message shown. */
  const loadOlder = useCallback(async () => {
    const oldest = messages?.[0]?.position;
    if (!oldest) return;
    try {
      const page = await chatApi.history(id, { before: oldest });
      setMessages((current) => [...page.messages, ...(current ?? [])]);
      setOlder(page.more);
    } catch (problem) {
      setError(chatErrorMessage(problem));
    }
  }, [id, messages]);

  const deliver = useCallback(
    async (message: OutgoingMessage) => {
      const update = (change: Partial<OutgoingMessage>) =>
        setOutgoing((all) =>
          all.map((each) =>
            each.key === message.key ? { ...each, ...change } : each,
          ),
        );
      update({ state: "sending", refused: false });
      try {
        const { messageId } = await chatApi.send(id, message.text, message.key);
        update({ messageId });
        await refresh();
        return true;
      } catch (problem) {
        const lost =
          problem instanceof ChatApiError && problem.code === "network";
        update({ state: "failed", refused: !lost });
        if (!lost) setError(chatErrorMessage(problem));
        return false;
      }
    },
    [id, refresh],
  );

  // What is not known to be sent is kept, until the server has it or
  // refuses it.
  useEffect(() => {
    if (outgoing === noOutgoing) return;
    const unanswered = outgoing
      .filter(({ messageId, refused }) => !messageId && !refused)
      .map(({ key, text }) => ({ key, text }));
    draft.update({
      [unansweredField]: unanswered.length > 0 ? unanswered : undefined,
    });
  }, [draft, outgoing]);

  // Sent again once shown anew: with the same key, the server tells
  // whether it had it, and it is never sent twice.
  useRestoredDraft(draft, (fields) => {
    const kept = fields[unansweredField];
    if (!Array.isArray(kept)) return;
    const restored = kept
      .filter(isUnanswered)
      .map(({ key, text }): OutgoingMessage => ({
        key,
        text,
        state: "sending",
      }));
    if (restored.length === 0) return;
    setOutgoing(restored);
    for (const message of restored) void deliver(message);
  });

  /** Sends what the reader wrote; true once the server has it. */
  const send = useCallback(
    (text: string) => {
      const message: OutgoingMessage = {
        key: crypto.randomUUID(),
        text,
        state: "sending",
      };
      setOutgoing((all) => [...all, message]);
      setError(null);
      return deliver(message);
    },
    [deliver],
  );

  /** Sends a message that did not get through again, with the same key. */
  const retry = useCallback(
    (key: string) => {
      const message = outgoing.find((each) => each.key === key);
      if (message) void deliver(message);
    },
    [outgoing, deliver],
  );

  // A sent message leaves the outgoing ones once the history has it.
  const waiting = useMemo(() => {
    const shown = new Set(messages?.map((message) => message.messageId));
    return outgoing.filter(
      (message) => !message.messageId || !shown.has(message.messageId),
    );
  }, [messages, outgoing]);

  const marked = useRef<string | undefined>(undefined);
  /**
   * The reader has seen everything up to the newest message: it is read on
   * all their devices, with its notification (PS-COM-018). Once for each
   * newest message; with none yet, only the notification.
   */
  const markRead = useCallback(() => {
    const upTo = newest.current;
    if (marked.current === (upTo ?? "")) return;
    marked.current = upTo ?? "";
    chatApi.markRead(id, upTo).then(announceDataChanged, () => {
      marked.current = undefined;
    });
  }, [id]);

  return {
    info,
    messages,
    older,
    loadOlder,
    outgoing: waiting,
    send,
    retry,
    markRead,
    error,
  };
}
