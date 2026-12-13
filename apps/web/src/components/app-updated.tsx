"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
 * What a page that has been filled in says before it is loaded again:
 * what is only on the page is not kept through that.
 */
const willBeLost =
  "Det du har fylt ut på denne siden, blir borte når siden lastes inn på nytt.";

/**
 * A release reaches an open tab only when the page is loaded again
 * (PS-NFR-004–006, UX-P21–22). Once the API answers from another version,
 * the tab says so calmly at the top of every page and offers to load the
 * page again, but never does it by itself, so nothing on the page is lost
 * meanwhile. Where the user has filled in something on the page, the offer
 * says first that it would be lost and asks again. Moving to another page
 * loads the new version anyway (Next.js does so when its build differs).
 */
export function AppUpdated() {
  const outdated = useSyncExternalStore(
    subscribeToUpdates,
    isOutdated,
    () => false,
  );
  const edited = useRef(false);
  const pathname = usePathname();
  // Asked on this page only.
  const [askedOn, setAskedOn] = useState<string | null>(null);
  const asking = askedOn === pathname;

  // Anything typed or chosen in a field counts, until the next page.
  useEffect(() => {
    edited.current = false;
    const mark = () => {
      edited.current = true;
    };

    document.addEventListener("input", mark, true);
    return () => document.removeEventListener("input", mark, true);
  }, [pathname]);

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

  function reload() {
    if (edited.current && !asking) {
      setAskedOn(pathname);
      announce(willBeLost);
      return;
    }

    window.location.reload();
  }

  return (
    <p className="app-updated">
      <span>{asking ? willBeLost : updated}</span>
      <button
        className="button button-secondary"
        type="button"
        onClick={reload}
      >
        {asking ? "Last inn likevel" : "Last inn på nytt"}
      </button>
      {asking ? (
        <button
          className="button button-quiet"
          type="button"
          onClick={() => setAskedOn(null)}
        >
          Ikke nå
        </button>
      ) : null}
    </p>
  );
}
