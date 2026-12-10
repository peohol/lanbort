"use client";

import type { ChatConversation } from "@lanbort/contracts";
import { useCallback, useEffect, useState } from "react";
import { chatApi } from "./api";
import { useLiveRefresh } from "./live";
import { chatErrorMessage } from "./messages";

/**
 * The account's conversations from the server, with the newest message and
 * how many are unread in each, kept up to date while the page is shown.
 */
export function useConversations() {
  const [conversations, setConversations] = useState<ChatConversation[]>();
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    chatApi.conversations().then(
      ({ conversations: list }) => {
        setConversations(list);
        setError(null);
      },
      (problem: unknown) => setError(chatErrorMessage(problem)),
    );
  }, []);

  useEffect(refresh, [refresh]);
  useLiveRefresh(refresh);

  return { conversations, error, retry: refresh };
}
