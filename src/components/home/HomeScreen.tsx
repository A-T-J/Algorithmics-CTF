"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import KeyBar from "@/components/crt/KeyBar";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import { useStandby } from "@/components/useStandby";
import { useWarmUp } from "@/components/useWarmUp";
import { clearPlayer, usePlayer } from "@/lib/storage";

const DOORS = [
  { tag: "Join", text: "Enter the code your teacher gives you.", href: "/join" },
  { tag: "Host", text: "Make a code and run an event for your class.", href: "/host" },
] as const;

// one-off sizes from the mockup (dev/home/02-split.html), inline so they never miss the CSS build
const SPLIT: CSSProperties = { gridTemplateColumns: "1fr 2px 1fr" };
const HALF: CSSProperties = {
  display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "flex-start",
  padding: "0 6vw 8vh", textAlign: "left", cursor: "pointer", outline: "none",
};

/** The first screen, two big doors: join an event (students) or host one (teachers). Hover or arrows pick, Enter or click opens. */
export default function HomeScreen() {
  const router = useRouter();
  useWarmUp();                                     // the rest of the game downloads while they choose
  useStandby();                                    // and the office for /play builds, hidden
  const player = usePlayer();
  const [selected, setSelected] = useState(0);
  const doors = useRef<(HTMLButtonElement | null)[]>([]);
  const latest = useRef(selected);
  useEffect(() => { latest.current = selected; });

  const pick = (i: number) => { setSelected(i); doors.current[i]?.focus(); };

  useEffect(() => {
    doors.current[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === "arrowleft" || key === "j") pick(0);
      else if (key === "arrowright" || key === "h") pick(1);
      else if (key === "enter") { e.preventDefault(); router.push(DOORS[latest.current].href); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [router]);

  return (
    <Screen>
      <TitleBar>home</TitleBar>
      <main className="grid min-h-0" style={SPLIT}>
        {DOORS.map((d, i) => (
          <Door key={d.tag} door={d} selected={selected === i} first={i === 0}
                ref={el => { doors.current[i] = el; }}
                onSelect={() => pick(i)} onOpen={() => router.push(d.href)} />
        ))}
      </main>
      <KeyBar keys={[
        { key: "Enter", label: "Choose" },
        { key: "Left/Right", label: "Move" },
        ...(player ? [{ key: "Escape", label: "Sign out", onPress: clearPlayer }] : []),
      ]} />
    </Screen>
  );
}

function Door({ door, selected, first, ref, onSelect, onOpen }: {
  door: (typeof DOORS)[number]; selected: boolean; first: boolean;
  ref: (el: HTMLButtonElement | null) => void; onSelect: () => void; onOpen: () => void;
}) {
  const button = (
    <button ref={ref} type="button" aria-current={selected || undefined}
            onMouseEnter={onSelect} onFocus={onSelect} onClick={onOpen}
            className={selected ? "inverse" : undefined}
            style={HALF}>
      <span className="text-display">{door.tag}</span>
      <span>{door.text}</span>
    </button>
  );
  // the 2px rule between the halves
  return first ? <>{button}<div className="bg-ph-faint" /></> : button;
}
