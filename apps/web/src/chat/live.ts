"use client";

import { useEffect, useRef } from "react";

/** How often an open chat page asks for what is new (no push, OD-0004). */
export const chatRefreshMs = 15_000;

/**
 * Calls `refresh` while the page is shown: every `chatRefreshMs`, and at
 * once when the page is shown again or the device is back on the net.
 * Nothing is asked for while the page is hidden.
 */
export function useLiveRefresh(refresh: () => void) {
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  });

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    const interval = setInterval(tick, chatRefreshMs);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("online", tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("online", tick);
    };
  }, []);
}
