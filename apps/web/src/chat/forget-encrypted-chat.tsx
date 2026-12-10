"use client";

import { useEffect } from "react";

/**
 * The end-to-end encrypted chat this browser held before ADR-0012 (§10): its
 * keys and the messages read on the device, in IndexedDB, one database per
 * account. Chat is on the server now, and the product owner approved
 * resetting it, so nothing of it is kept. Can go once no browser is likely
 * to hold any.
 */
const databasePrefix = "lanbort-chat-";

/** Deletes the old chat databases: the account's own, and any listed. */
export async function forgetEncryptedChat(userId: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const listed =
    typeof indexedDB.databases === "function"
      ? (await indexedDB.databases()).flatMap(({ name }) =>
          name?.startsWith(databasePrefix) ? [name] : [],
        )
      : [];
  for (const name of new Set([`${databasePrefix}${userId}`, ...listed])) {
    indexedDB.deleteDatabase(name);
  }
}

/** Runs {@link forgetEncryptedChat} once per page load of a signed-in user. */
export function ForgetEncryptedChat({ userId }: { userId: string }) {
  useEffect(() => {
    forgetEncryptedChat(userId).catch(() => undefined);
  }, [userId]);
  return null;
}
