import { markChatConversationRead } from "@lanbort/domain";
import { userCommandRoute } from "@/server/http/command-route";

/**
 * Read up to a message, on every device of the caller's, and the
 * conversation's notification of new messages with it (PS-COM-018).
 */
export const POST = userCommandRoute(markChatConversationRead);
