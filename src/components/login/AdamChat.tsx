"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Artificialslop's "AI" assistant, bottom right like on every company site. It types like a
 * person (because it is one, as the players find out in the vault) and it is always busy.
 */
export default function AdamChat({ hidden }: { hidden: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const busy = useRef(4381);
  const reply = useRef<ReturnType<typeof setTimeout>>(undefined);

  function say(message: string, delay: number) {
    setTyping(true);
    clearTimeout(reply.current);
    reply.current = setTimeout(() => { setTyping(false); setText(message); }, delay);
  }

  useEffect(() => {
    const t = setTimeout(() => say("Hi! Need help signing in?", 1100), 2000);
    return () => { clearTimeout(t); clearTimeout(reply.current); };
  }, []);

  function ask() {
    busy.current += 1 + Math.floor(Math.random() * 40);
    say(`ADAM is answering ${busy.current.toLocaleString("en-US")} other messages. Please wait.`, 1500);
  }

  const shown = typing || text !== null;
  return (
    <div
      data-keep-focus
      inert={hidden}
      className={`fixed right-[26px] bottom-[26px] flex items-end gap-3 transition-opacity duration-300 ${hidden ? "pointer-events-none opacity-0" : ""}`}
    >
      <div
        className={`max-w-[250px] rounded-[12px_12px_4px_12px] bg-white px-3.5 py-[11px] text-sm text-ink shadow-[0_8px_28px_rgba(16,32,61,.28)] transition-[opacity,translate] duration-300 ${shown ? "" : "translate-y-2 opacity-0"}`}
      >
        <b className="mb-0.5 block text-xs text-corp">ADAM · AI assistant</b>
        {typing ? (
          <span className="flex h-5 items-center gap-1" aria-label="ADAM is typing">
            {[0, 0.15, 0.3].map(d => (
              <span key={d} className="size-1.5 rounded-full bg-muted motion-safe:animate-typing" style={{ animationDelay: `${d}s` }} />
            ))}
          </span>
        ) : (
          <p aria-live="polite">{text}</p>
        )}
      </div>
      <button
        type="button"
        onClick={ask}
        aria-label="Chat with ADAM"
        className="grid size-14 flex-none cursor-pointer place-items-center rounded-full bg-navy shadow-[0_8px_24px_rgba(16,32,61,.35)] hover:bg-[#182d52] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-corp/45"
      >
        {/* the sparkle every AI product puts on its button */}
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[26px]">
          <path fill="#fff" d="M10 3.5c.5 4.4 2.6 6.5 7 7-4.4.5-6.5 2.6-7 7-.5-4.4-2.6-6.5-7-7 4.4-.5 6.5-2.6 7-7Z" />
          <path fill="#5fb3ff" d="M18 2.5c.25 1.9 1.1 2.75 3 3-1.9.25-2.75 1.1-3 3-.25-1.9-1.1-2.75-3-3 1.9-.25 2.75-1.1 3-3Z" />
        </svg>
      </button>
    </div>
  );
}
