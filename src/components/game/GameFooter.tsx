import type { ReactNode } from "react";
import { TASKS } from "@/lib/game/tasks";

const key = "cursor-pointer whitespace-pre hover:text-ph-hi [&:hover_kbd]:bg-ph-hi focus-visible:outline-2 focus-visible:outline-ph";

/** A nano-style key bar on the left, the four rooms as steps on the right. */
export default function GameFooter({ keys, current, cracked, canOpen, onOpen }: {
  keys: { key: string; label: ReactNode; onPress: () => void }[];
  current: number;
  cracked: readonly boolean[];
  canOpen: (room: number) => boolean;
  onOpen: (room: number) => void;
}) {
  return (
    <footer className="flex items-center justify-between whitespace-pre">
      <div className="flex gap-[2ch]">
        {keys.map(k => (
          <button key={k.key} type="button" onClick={k.onPress} className={key}>
            <kbd className="inverse mr-[0.5ch] px-[0.5ch] font-[inherit] shadow-none">{k.key}</kbd>{k.label}
          </button>
        ))}
      </div>

      <nav aria-label="Rooms">
        <ol className="flex">
          {TASKS.map((t, i) => {
            const now = i === current;
            return (
              <li key={t.file}>
                <button
                  type="button"
                  disabled={!canOpen(i)}
                  aria-current={now ? "step" : undefined}
                  onClick={() => onOpen(i)}
                  className={`px-[1ch] focus-visible:outline-2 focus-visible:outline-ph ${now ? "inverse shadow-none" : cracked[i] ? "cursor-pointer text-ph" : canOpen(i) ? "cursor-pointer text-ph-dim hover:text-ph" : "text-ph-faint"}`}
                >
                  {i + 1} {t.room.toLowerCase()}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    </footer>
  );
}
