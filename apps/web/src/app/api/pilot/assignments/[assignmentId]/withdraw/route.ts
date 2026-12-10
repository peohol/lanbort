import { withdrawPilotTask } from "@lanbort/domain";
import { pilotOnly } from "@/server/http/feature-gate";
import { userPathCommandRoute } from "@/server/http/command-route";

/** The lead takes a task back. */
export const POST = pilotOnly(userPathCommandRoute(withdrawPilotTask));
