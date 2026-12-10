import type { ReactNode } from "react";
import { ChatPages } from "@/app/chat-pages";
import { ChatIcon } from "@/chat/chat-icon";
import { PageHeader } from "@/components/page-header";

/**
 * The devices that can read the end-to-end encrypted conversations, and
 * the steps from there, until private chat no longer has devices of its own
 * (ADR-0012 §10). Chat pages, with chat's own security headers (ADR-0010
 * §13). Mine enheter itself shows the devices signed in to the account.
 */
export default function ChatDevicesLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <ChatPages
      title={
        <PageHeader
          title="Enheter for privat chat"
          icon={<ChatIcon name="anyDevice" />}
        />
      }
    >
      {children}
    </ChatPages>
  );
}
