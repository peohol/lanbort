import { z } from "zod";
import { defineEvent } from "../events/catalog";

/**
 * Chat events carry ids and codes only, never anything said (ADR-0012 §6).
 * Sending a message is not an event at all.
 */

/**
 * A conversation was started, and on what grounds: a private one from a
 * friendship or a structured contact (PS-COM-006), or a loan logistics
 * channel's own (WP-44, PS-COM-007).
 */
export const chatConversationStarted = defineEvent({
  type: "chat.conversation_started",
  version: 1,
  kind: "domain",
  resourceType: "chat_conversation",
  payload: z.strictObject({
    openedVia: z.enum([
      "friendship",
      "loan_request",
      "object_question",
      "loan_logistics",
    ]),
  }),
});
