import type { ReactNode } from "react";
import { requirePageAccount } from "@/server/session";

/** Samtaler (UX-IA-001): private chat, kept on the server (ADR-0012). */
export default async function ConversationsLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requirePageAccount();
  return children;
}
