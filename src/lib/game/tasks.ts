import { lookupEvent } from "@/lib/events";
import type { DemoRoom } from "@/lib/heist/protocol";
import { buildRooms, DEFAULT, validRooms } from "@/lib/heist/settings";

/*
 * The four locks between AlgoBot and ADAM. One mechanic everywhere: the lock says which characters of a
 * guess are right. What changes per room is the constraint that forces a better algorithm (heist/settings.ts).
 */

/**
 * The rooms a student plays: the ones their event's host set up. There is no backend yet, so the host's
 * setup only reaches games in the host's own browser; elsewhere it is the default one.
 * Later the event brings its own rooms (lib/api.ts).
 */
export function roomsFor(event?: string): readonly DemoRoom[] {
  const { rooms } = lookupEvent(event ?? "");
  const setup = validRooms(rooms) ? rooms : DEFAULT.rooms;
  return buildRooms(setup).filter((_, i) => setup[i].on);
}
