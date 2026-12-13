"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { forgetEncryptedChat } from "@/chat/forget-encrypted-chat";
import { type ApiResult, postJson } from "./api-client";
import { BusyButton } from "./busy-button";
import { errorMessage } from "./error-messages";
import { ErrorText } from "./error-text";
import { forgetAllDrafts } from "./use-draft";

/**
 * Ends the sign-in, and deletes what the user had not sent in this tab
 * (`useDraft`) and what is left in this browser of the encrypted chat from
 * before (ADR-0012 §10).
 */
export async function signOut(userId: string): Promise<ApiResult<unknown>> {
  const result = await postJson("/api/auth/sign-out", {});

  if (result.ok) {
    forgetAllDrafts();
    await forgetEncryptedChat(userId);
  }

  return result;
}

export function SignOutButton({
  userId,
  className,
  children = "Logg ut",
}: {
  /** The signed-in account. */
  userId: string;
  className?: string;
  children?: ReactNode;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setPending(true);
    const result = await signOut(userId);

    if (!result.ok) {
      setPending(false);
      setError(errorMessage(result.code));
      return;
    }

    router.replace("/");
    router.refresh();
  }

  return (
    <>
      <BusyButton
        type="button"
        className={className}
        onClick={() => void run()}
        busy={pending}
      >
        {children}
      </BusyButton>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
