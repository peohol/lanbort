import { signOutDevice } from "@lanbort/domain";
import { userCommandRoute } from "@/server/http/command-route";

/** Signs one of the user's own devices out (Mine enheter, ADR-0012 §9). */
export const POST = userCommandRoute(signOutDevice);
