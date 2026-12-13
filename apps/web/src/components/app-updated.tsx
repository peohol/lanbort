"use client";

import { useEffect, useSyncExternalStore } from "react";
import { announce } from "./announcer";
import { getJson } from "./api-client";
import { isOutdated, subscribeToUpdates } from "./app-updates";

/** Short, so it takes a single row above the app even on a phone. */
const updated = "Lånbort er oppdatert.";
const announced = `${updated} Last inn siden på nytt når det passer, så får du den nye versjonen.`;

/**
 * How long a tab may have been away before coming back asks the server,
 * without any data, which version it runs: a tab left open overnight
 * learns of a release before the user starts on something, not after.
 */
const checkAfterMs = 10 * 60_000;

/**
 * A release reaches an open tab only when the page is loaded again
 * (PS-NFR-004–006, UX-P21–22). Once the API answers from another version,
 * the tab says so calmly at the top of every page and offers to load the
 * page again, but never does it by itself. Loading it again is like any
 * other: what the user filled in is kept in the tab's drafts (`useDraft`),
 * and a form with something that cannot be kept asks first. Moving to
 * another page loads the new version anyway (Next.js does so when its
 * build differs).
 */
export function AppUpdated() {
  const outdated = useSyncExternalStore(
    subscribeToUpdates,
    isOutdated,
    () => false,
  );

  useEffect(() => {
    if (outdated) {
      announce(announced);
      return;
    }

    let checkedAt = Date.now();
    const check = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - checkedAt < checkAfterMs) return;
      checkedAt = Date.now();
      // The answer's version is all that matters (`api-client`).
      void getJson("/api/health");
    };

    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);

    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [outdated]);

  if (!outdated) return null;

  return (
    <p className="app-updated">
      <span>{updated}</span>
      <button
        className="button button-secondary"
        type="button"
        onClick={() => window.location.reload()}
      >
        Last inn på nytt
      </button>
    </p>
  );
}
