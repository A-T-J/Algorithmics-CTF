"use client";

import { useEffect } from "react";
import { whenIdle } from "@/lib/slice";

/**
 * On the pages a student passes on the way to /play (home, join, crew): once the page is idle, build
 * the office with the prologue's people, then the cameras, in a hidden layer (lib/office/standby.ts, lib/game/standby.ts).
 * They are built once: each page picks up what the page before started. Leaving for anywhere else
 * (/host, a teacher) lets it go 30 s later.
 */
export function useStandby() {
  useEffect(() => {
    let cancelled = false, started = false;
    // the cameras after the office, so they don't compete
    const cancelIdle = whenIdle(() => {
      started = true;
      import("@/lib/office/standby")
        .then(({ prepareOffice }) => { if (!cancelled) return prepareOffice(); })
        .then(() => import("@/lib/game/standby"))
        .then(({ prepareMonitor }) => { if (!cancelled) return prepareMonitor(); })
        .catch(() => {});                          // thrown away, or failed: /play builds its own
    }, 1500);
    return () => {
      cancelled = true;
      cancelIdle();
      if (!started) return;
      void import("@/lib/office/standby").then(m => m.releaseOffice());
      void import("@/lib/game/standby").then(m => m.releaseMonitor());
    };
  }, []);
}
