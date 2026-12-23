"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { whenIdle } from "@/lib/slice";

/** On the pages before the office: once the page is idle, download what the rest of the game needs (lib/preload.ts). */
export function useWarmUp() {
  const router = useRouter();
  useEffect(() => whenIdle(() => {
    void import("@/lib/preload").then(p => p.warmUpGame(href => router.prefetch(href)));
  }, 3000), [router]);
}
