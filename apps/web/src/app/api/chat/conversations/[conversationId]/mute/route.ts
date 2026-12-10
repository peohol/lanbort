import { muteChatConversation } from "@lanbort/domain";
import { userCommandRoute } from "@/server/http/command-route";

/** «Demp samtalen»: no notifications of its new messages (PS-COM-018). */
export const POST = userCommandRoute(muteChatConversation);
