"use client";

import { type ChatMessage, chatMessageCharacters } from "@lanbort/contracts";
import Link from "next/link";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { announce } from "@/components/announcer";
import { ErrorText } from "@/components/error-text";
import { useStack } from "@/components/navigation-stack";
import { PlaceBar } from "@/components/place-bar";
import { Icon } from "@/components/icon";
import { useScreenFrame } from "@/components/screen-frame";
import { type Draft, useDraft, useDraftState } from "@/components/use-draft";
import { chatAboutHref } from "@/navigation/chat";
import { loanHref, personHref } from "@/navigation/routes";
import styles from "./chat.module.css";
import { ConversationRows, loanOf, nameOf, Picture } from "./chat-home";
import { ChatIcon } from "./chat-icon";
import { LinkRow } from "./link-row";
import { type ChatLoan, type ChatLoans, cameFromFirst } from "./loans";
import { Notice } from "./notice";
import { dayHeading, messageTime, sameDay } from "./time";
import {
  conversationDraft,
  isAfter,
  type OutgoingMessage,
  useConversation,
} from "./use-conversation";
import { useConversations } from "./use-conversations";

const offlineText =
  "Du er uten nett. Nye meldinger kommer, og kan sendes, når du er på nett igjen.";

function subscribeOnline(changed: () => void) {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
}

const useOnline = () =>
  useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );

/**
 * Whether the end of the messages is in view, give or take a message: in
 * the frame the list scrolls on its own, otherwise the page does.
 */
const nearEnd = (list: HTMLElement | null) =>
  list && list.scrollHeight > list.clientHeight
    ? list.scrollTop + list.clientHeight >= list.scrollHeight - 160
    : window.innerHeight + window.scrollY >= document.body.scrollHeight - 160;

/**
 * Takes the reader to the newest message, wherever the list scrolls: to its
 * very end, so what stays in place at the bottom covers none of it.
 */
const toEnd = (list: HTMLElement | null) =>
  list && list.scrollHeight > list.clientHeight
    ? list.scrollTo({ top: list.scrollHeight })
    : window.scrollTo({ top: document.documentElement.scrollHeight });

/** «Lån mellom dere» (02): links to the loans, never an action here. */
function LoansBetween({ loans }: { loans: readonly ChatLoan[] }) {
  const shown = cameFromFirst(loans, useStack()?.entries ?? []);
  return (
    <section className={styles.loans} aria-labelledby="lan-mellom-dere">
      <h2 id="lan-mellom-dere">Lån mellom dere · {loans.length}</h2>
      <ul>
        {shown.map((loan) => (
          <LinkRow
            key={loan.id}
            href={loan.href}
            title={loan.title}
            detail={loan.status}
            picture={loan.picture}
          />
        ))}
      </ul>
      <p>Avtaler og bekreftelser gjør dere i lånet.</p>
    </section>
  );
}

/** One message from the server, or one the reader is sending. */
type Entry =
  | { kind: "sent"; message: ChatMessage }
  | { kind: "outgoing"; message: OutgoingMessage };

const entryKey = (entry: Entry) =>
  entry.kind === "sent" ? entry.message.messageId : entry.message.key;

