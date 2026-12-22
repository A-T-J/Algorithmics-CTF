import { TASKS } from "@/lib/game/tasks";
import KeyBar, { type KeyHint } from "@/components/crt/KeyBar";

/** A nano-style key bar on the left, the four rooms as steps on the right. */
export default function GameFooter({ keys, active = true, current, cracked, canOpen, onOpen }: {
  keys: KeyHint[];
  active?: boolean;
  current: number;
  cracked: readonly boolean[];
  canOpen: (room: number) => boolean;
  onOpen: (room: number) => void;
}) {
  return (
    <KeyBar keys={keys} active={active}>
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
    </KeyBar>
  );
}
