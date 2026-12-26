import LockPanel from "@/components/game/LockPanel";
import type { LockView } from "@/lib/heist/director";
import type { DemoRoom } from "@/lib/heist/protocol";

/** The game's lock panel, for a room of the demo. */
export default function DemoLockPanel({ room, view }: { room: DemoRoom; view: LockView | null }) {
  return <LockPanel brief={room.brief} spec={room.spec} view={view} />;
}
