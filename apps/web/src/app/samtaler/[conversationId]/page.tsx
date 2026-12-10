import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ConversationView } from "@/chat/conversation-view";
import { loansBetween } from "../loans-between";

export const metadata: Metadata = { title: "Samtale – Lånbort" };

/** One conversation, read and written on any of the reader's devices. */
export default async function ConversationPage({
  params,
}: {
  params: Promise<{ conversationId: string }>;
}) {
  const { conversationId } = await params;

  if (!z.uuid().safeParse(conversationId).success) {
    notFound();
  }

  return (
    <main>
      <ConversationView
        id={conversationId.toLowerCase()}
        loans={await loansBetween()}
      />
    </main>
  );
}
