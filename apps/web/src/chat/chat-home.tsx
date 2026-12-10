"use client";

import type { ChatContext, ChatConversation } from "@lanbort/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BusyButton } from "@/components/busy-button";
import { EmptyState } from "@/components/empty-state";
import { ErrorText } from "@/components/error-text";
import { ProfilePicture } from "@/components/profile-picture";
import { Tag } from "@/components/tag";
import { chatConversationHref } from "@/navigation/chat";
import { chatApi } from "./api";
import styles from "./chat.module.css";
import { type ChatLoans, loansLine } from "./loans";
import { chatErrorMessage } from "./messages";
import { Notice } from "./notice";
import { listTime } from "./time";
import { useConversations } from "./use-conversations";

export interface ChatPerson {
  userId: string;
  realName: string | null;
  /** Their picture, where the reader may see it (PS-USR-002). */
  pictureId?: string | null;
}

/** Someone the page was opened to write to, with what allows it. */
export interface ChatInvitation extends ChatPerson {
  context?: ChatContext;
}

export const nameOf = (people: readonly ChatPerson[]) =>
  people.map((person) => person.realName ?? "Tidligere bruker").join(", ");

/** The first person's picture, or their initials where none is shown. */
export function Picture({ people }: { people: readonly ChatPerson[] }) {
  const [first] = people;
  return (
    <ProfilePicture
      pictureId={first?.pictureId ?? null}
      name={first?.realName ?? null}
      size="medium"
      initials
    />
  );
}

/** The loan a loan logistics conversation is about, by its id. */
export const loanOf = (loans: ChatLoans, loanId: string | null) =>
  loanId === null
    ? undefined
    : Object.values(loans)
        .flat()
        .find((loan) => loan.id === loanId);

/** What the row says under the name: the loans, or the loan it is for. */
function rowContext(conversation: ChatConversation, loans: ChatLoans) {
  if (conversation.kind === "loan_logistics") {
    const loan = loanOf(loans, conversation.loanId);
    return loan ? `Lånelogistikk · ${loan.title}` : "Lånelogistikk";
  }
  const [other] = conversation.others;
  return other ? loansLine(loans[other.userId]) : null;
}

/** The newest message, shortened by the server (PS-COM-004: no more). */
function preview({ last }: ChatConversation) {
  if (!last) return "Ingen meldinger ennå";
  return last.own ? `Du: ${last.text}` : last.text;
}

