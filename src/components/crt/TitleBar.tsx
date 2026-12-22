"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePlayer } from "@/lib/storage";

/** The inverse title bar on top of every screen: the game, where you are (children), who is signed in. */
export default function TitleBar({ children }: { children?: ReactNode }) {
  const player = usePlayer();
  return (
    <header className="inverse flex items-center justify-between px-[1ch] whitespace-pre">
      <h1 className="font-normal">
        <b className="font-normal tracking-[0.2ch]">ALGO HEIST</b>
        {children && <>   {children}</>}
      </h1>
      {player
        ? <span>{player.name}{player.team && `  ·  ${player.team}`}</span>
        : <Link href="/" className="underline-offset-2 hover:underline">sign in</Link>}
    </header>
  );
}
