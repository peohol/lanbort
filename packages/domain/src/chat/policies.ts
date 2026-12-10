import {
  allow,
  definePolicy,
  deny,
  type ResourceRule,
} from "../authorization/policy";
import {
  requireActiveAccount,
  requireMinimumAccess,
} from "../authorization/rules";

/**
 * Private chat (ADR-0012 §2): a conversation exists only for its
 * participants. Everyone else, administrators and platform stewards
 * included, gets the same answer as for no conversation at all. Messages
 * are accepted only while the conversation is open.
 */

/** A conversation as the caller relates to it. */
export interface ChatConversationResource {
  readonly participant: boolean;
  /** Messages are accepted: no block, every participant active. */
  readonly open: boolean;
}

/** The person a new conversation is with (PS-COM-006). */
export interface ChatStartResource {
  /** Registered, active, and no block in either direction. */
  readonly reachable: boolean;
  readonly friends: boolean;
  /** The caller received the structured contact from them. */
  readonly invitedByContext: boolean;
}

/** A loan logistics channel's conversation, as the caller relates to it. */
export interface LoanLogisticsChatResource {
  /** One of the two people the channel joins. */
  readonly party: boolean;
  /** The channel is open, or it has a conversation already. */
  readonly startable: boolean;
}

/** Anyone but the participants gets the same answer as for nothing. */
const participant: ResourceRule<ChatConversationResource, void> = ({
  resource,
}) => (resource.participant ? allow : deny("not_found"));

/** A block or an inactive participant closes ordinary chat (PS-USR-006). */
const openConversation: ResourceRule<ChatConversationResource, void> = ({
  resource,
}) => (resource.open ? allow : deny("forbidden"));

/**
 * A blocked, missing or inactive person looks like no one (PS-USR-006).
 * Friends may start a conversation; anyone else only from a structured
 * contact the caller received from them (PS-COM-006, PS-USR-005).
 */
const reachablePerson: ResourceRule<ChatStartResource, void> = ({
  resource,
}) => (resource.reachable ? allow : deny("not_found"));

const legitimateContact: ResourceRule<ChatStartResource, void> = ({
  resource,
}) =>
  resource.friends || resource.invitedByContext ? allow : deny("forbidden");

export const startChatConversationPolicy = definePolicy<
  ChatStartResource,
  void
>({
  action: "chat.start_conversation",
  actor: [requireActiveAccount],
  resource: [reachablePerson, legitimateContact],
});

/** Whether the caller can write to someone: about their own conversations. */
export const readChatContactPolicy = definePolicy<unknown, void>({
  action: "chat.read_contact",
  actor: [requireMinimumAccess],
});

/**
 * WP-44 (PS-COM-007): either of a loan logistics channel's two people starts
 * its conversation while the channel is open; anyone else gets the same
 * answer as for no channel. Once started, asking again gives it back, also
 * after the channel closed. A block is what the channel is for, so it does
 * not count here.
 */
export const startLoanLogisticsChatPolicy = definePolicy<
  LoanLogisticsChatResource,
  void
>({
  action: "chat.start_loan_logistics",
  actor: [requireActiveAccount],
  resource: [
    ({ resource }) => (resource.party ? allow : deny("not_found")),
    ({ resource }) => (resource.startable ? allow : deny("forbidden")),
  ],
});

/**
 * Reading one's conversations and their messages, and one's own choices
 * about them: also after deactivation, and also once a conversation closed.
 */
const conversationReadPolicy = (action: string) =>
  definePolicy<ChatConversationResource, void>({
    action,
    actor: [requireMinimumAccess],
    resource: [participant],
  });

export const readChatConversationPolicy = conversationReadPolicy(
  "chat.read_conversation",
);
export const readChatHistoryPolicy =
  conversationReadPolicy("chat.read_history");
export const hideChatConversationPolicy = conversationReadPolicy(
  "chat.hide_conversation",
);
export const muteChatConversationPolicy = conversationReadPolicy(
  "chat.mute_conversation",
);
export const markChatConversationReadPolicy =
  conversationReadPolicy("chat.mark_read");

/** The caller's own list; each entry is theirs by construction. */
export const listChatConversationsPolicy = definePolicy<unknown, void>({
  action: "chat.list_conversations",
  actor: [requireMinimumAccess],
});

/** Writing: an active participant, in an open conversation. */
export const sendChatMessagePolicy = definePolicy<
  ChatConversationResource,
  void
>({
  action: "chat.send_message",
  actor: [requireActiveAccount],
  resource: [participant, openConversation],
});

export const chatPolicies = [
  startChatConversationPolicy,
  readChatContactPolicy,
  startLoanLogisticsChatPolicy,
  readChatConversationPolicy,
  readChatHistoryPolicy,
  hideChatConversationPolicy,
  muteChatConversationPolicy,
  markChatConversationReadPolicy,
  listChatConversationsPolicy,
  sendChatMessagePolicy,
];
