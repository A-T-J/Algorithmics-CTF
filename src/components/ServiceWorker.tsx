"use client";

import { useEffect } from "react";

/**
 * Registers public/sw.js in production builds: it keeps the game on the laptop for later visits and
 * for starting offline. Browsers only allow service workers on HTTPS (Vercel) and localhost; anywhere
 * else the long-lived HTTP cache (next.config.ts) still applies. In development any worker left by a
 * production run is removed, so it can't serve stale files to `next dev`.
 */
export default function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") {
      void navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => void r.unregister()));
      void caches?.keys().then(ks => ks.filter(k => k.startsWith("algoheist-")).forEach(k => void caches.delete(k)));
      return;
    }
    if (!isSecureContext) return;
    // after the page has loaded, so it doesn't compete with it
    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(() => navigator.serviceWorker.ready)
        .then(reg => {
          // the scripts and styles this page loaded before the worker existed: keep them too
          const urls = performance.getEntriesByType("resource").map(e => e.name).filter(u => u.includes("/_next/static/"));
          reg.active?.postMessage({ type: "keep", urls });
        })
        .catch(() => {});
    };
    if (document.readyState === "complete") register();
    else {
      addEventListener("load", register, { once: true });
      return () => removeEventListener("load", register);
    }
  }, []);
  return null;
}
