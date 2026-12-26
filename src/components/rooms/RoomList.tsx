import { ROOM_NAMES, summary, type RoomSettings } from "@/lib/heist/settings";

/** The four rooms of a setup, one line each. */
export default function RoomList({ rooms }: { rooms: RoomSettings[] }) {
  return (
    <ol className="mt-1">
      {rooms.map((room, i) => (
        <li key={ROOM_NAMES[i]} className={`flex gap-[1ch] ${room.on ? "text-ph" : "text-ph-dim"}`}>
          <span className="w-[17ch] shrink-0">{i + 1} {ROOM_NAMES[i].toLowerCase()}</span>
          <span>{summary(room)}</span>
        </li>
      ))}
    </ol>
  );
}
