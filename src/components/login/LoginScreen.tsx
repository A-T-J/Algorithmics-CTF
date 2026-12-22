"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { OfficeHandle, OfficeMode } from "@/lib/office/engine";
import type { ExploreMode } from "@/lib/office/explore";
import { savePlayer } from "@/lib/storage";
import AdamChat from "./AdamChat";
import FreecamHud from "./FreecamHud";
import SignInCard, { type SignInDetails } from "./SignInCard";

/**
 * The first screen: Artificialslop's office in 3D with the sign-in card on top.
 * three.js is loaded on demand after the page shows, so the card appears instantly.
 * With `explore`, the sign-in UI is parked and you walk around the office instead (controls in FreecamHud).
 */
export default function LoginScreen({ explore = false }: { explore?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const office = useRef<OfficeHandle | null>(null);
  const pending = useRef<string | null>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const [mode, setMode] = useState<OfficeMode>("office");
  const [moving, setMoving] = useState<ExploreMode>("walk");
  const router = useRouter();

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false, shownAt = 0;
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
        explore,
        onExplore: s => {
          const el = readout.current, now = performance.now();
          if (!el || now - shownAt < 100) return;
          shownAt = now;
          setMoving(s.mode);                       // the same value again does not re-render
          const p = s.position, deg = Math.round((((-s.yaw * 180) / Math.PI) % 360 + 360) % 360);
          el.textContent = `x ${p.x.toFixed(2)}  y ${p.y.toFixed(2)}  z ${p.z.toFixed(2)} · facing ${deg}° · ${s.speed.toFixed(1)} m/s`;
        },
      });
      if (pending.current) office.current.signIn(pending.current);   // signed in before the 3D was ready
    });
    return () => {
      cancelled = true;
      office.current?.dispose();
      office.current = null;
    };
  }, [explore]);

  // on his screen: Enter starts the heist, Esc goes back to the office
  useEffect(() => {
    if (mode === "office") return;
    router.prefetch("/home");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); office.current?.signOut(); }
      else if (e.key === "Enter" && mode === "desk") { e.preventDefault(); router.push("/home"); }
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
      {explore ? <FreecamHud mode={moving} readout={readout} /> : <>
        <SignInCard hidden={mode !== "office"} onSignIn={signIn} />
        <AdamChat hidden={mode !== "office"} />
      </>}
    </div>
  );
}
