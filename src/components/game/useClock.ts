import { useEffect, useState } from "react";

const two = (n: number) => String(n).padStart(2, "0");

/** The time left until `endsAt` (on performance.now()'s clock), like "38:05" or "1:02:40"; null without one. */
export function useClock(endsAt: number | null): { text: string; over: boolean } | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (endsAt === null) return;
    const tick = () => setNow(performance.now());
    const first = setTimeout(tick, 0), t = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [endsAt]);
  if (endsAt === null || now === null) return null;
  const s = Math.max(0, Math.ceil((endsAt - now) / 1000)), h = Math.floor(s / 3600);
  return { text: `${h ? `${h}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}`, over: s === 0 };
}