/** One row per conversation (01), the open one marked where it shows. */
export function ConversationRows({
  conversations,
  loans,
  current,
}: {
  conversations: readonly ChatConversation[];
  loans: ChatLoans;
  current?: string;
}) {
  return (
    <ul className={styles.list}>
      {conversations.map((conversation) => {
        const id = conversation.conversationId;
        const context = rowContext(conversation, loans);
        const at = conversation.last?.sentAt ?? conversation.lastActivityAt;
        const isNew = conversation.unread > 0;
        return (
          <li key={id} className={isNew ? styles.rowNew : undefined}>
            <Link
              href={chatConversationHref(id)}
              className={styles.row}
              aria-current={id === current ? "page" : undefined}
            >
              <Picture people={conversation.others} />
              <span className={styles.rowText}>
                <span className={styles.rowTop}>
                  <span className={styles.rowName}>
                    {nameOf(conversation.others)}
                  </span>
                  <span className={styles.rowTime}>{listTime(at)}</span>
                </span>
                {context && <span className={styles.rowLoans}>{context}</span>}
                <span className={styles.rowPreview}>
                  {preview(conversation)}
                </span>
                {isNew && (
                  <Tag tone="attention">
                    {conversation.unread === 1
                      ? "Ny melding"
                      : `${conversation.unread} nye meldinger`}
                  </Tag>
                )}
                {!conversation.open && (
                  <Tag tone="neutral" icon="lock">
                    Stengt
                  </Tag>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function StartButton({
  person,
  context,
  label,
}: {
  person: ChatPerson;
  context?: ChatContext | undefined;
  label: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const { conversationId } = await chatApi.start({
        userId: person.userId,
        ...(context ? { context } : {}),
      });
      router.push(chatConversationHref(conversationId));
    } catch (problem) {
      setBusy(false);
      setError(chatErrorMessage(problem));
    }
  }

  return (
    <>
      <BusyButton
        type="button"
        className="button-secondary"
        busy={busy}
        onClick={() => void start()}
      >
        {label}
      </BusyButton>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

/** The list could not be fetched (21). */
export function NotUpdated({
  error,
  retry,
}: {
  error: string;
  retry: () => void;
}) {
  return (
    <Notice tag="Ikke oppdatert" tone="warning" role="alert">
      <p>Vi fikk ikke hentet samtalene. {error}</p>
      <button type="button" className="button-secondary" onClick={retry}>
        Prøv igjen
      </button>
    </Notice>
  );
}

/** Samtaler: the conversations, and who the reader can start one with. */
export function ChatHome({
  friends,
  loans,
  invitation,
}: {
  friends: readonly ChatPerson[];
  loans: ChatLoans;
  invitation?: ChatInvitation;
}) {
  const { conversations, error, retry } = useConversations();

  // One private conversation per person (PS-COM-017): those already in
  // the list are not offered again.
  const talkingTo = new Set(
    (conversations ?? [])
      .filter((c) => c.kind === "private")
      .flatMap((c) => c.others.map((o) => o.userId)),
  );
  const newFriends = conversations
    ? friends.filter((f) => !talkingTo.has(f.userId))
    : [];

  // Opened to write to someone they already talk with: their conversation.
  const router = useRouter();
  const existing = invitation
    ? conversations?.find(
        (c) =>
          c.kind === "private" &&
          c.others.some((o) => o.userId === invitation.userId),
      )?.conversationId
    : undefined;
  useEffect(() => {
    if (existing) router.replace(chatConversationHref(existing));
  }, [existing, router]);
  const invited = invitation && {
    ...invitation,
    ...friends.find((f) => f.userId === invitation.userId),
  };

  return (
    <>
      {invited && conversations && !talkingTo.has(invited.userId) && (
        <section
          aria-labelledby="ny-samtale"
          className={`card ${styles.stack}`}
        >
          <h2 id="ny-samtale">Ny samtale</h2>
          <p>
            Vil du starte en privat samtale med{" "}
            {invited.realName ?? "den som kontaktet deg"}?
            {invited.context && " Å åpne samtalen svarer ikke på henvendelsen."}
          </p>
          <StartButton
            person={invited}
            context={invited.context}
            label="Start samtalen"
          />
        </section>
      )}

      <section aria-labelledby="samtaler">
        <h2 id="samtaler" className="visually-hidden">
          Dine samtaler
        </h2>
        {error && <NotUpdated error={error} retry={retry} />}
        {conversations === undefined && !error && (
          <p role="status">Henter samtaler …</p>
        )}
        {conversations?.length === 0 && (
          <EmptyState>
            <strong>Ingen samtaler ennå.</strong> Skriv til en venn herfra.
            Andre kan du skrive med når de har sendt deg en forespørsel eller
            spurt om en ting.
          </EmptyState>
        )}
        {conversations && conversations.length > 0 && (
          <ConversationRows conversations={conversations} loans={loans} />
        )}
      </section>

      {newFriends.length > 0 && (
        <section aria-labelledby="venner">
          <h2 id="venner" className={styles.sectionHeading}>
            Skriv til en venn
          </h2>
          <ul className={styles.list}>
            {newFriends.map((friend) => (
              <li key={friend.userId} className={styles.friend}>
                <span className="person-name" id={`venn-${friend.userId}`}>
                  <Picture people={[friend]} />
                  <span>
                    <strong>{nameOf([friend])}</strong>
                    <br />
                    <span className="quiet">Venn</span>
                  </span>
                </span>
                <div role="group" aria-labelledby={`venn-${friend.userId}`}>
                  <StartButton person={friend} label="Start samtale" />
                </div>
              </li>
            ))}
          </ul>
          <p className="help quiet">
            Venner du allerede har en samtale med, står i listen over.
          </p>
        </section>
      )}
    </>
  );
}
