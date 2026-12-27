"use client";

import { useEffect } from "react";
import { whenIdle } from "@/lib/slice";

/**
 * On the pages a student passes on the way to /play (home, join, crew): once the page is idle, build
 * the office with the prologue's people and the rooms behind it, in a hidden layer (lib/office/standby.ts).
 * It is built once: each page picks up what the page before started. Leaving for anywhere else
 * (/host, a teacher) lets it go 30 s later.
 */
export function useStandby() {
  useEffect(() => {
    let cancelled = false, started = false;
    const cancelIdle = whenIdle(() => {
      started = true;
      import("@/lib/office/standby")
        .then(({ prepareOffice }) => { if (!cancelled) return prepareOffice(); })
        .catch(() => {});                          // thrown away, or failed: /play builds its own
    }, 1500);
    return () => {
      cancelled = true;
      cancelIdle();
      if (!started) return;
      void import("@/lib/office/standby").then(m => m.releaseOffice());
    };
  }, []);
}
