"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { announce } from "./announcer";
import { type ApiFailureCode, postJson } from "./api-client";
import { announceDataChanged } from "./data-changed";
import {
  draftKeptMessages,
  type ErrorMessages,
  errorMessage,
} from "./error-messages";
import { expectReplacement, scrollFor } from "./navigation-stack";
import type { Draft } from "./use-draft";

/**
 * Where the user goes after the command: the page read again, another, or
 * nowhere, where the page shows the answer itself (`onDone`).
 */
export type AfterCommand<T> = "refresh" | "stay" | ((data: T) => string);

export interface CommandOptions<T> {
  /** The API path of the command. */
  readonly path: string;
  /** What is said to assistive technology once it is done (UX-A11Y-004). */
  readonly done: string;
  /** Commands that take an idempotency key get one per control. */
  readonly idempotent?: boolean;
  readonly after?: AfterCommand<T>;
  /**
   * The page the command was made on is done with: the page `after` leads
   * to takes its place, so the way back skips it.
   */
  readonly replace?: boolean | undefined;
  /** What a failure means here, where the general words are not enough. */
  readonly messages?: ErrorMessages;
  /** What else a failure leads to here, beyond saying it. */
  readonly onFailure?: (code: ApiFailureCode) => void;
  /** What the answer leads to here, such as a confirmation that tells it. */
  readonly onDone?: (data: T) => void;
  /**
   * The draft of what is sent (`useDraft`): it is gone once the command is
   * done, and holds the key meanwhile, so sending again after the page is
   * shown anew is still the same command.
   */
  readonly draft?: Draft;
}

/** Where a draft holds the key of the command it is sent with. */
const keyField = "idempotencyKey";

/**
 * Failures that say the page no longer shows what holds: what the user
 * acted on changed, is gone or is no longer theirs to act on, or an
 * earlier send whose answer was lost already did it. The page is read
 * again, so the user sees what holds now before anything is sent again.
 */
const staleFailures: ReadonlySet<ApiFailureCode> = new Set([
  "conflict",
  "idempotency_key_reused",
  "not_found",
  "forbidden",
  "account_inactive",
]);

/**
 * One command from a button, a form or a dialog. One idempotency key per
 * control until the command is done, so a retry after a network error
 * cannot act twice (UX-INT-006), and sending again afterwards is new.
 * On success the page is read again, or the user led on, so it shows the
 * authoritative state (UX-INT-005). A stale page is read again too.
 */
export function useCommand<T = unknown>({
  path,
  done,
  idempotent = true,
  after = "refresh",
  replace = false,
  messages,
  onFailure,
  onDone,
  draft,
}: CommandOptions<T>) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<ApiFailureCode | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    crypto.randomUUID(),
  );

  async function run(body: object): Promise<boolean> {
    if (pending) return false;
    setPending(true);
    setFailure(null);
    const kept = draft?.read()[keyField];
    const key = typeof kept === "string" ? kept : idempotencyKey;
    if (idempotent) draft?.update({ [keyField]: key });
    const result = await postJson<T>(
      path,
      body,
      idempotent ? { idempotencyKey: key } : {},
    );
    setPending(false);

    if (!result.ok) {
      setFailure(result.code);
      // The lost answer's send was done, with what the user had then; what
      // they send after seeing the page again is a new command.
      if (result.code === "idempotency_key_reused") {
        setIdempotencyKey(crypto.randomUUID());
        draft?.update({ [keyField]: undefined });
      }
      if (staleFailures.has(result.code)) router.refresh();
      onFailure?.(result.code);
      return false;
    }

    // Done: the next send from the same control is a new command.
    setIdempotencyKey(crypto.randomUUID());
    draft?.clear();
    announce(`Ferdig: ${done}`);
    announceDataChanged();
    onDone?.(result.data);
    if (after === "refresh") {
      router.refresh();
    } else if (after !== "stay") {
      const next = after(result.data);
      if (replace) {
        expectReplacement();
        router.replace(next, scrollFor(next));
      } else {
        router.push(next, scrollFor(next));
      }
    }

    return true;
  }

  return {
    run,
    pending,
    failure,
    error:
      failure &&
      errorMessage(failure, {
        ...(draft?.kept ? draftKeptMessages : {}),
        ...messages,
      }),
  };
}
