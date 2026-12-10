import { readChatHistory, sendChatMessage } from "@lanbort/domain";
import { userCommandRoute, userQueryRoute } from "@/server/http/command-route";

/**
 * A page of the conversation's messages, newest first or around a position
 * (`?before=` / `?after=`), for its participants on any of their devices.
 */
export const GET = userQueryRoute(readChatHistory);

/** A message in the conversation (ADR-0012). */
export const POST = userCommandRoute(sendChatMessage);
