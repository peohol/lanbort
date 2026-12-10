import { type Actor, anonymousActor } from "../actor";
import type { Policy } from "../authorization/policy";
import { type PolicyCase, policyMatrix } from "../authorization/policy-matrix";
import type { DenialReason } from "../errors";
import { testUserActor } from "../testing/actors";
import {
  type ChatConversationResource,
  type ChatStartResource,
  hideChatConversationPolicy,
  type LoanLogisticsChatResource,
  listChatConversationsPolicy,
  markChatConversationReadPolicy,
  muteChatConversationPolicy,
  readChatContactPolicy,
  readChatConversationPolicy,
  readChatHistoryPolicy,
  sendChatMessagePolicy,
  startChatConversationPolicy,
  startLoanLogisticsChatPolicy,
} from "./policies";

const user = testUserActor();
const deactivated = testUserActor({ accountStatus: "deactivated" });
const pending = testUserActor({ accountStatus: "pending_registration" });

function cases<R>(
  policy: Policy<R, void>,
  list: [string, Actor, R, "allow" | DenialReason][],
) {
  return policyMatrix(
    policy,
    list.map(([name, actor, resource, expected]): PolicyCase<R, void> => ({
      name,
      actor,
      resource,
      context: undefined,
      expected,
    })),
  );
}

const conversation = (
  overrides: Partial<ChatConversationResource> = {},
): ChatConversationResource => ({
  participant: true,
  open: true,
  ...overrides,
});
const person = (overrides: Partial<ChatStartResource> = {}) => ({
  reachable: true,
  friends: false,
  invitedByContext: false,
  ...overrides,
});

/** The caller's own list or contacts, with no resource of their own. */
const accountAction = <R>(policy: Policy<R, void>) =>
  cases<R>(policy, [
    ["an active account", user, undefined as R, "allow"],
    ["a deactivated account", deactivated, undefined as R, "allow"],
    [
      "an unfinished registration",
      pending,
      undefined as R,
      "registration_required",
    ],
    ["anonymous caller", anonymousActor, undefined as R, "unauthenticated"],
  ]);

const readConversation = (policy: Policy<ChatConversationResource, void>) =>
  cases(policy, [
    ["a participant", user, conversation(), "allow"],
    ["a closed one", user, conversation({ open: false }), "allow"],
    [
      "anyone else, administrators and stewards included",
      user,
      conversation({ participant: false }),
      "not_found",
    ],
    ["a deactivated participant", deactivated, conversation(), "allow"],
    ["anonymous caller", anonymousActor, conversation(), "unauthenticated"],
  ]);

export const chatMatrices = [
  cases(startChatConversationPolicy, [
    ["a friend", user, person({ friends: true }), "allow"],
    [
      "someone whose request or question the caller received",
      user,
      person({ invitedByContext: true }),
      "allow",
    ],
    ["a stranger without a context", user, person(), "forbidden"],
    [
      "someone blocked either way, gone or missing",
      user,
      person({ reachable: false, friends: true }),
      "not_found",
    ],
    [
      "a deactivated account",
      deactivated,
      person({ friends: true }),
      "account_inactive",
    ],
    [
      "anonymous caller",
      anonymousActor,
      person({ friends: true }),
      "unauthenticated",
    ],
  ]),
  accountAction(readChatContactPolicy),
  cases<LoanLogisticsChatResource>(startLoanLogisticsChatPolicy, [
    [
      "a party of an open channel",
      user,
      { party: true, startable: true },
      "allow",
    ],
    [
      "a party of a closed channel without a conversation",
      user,
      { party: true, startable: false },
      "forbidden",
    ],
    [
      "someone else, or no channel",
      user,
      { party: false, startable: true },
      "not_found",
    ],
    [
      "a deactivated party",
      deactivated,
      { party: true, startable: true },
      "account_inactive",
    ],
    [
      "anonymous caller",
      anonymousActor,
      { party: true, startable: true },
      "unauthenticated",
    ],
  ]),
  readConversation(readChatConversationPolicy),
  readConversation(readChatHistoryPolicy),
  readConversation(hideChatConversationPolicy),
  readConversation(muteChatConversationPolicy),
  readConversation(markChatConversationReadPolicy),
  accountAction(listChatConversationsPolicy),
  cases(sendChatMessagePolicy, [
    ["a participant", user, conversation(), "allow"],
    [
      "anyone else",
      user,
      conversation({ participant: false, open: false }),
      "not_found",
    ],
    ["a closed conversation", user, conversation({ open: false }), "forbidden"],
    [
      "a deactivated participant",
      deactivated,
      conversation(),
      "account_inactive",
    ],
    ["anonymous caller", anonymousActor, conversation(), "unauthenticated"],
  ]),
];
