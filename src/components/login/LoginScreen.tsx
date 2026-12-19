"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { OfficeHandle, OfficeMode } from "@/lib/office/engine";
import { savePlayer } from "@/lib/storage";
import AdamChat from "./AdamChat";
import SignInCard, { type SignInDetails } from "./SignInCard";

/**
 * The first screen: Artificialslop's office in 3D with the sign-in card on top.
 * three.js is loaded on demand after the page shows, so the card appears instantly.
 */
export default function LoginScreen() {
  const host = useRef<HTMLDivElement>(null);
  const office = useRef<OfficeHandle | null>(null);
  const pending = useRef<string | null>(null);
  const [mode, setMode] = useState<OfficeMode>("office");
  const router = useRouter();

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    const css = getComputedStyle(document.documentElement);
    const family = (name: string) => css.getPropertyValue(name).trim() || "monospace";
    const fonts = { sans: family("--font-inter"), mono: family("--font-vt323"), marker: family("--font-marker"), hand: family("--font-hand") };
    // text is painted into textures, so these fonts must be in before the office is built
    const painted = Promise.all([`800 40px ${fonts.sans}`, `40px ${fonts.marker}`, `40px ${fonts.hand}`].map(f => document.fonts.load(f).catch(() => [])));
    Promise.all([import("@/lib/office/engine"), painted]).then(([{ createOffice }]) => {
      if (cancelled) return;
      office.current = createOffice(el, {
        fonts,
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
        onMode: setMode,
      });
      if (pending.current) office.current.signIn(pending.current);   // signed in before the 3D was ready
    });
    return () => {
      cancelled = true;
      office.current?.dispose();
      office.current = null;
    };
  }, []);

  // on his screen: Enter starts the heist, Esc goes back to the office
  useEffect(() => {
    if (mode === "office") return;
    router.prefetch("/play");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); office.current?.signOut(); }
      else if (e.key === "Enter" && mode === "desk") { e.preventDefault(); router.push("/play"); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [mode, router]);

  function signIn(details: SignInDetails) {
    // TODO: register the player with the event once there is a backend
    savePlayer({ name: details.name, team: details.team, event: details.event.code });
    if (office.current) office.current.signIn(details.name);
    else pending.current = details.name;
  }

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      <SignInCard hidden={mode !== "office"} onSignIn={signIn} />
      <AdamChat hidden={mode !== "office"} />
    </div>
  );
}
