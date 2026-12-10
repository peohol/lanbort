import type { ChatContext } from "@lanbort/contracts";
import { accountHref } from "./areas";

/** The pages of private chat (WP-43, ADR-0012). */
export const chatHref = "/samtaler";
/** «Mine enheter» belongs to the account, not to Samtaler. */
export const chatDevicesHref = `${accountHref}/enheter`;
export const chatConversationHref = (conversationId: string) =>
  `${chatHref}/${conversationId}`;
/**
 * Samtaler opened to write to someone (PS-COM-017): their conversation if
 * there is one, or else the offer to start it where the server allows it.
 */
export const chatWithHref = (userId: string, context?: ChatContext) =>
  `${chatHref}?${new URLSearchParams({
    med: userId,
    ...(context?.kind === "loan_request" && { foresporsel: context.requestId }),
    ...(context?.kind === "object_question" && {
      sporsmal: context.questionId,
    }),
  })}`;
/** «Om samtalen»: the loans and the personal choices. */
export const chatAboutHref = (conversationId: string) =>
  `${chatConversationHref(conversationId)}/om`;

/** Where Mine enheter was, under Samtaler: old links still lead there. */
export const movedChatPages = [
  { from: `${chatHref}/enheter`, to: chatDevicesHref },
];
