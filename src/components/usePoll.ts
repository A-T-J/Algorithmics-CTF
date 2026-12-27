import { useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/api";

/**
 * Asks the server for something now and every `every` ms after, while `key` is not null. A failed ask keeps what
 * was there before, so a lost connection doesn't empty the screen.
 */
export function usePoll<T>(key: string | null, ask: (key: string) => Promise<T>, every: number) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null } | null>(null);
  const latest = useRef(ask);
  useEffect(() => { latest.current = ask; });

  useEffect(() => {
    if (key === null) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function run(key: string) {
      try {
        const data = await latest.current(key);
        if (!stopped) setState({ key, data, error: null });
      } catch (e) {
        if (!stopped) setState(s => ({ key, data: s?.key === key ? s.data : null, error: errorText(e) }));
      }
      if (!stopped) timer = setTimeout(run, every, key);
    }
    void run(key);
    return () => { stopped = true; clearTimeout(timer); };
  }, [key, every]);

  return state && state.key === key ? state : { data: null, error: null };
}
