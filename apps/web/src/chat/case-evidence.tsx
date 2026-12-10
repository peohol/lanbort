"use client";

import {
  type ChatConversation,
  type ChatMessage,
  caseEntryBodySchema,
  privateMessageCopyLimit,
} from "@lanbort/contracts";
import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { BusyButton } from "@/components/busy-button";
import { ErrorText } from "@/components/error-text";
import { describedBy, Field } from "@/components/field";
import { useCommand } from "@/components/use-command";
import { caseHref } from "@/navigation/routes";
import { chatApi } from "./api";
import { chatErrorMessage } from "./messages";

const time = (iso: string) =>
  new Date(iso).toLocaleString("nb-NO", {
    dateStyle: "short",
    timeStyle: "short",
  });

const nameOf = (conversation: ChatConversation) =>
  conversation.others.map((o) => o.realName ?? "Ukjent navn").join(", ") ||
  "Samtale";

/**
 * WP-46 (PS-COM-013, ADR-0012 §4): the participant chooses messages in one
 * of their conversations, and the server puts a copy of just those in the
 * case with what they write. Nothing else of the conversation reaches it.
 */
export function CaseEvidence({
  caseId,
  title,
}: {
  caseId: string;
  title: string;
}) {
  const [conversations, setConversations] = useState<ChatConversation[]>();
  const [conversationId, setConversationId] = useState("");
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [older, setOlder] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [body, setBody] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const command = useCommand({
    path: `/api/cases/${caseId}/entries`,
    done: "Meldingene er sendt inn",
    after: () => caseHref(caseId),
  });

  useEffect(() => {
    chatApi
      .conversations()
      .then(({ conversations: list }) => setConversations(list))
      .catch((error: unknown) => setProblem(chatErrorMessage(error)));
  }, []);

  useEffect(() => {
    if (!conversationId) return;
    let current = true;
    chatApi.history(conversationId).then(
      (page) => {
        if (!current) return;
        setHistory(page.messages);
        setOlder(page.more);
      },
      (error: unknown) => current && setProblem(chatErrorMessage(error)),
    );
    return () => {
      current = false;
    };
  }, [conversationId]);

  async function showOlder() {
    const oldest = history[0]?.position;
    if (!oldest) return;
    try {
      const page = await chatApi.history(conversationId, { before: oldest });
      setHistory((current) => [...page.messages, ...current]);
      setOlder(page.more);
    } catch (error) {
      setProblem(chatErrorMessage(error));
    }
  }

  function toggle(id: string, on: boolean) {
    setChosen((before) => {
      const after = new Set(before);
      if (on) after.add(id);
      else after.delete(id);
      return after;
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (chosen.size === 0) {
      setProblem("Velg minst én melding å sende inn.");
      return;
    }
    if (chosen.size > privateMessageCopyLimit) {
      setProblem(
        `Du kan sende inn høyst ${privateMessageCopyLimit} meldinger om gangen.`,
      );
      return;
    }
    setProblem(null);
    const privateMessages = history
      .filter((entry) => chosen.has(entry.messageId))
      .map(({ messageId }) => ({ messageId }));
    void command.run({ body, privateMessages });
  }

  const others =
    conversations?.find((each) => each.conversationId === conversationId)
      ?.others ?? [];
  const sender = (entry: ChatMessage) =>
    entry.own
      ? "Deg"
      : (others.find((other) => other.userId === entry.senderUserId)
          ?.realName ?? "Ukjent avsender");

  return (
    <>
      <h1>Send inn meldinger</h1>
      <p className="link-row">
        <Link href={caseHref(caseId)}>Tilbake til {title}</Link>
      </p>
      <p>
        Velg meldinger fra en av samtalene dine. Saksbehandleren får en kopi av
        bare dem, sammen med innlegget ditt, og aldri resten av samtalen. Kopien
        blir en del av saken.
      </p>
      <form onSubmit={submit}>
        <Field id="samtale" label="Samtale">
          <select
            id="samtale"
            value={conversationId}
            onChange={(event) => {
              setChosen(new Set());
              setHistory([]);
              setOlder(false);
              setConversationId(event.target.value);
            }}
            required
          >
            <option value="">Velg en samtale</option>
            {(conversations ?? []).map((conversation) => (
              <option
                key={conversation.conversationId}
                value={conversation.conversationId}
              >
                {nameOf(conversation)}
              </option>
            ))}
          </select>
        </Field>
        {conversationId && (
          <fieldset>
            <legend>Meldinger</legend>
            {older && (
              <p>
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() => void showOlder()}
                >
                  Vis tidligere meldinger
                </button>
              </p>
            )}
            {history.length === 0 ? (
              <p className="quiet">Ingen meldinger i samtalen.</p>
            ) : (
              history.map((entry) => (
                <div key={entry.messageId} className="checkbox">
                  <input
                    type="checkbox"
                    id={`melding-${entry.messageId}`}
                    checked={chosen.has(entry.messageId)}
                    onChange={(event) =>
                      toggle(entry.messageId, event.target.checked)
                    }
                  />
                  <label htmlFor={`melding-${entry.messageId}`}>
                    {sender(entry)}, {time(entry.sentAt)}: {entry.text}
                  </label>
                </div>
              ))
            )}
          </fieldset>
        )}
        <Field
          id="innlegg"
          label="Innlegg"
          help="Si kort hva meldingene viser."
        >
          <textarea
            id="innlegg"
            rows={4}
            required
            maxLength={caseEntryBodySchema.maxLength ?? undefined}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            {...describedBy("innlegg", true)}
          />
        </Field>
        <div className="actions">
          <BusyButton type="submit" busy={command.pending}>
            {chosen.size === 1
              ? "Send inn 1 melding"
              : `Send inn ${chosen.size} meldinger`}
          </BusyButton>
        </div>
        <ErrorText>{problem ?? command.error}</ErrorText>
      </form>
    </>
  );
}
