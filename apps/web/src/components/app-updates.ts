import { appVersion } from "@/app-version";

/**
 * Whether this tab's code is older (or, after a rollback, newer) than the
 * app the server runs: learned from the version on the API's answers
 * (`appVersionHeader`), and kept until the page is loaded again. A release
 * reaches open tabs only when they load the page again, so meanwhile they
 * say so (`AppUpdated`) instead of failing in ways that make no sense.
 */
let outdated = false;
const listeners = new Set<() => void>();

/**
 * Notes the version an answer came from, and tells whether it is another
 * than this tab's. An answer without one (not from Lånbort's API, such as
 * the platform's page for a route that is gone) changes nothing, and is
 * taken as from another version once the tab knows it is out of date.
 */
export function noteServerVersion(version: string | null): boolean {
  if (version === null) return outdated;
  if (version === appVersion) return false;

  if (!outdated) {
    outdated = true;
    for (const listener of listeners) listener();
  }

  return true;
}

export const isOutdated = () => outdated;

export function subscribeToUpdates(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}
