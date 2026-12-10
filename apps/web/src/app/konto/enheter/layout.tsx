import type { ReactNode } from "react";
import { ChatIcon } from "@/chat/chat-icon";
import { PageHeader } from "@/components/page-header";
import { requirePageAccount } from "@/server/session";

/** Mine enheter, in the account (UX-IA-020). */
export default async function DevicesLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requirePageAccount();
  return (
    <>
      <PageHeader title="Mine enheter" icon={<ChatIcon name="anyDevice" />} />
      {children}
    </>
  );
}