function Messages({
  entries,
  divider,
  name,
  onRetry,
}: {
  entries: readonly Entry[];
  /** The first message that was new when the conversation was opened. */
  divider: string | null;
  name: string;
  onRetry: (key: string) => void;
}) {
  return (
    <ol className={styles.messages} aria-live="polite">
      {entries.map((entry, index) => {
        const sentAt = entry.kind === "sent" ? entry.message.sentAt : null;
        const previous = entries
          .slice(0, index)
          .findLast((each) => each.kind === "sent");
        const newDay =
          sentAt !== null &&
          (previous?.kind !== "sent" ||
            !sameDay(previous.message.sentAt, sentAt));
        const own = entry.kind === "outgoing" || entry.message.own;
        const waiting = entry.kind === "outgoing";
        const failed = waiting && entry.message.state === "failed";
        return (
          <li key={entryKey(entry)} className={styles.stack}>
            {newDay && sentAt && (
              <p className={styles.day}>{dayHeading(sentAt)}</p>
            )}
            {entry.kind === "sent" && entry.message.messageId === divider && (
              <p className={styles.newLine}>Ny melding</p>
            )}
            <div
              className={[
                styles.message,
                own && styles.own,
                waiting && styles.waiting,
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <span className="visually-hidden">
                {own ? "Du skrev:" : `${name} skrev:`}
              </span>
              <span className={styles.bubble}>{entry.message.text}</span>
              <span className={styles.meta}>
                {sentAt ? (
                  messageTime(sentAt)
                ) : failed ? (
                  <>
                    <Icon name="clock" />
                    Ikke sendt ·{" "}
                    <button
                      type="button"
                      className="button-quiet"
                      onClick={() => onRetry(entry.message.key)}
                    >
                      Prøv igjen
                    </button>
                  </>
                ) : (
                  "Sender …"
                )}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Composer({
  draft,
  limit,
  short,
  onSend,
}: {
  /** Where what is written is kept until it is sent (`useDraft`). */
  draft: Draft;
  /** The longest message the conversation takes. */
  limit: number;
  /** Only short messages here: the room left is shown as one writes. */
  short: boolean;
  onSend: (text: string) => void;
}) {
  const [text, setText] = useDraftState(draft, "text", "");
  const message = text.trim();
  const room = limit - message.length;
  const tooLong = room < 0;
  const blocked = !message || tooLong;

  function send(event?: FormEvent) {
    event?.preventDefault();
    if (blocked) return;
    setText("");
    onSend(message);
  }

  // A keyboard sends with Enter; a new line is Shift+Enter. On a touch
  // screen, the button sends and Enter is a new line.
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      matchMedia("(pointer: fine)").matches
    ) {
      event.preventDefault();
      send();
    }
  }

  return (
    <form className={styles.composer} onSubmit={send}>
      <label htmlFor="melding" className="visually-hidden">
        Ny melding
      </label>
      <textarea
        id="melding"
        name="melding"
        rows={1}
        maxLength={short ? undefined : limit}
        placeholder="Skriv en melding"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        aria-invalid={tooLong || undefined}
        aria-describedby={short ? "plass-igjen" : undefined}
      />
      <button
        type="submit"
        className={styles.send}
        aria-disabled={blocked || undefined}
        // The field keeps focus, so a phone's keyboard stays open.
        onMouseDown={(event) => event.preventDefault()}
      >
        <ChatIcon name="send" />
        <span className="visually-hidden">Send</span>
      </button>
      {short && (
        <p
          id="plass-igjen"
          className={`${styles.budget} ${tooLong ? styles.budgetOver : ""}`}
          role={tooLong ? "alert" : undefined}
        >
          <meter
            min={0}
            max={limit}
            value={Math.min(limit, message.length)}
            aria-hidden="true"
          />
          {tooLong
            ? "Meldingen er for lang. Her kan du bare sende korte meldinger om lånet."
            : `${room} tegn igjen`}
        </p>
      )}
    </form>
  );
}

function Conversation({ id, loans }: { id: string; loans: ChatLoans }) {
  const online = useOnline();
  const {
    info,
    messages,
    older,
    loadOlder,
    outgoing,
    send,
    retry,
    markRead,
    error,
  } = useConversation(id);
  const draft = useDraft(conversationDraft(id));
  const [divider, setDivider] = useState<string | null>();
  const [jump, setJump] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useScreenFrame(list);
  const shown = useRef(0);
  // Whether the reader was at the newest message before more came.
  const atEnd = useRef(true);
  const last = useRef<string | undefined>(undefined);
  // The height of the list before older messages came, to keep the reader
  // where they were.
  const before = useRef<number | null>(null);

  // Where the new messages began when the page opened; it stays there until
  // the conversation is left (PS-COM-004: for the reader only).
  if (divider === undefined && info && messages) {
    const from = info.readPosition;
    setDivider(
      messages.find((m) => !m.own && isAfter(m.position, from))?.messageId ??
        null,
    );
  }

  const entries = useMemo<Entry[]>(
    () => [
      ...(messages ?? []).map((message) => ({
        kind: "sent" as const,
        message,
      })),
      ...outgoing.map((message) => ({ kind: "outgoing" as const, message })),
    ],
    [messages, outgoing],
  );

  // Read up to the newest message once the reader has it in view: on every
  // device of theirs (PS-COM-018).
  const readToEnd = useCallback(() => {
    if (document.visibilityState === "visible") markRead();
  }, [markRead]);

  // Opens at the newest message; new ones keep the reader there if they
  // were already, or offer the way down instead of moving them. A message
  // the reader just wrote takes them down; older messages loaded above
  // leave them where they were.
  useLayoutEffect(() => {
    if (!messages) return;
    const scroller = list.current;
    if (before.current !== null && scroller) {
      scroller.scrollTop += scroller.scrollHeight - before.current;
      before.current = null;
      return;
    }
    const count = entries.length;
    const newest = entries.at(-1);
    const key = newest && entryKey(newest);
    const wrote = newest?.kind === "outgoing" && key !== last.current;
    last.current = key;
    if (shown.current === 0 || wrote || atEnd.current) {
      toEnd(scroller);
      setJump(false);
      readToEnd();
    } else if (count > shown.current) {
      setJump(true);
    }
    shown.current = count;
  }, [messages, entries, readToEnd]);

  useEffect(() => {
    const scroller = list.current;
    const settle = () => {
      atEnd.current = nearEnd(scroller);
      if (atEnd.current) {
        setJump(false);
        readToEnd();
      }
    };
    // A reader at the end stays there when the list gets shorter, as when
    // a phone's keyboard opens.
    const resized = new ResizeObserver(() => {
      if (atEnd.current) toEnd(scroller);
    });
    if (scroller) resized.observe(scroller);
    window.addEventListener("scroll", settle, { passive: true });
    scroller?.addEventListener("scroll", settle, { passive: true });
    document.addEventListener("visibilitychange", settle);
    return () => {
      resized.disconnect();
      window.removeEventListener("scroll", settle);
      scroller?.removeEventListener("scroll", settle);
      document.removeEventListener("visibilitychange", settle);
    };
  }, [readToEnd]);

  async function write(text: string) {
    const sent = await send(text);
    announce(sent ? "Meldingen er sendt." : "Meldingen ble ikke sendt.");
  }

  function showOlder() {
    before.current = list.current?.scrollHeight ?? null;
    void loadOlder();
  }

  const others = info?.others ?? [];
  const name = nameOf(others) || "den du skriver med";
  const title = info ? name : "Samtale";
  // The page of the one the conversation is with (UX-IA-020), while they
  // may see it (`profileId`, as under «Om samtalen»).
  const [only, ...more] = others;
  const page =
    only?.profileId && more.length === 0 ? personHref(only.profileId) : null;
  const logistics = info?.kind === "loan_logistics";
  const loan = logistics ? loanOf(loans, info.loanId) : undefined;
  const between = !logistics && others[0] ? loans[others[0].userId] : undefined;

  return (
    <>
      <header className="page-header">
        <PlaceBar place={{ label: title, home: "conversations" }} />
      </header>

      {/* Only this part scrolls; who the conversation is with and the field
          to write in stay at its top and bottom while the messages go under
          them (`useScreenFrame`). */}
      <div ref={list} className={`frame-scroll ${styles.scroller}`}>
        <div className={`frame-top ${styles.head}`}>
          {/* The picture leads where the name does, so it is not a second
              stop for the keyboard. */}
          {page ? (
            <Link
              href={page}
              className={styles.headPicture}
              tabIndex={-1}
              aria-hidden
            >
              <Picture people={others} />
            </Link>
          ) : (
            <Picture people={others} />
          )}
          <div className={styles.headText}>
            <h1>
              {page ? (
                <Link href={page} className={styles.headName}>
                  {title}
                </Link>
              ) : (
                title
              )}
            </h1>
          </div>
          <Link
            href={chatAboutHref(id)}
            className={styles.moreLink}
            aria-label="Om samtalen"
          >
            <ChatIcon name="more" />
          </Link>
        </div>

        {between && between.length > 0 && <LoansBetween loans={between} />}

        {logistics && info && (
          <Notice tag="Bare for å avslutte lånet" icon="things">
            <p>
              Vanlig chat med {name} er stengt. Her kan dere bare avtale
              overlevering eller retur{loan ? ` av ${loan.title}` : ""}: tid,
              sted og hvordan. Korte meldinger, ingen bilder. Ingen av dere kan
              stenge den. Den lukkes når lånet er avsluttet.
            </p>
            {info.loanId && (
              <Link href={loanHref(info.loanId)} className="button-quiet">
                Gå til lånet
              </Link>
            )}
          </Notice>
        )}

        {info && !info.open && (
          <Notice
            tag={logistics ? "Lukket" : "Stengt"}
            icon="lock"
            role="status"
          >
            <p>
              {logistics
                ? "Samtalen om lånet er lukket. Dere kan ikke sende flere meldinger her."
                : "Samtalen er stengt. Ingen av dere kan sende nye meldinger her."}
            </p>
          </Notice>
        )}

        {!online && info?.open && (
          <div className={`${styles.notice} ${styles.noticeRow}`} role="status">
            <Icon name="offline" />
            <p>{offlineText}</p>
          </div>
        )}

        <section aria-labelledby="meldinger">
          <h2 id="meldinger" className="visually-hidden">
            Meldinger
          </h2>
          {messages === undefined && !error && (
            <p role="status">Henter meldinger …</p>
          )}
          {older && (
            <p className={styles.since}>
              <button
                type="button"
                className="button-quiet"
                onClick={showOlder}
              >
                Vis tidligere meldinger
              </button>
            </p>
          )}
          {messages && entries.length === 0 && (
            <p className="quiet">Ingen meldinger ennå.</p>
          )}
          {entries.length > 0 && (
            <Messages
              entries={entries}
              divider={divider ?? null}
              name={name}
              onRetry={retry}
            />
          )}
        </section>

        <div className={`frame-bottom bar-surface ${styles.foot}`}>
          {jump && (
            <button
              type="button"
              className={styles.jump}
              onClick={() => toEnd(list.current)}
            >
              Ny melding <ChatIcon name="down" />
            </button>
          )}
          {info?.open && (
            <Composer
              draft={draft}
              limit={chatMessageCharacters(info.kind)}
              short={logistics}
              onSend={(text) => void write(text)}
            />
          )}
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

/** The list beside the open conversation on a wider screen (UX-IA-001). */
const wide = "(min-width: 64rem)";

function subscribeWide(changed: () => void) {
  const query = matchMedia(wide);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

/** Whether the screen has room for the list beside the conversation. */
const useWide = () =>
  useSyncExternalStore(
    subscribeWide,
    () => matchMedia(wide).matches,
    () => false,
  );

/**
 * On a larger screen, the other conversations beside this one, to go
 * between them. With only this one there is nothing to go to, so the
 * conversation stands alone.
 */
function WideSplit({
  id,
  loans,
  conversation,
}: {
  id: string;
  loans: ChatLoans;
  conversation: ReactNode;
}) {
  const { conversations } = useConversations();

  return conversations && conversations.length > 1 ? (
    <div className={styles.split}>
      <nav className={styles.splitList} aria-label="Alle samtaler">
        <ConversationRows
          conversations={conversations}
          loans={loans}
          current={id}
        />
      </nav>
      <div className={styles.splitMain}>{conversation}</div>
    </div>
  ) : (
    conversation
  );
}

/** One conversation, read and written on any of the reader's devices. */
export function ConversationView({
  id,
  loans,
}: {
  id: string;
  loans: ChatLoans;
}) {
  // A conversation of its own for each id, so nothing of one is shown in
  // another.
  const conversation = <Conversation key={id} id={id} loans={loans} />;
  // On a phone the conversation is the page, and its first row shares the
  // bar at the top.
  return useWide() ? (
    <WideSplit id={id} loans={loans} conversation={conversation} />
  ) : (
    conversation
  );
}
