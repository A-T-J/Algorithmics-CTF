import { ROOM_NAMES, type RoomSettings } from "@/lib/heist/settings";

/** The four rooms as steps, like the ones at the bottom of the game; a skipped one is crossed out. */
export default function RoomSteps({ rooms, current, onPick }: { rooms: RoomSettings[]; current: number; onPick: (room: number) => void }) {
  return (
    <nav aria-label="Rooms">
      <ol className="flex">
        {ROOM_NAMES.map((name, i) => (
          <li key={name}>
            <button
              type="button"
              aria-current={i === current ? "step" : undefined}
              onClick={() => onPick(i)}
              className={`px-[1ch] focus-visible:outline-2 focus-visible:outline-ph ${i === current ? "inverse shadow-none" : "cursor-pointer text-ph-dim hover:text-ph"} ${rooms[i].on ? "" : "line-through"}`}
            >
              {i + 1} {name.toLowerCase()}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
