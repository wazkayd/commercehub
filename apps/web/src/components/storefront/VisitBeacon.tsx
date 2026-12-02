"use client";

import { useEffect } from "react";

const FLAG = "ch_visit_counted";

/**
 * Tells the store that a visit happened: once per browser session, so that the merchant's
 * conversion rate has something to divide by. It sends no data at all. The flag lives in
 * sessionStorage, which is not a cookie, is never sent to the server and ends with the tab.
 */
export function VisitBeacon() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem(FLAG)) return;
      sessionStorage.setItem(FLAG, "1");
    } catch {
      // Storage is unavailable (private mode, blocked): count nothing rather than every page.
      return;
    }
    // Deliberately not awaited and not reported: counting must never affect the page.
    void fetch("/api/visits", { method: "POST", keepalive: true }).catch(() => undefined);
  }, []);

  return null;
}
