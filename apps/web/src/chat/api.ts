"use client";

import type {
  ChatContext,
  ChatConversation,
  ChatConversationList,
  ChatHistory,
  ChatMessageSent,
} from "@lanbort/contracts";
import {
  type ApiFailureCode,
  type ApiResult,
  getJson,
  postJson,
} from "@/components/api-client";

/** A chat call that failed, with the API's code. */
export class ChatApiError extends Error {
  constructor(readonly code: ApiFailureCode) {
    super(`chat call failed: ${code}`);
  }
}

const unwrap = <T>(result: ApiResult<T>): T => {
  if (!result.ok) throw new ChatApiError(result.code);
  return result.data;
};

const get = async <T>(path: string) => unwrap(await getJson<T>(path));

/**
 * A chat change that got no answer is sent once more with the same
 * idempotency key, so it takes effect only once; a caller that tries again
 * later passes the same key. A change that is the same however often it is
 * made, such as how far one has read, has no key (`null`).
 */
async function post<T>(
  path: string,
  body: unknown,
  idempotencyKey: string | null = crypto.randomUUID(),
): Promise<T> {
  const options = idempotencyKey === null ? {} : { idempotencyKey };
  let result = await postJson<T>(path, body, options);
  if (!result.ok && result.code === "network") {
    result = await postJson<T>(path, body, options);
  }
  return unwrap(result);
}

const conversation = (id: string) => `/api/chat/conversations/${id}`;

/** Where a page of history starts: before or after a message's position. */
export interface HistoryPage {
  before?: string;
  after?: string;
}

/** The chat API (`app/api/chat`, ADR-0012). */
export const chatApi = {
  conversations: () => get<ChatConversationList>("/api/chat/conversations"),
  start: (body: { userId: string; context?: ChatContext }) =>
    post<{ conversationId: string }>("/api/chat/conversations", body),
  /** A loan logistics channel's own conversation (WP-44); the same one again. */
  startLoanLogistics: (channelId: string, idempotencyKey: string) =>
    post<{ conversationId: string }>(
      `/api/chat/loan-logistics/${channelId}`,
      {},
      idempotencyKey,
    ),
  conversation: (id: string) => get<ChatConversation>(conversation(id)),
  history: (id: string, page: HistoryPage = {}) =>
    get<ChatHistory>(
      `${conversation(id)}/messages?${new URLSearchParams(
        Object.entries(page).filter(([, at]) => at !== undefined),
      )}`,
    ),
  send: (id: string, text: string, idempotencyKey: string) =>
    post<ChatMessageSent>(
      `${conversation(id)}/messages`,
      { text },
      idempotencyKey,
    ),
  /**
   * Read up to the message at `upTo` on every device, and the notification
   * of new messages with it (PS-COM-018).
   */
  markRead: (id: string, upTo: string | null) =>
    post(`${conversation(id)}/read`, { upTo }, null),
  hide: (id: string) => post(`${conversation(id)}/hide`, {}),
  mute: (id: string, muted: boolean) =>
    post(`${conversation(id)}/mute`, { muted }),
};
