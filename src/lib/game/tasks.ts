import { lookupEvent } from "@/lib/events";
import { PRESETS } from "@/lib/heist/presets";
import type { DemoRoom } from "@/lib/heist/protocol";

/*
 * The four locks between AlgoBot and ADAM. One mechanic everywhere: the lock says which places of a guess
 * are right. What changes per room is the constraint that forces a better algorithm (heist/presets.ts).
 */

/** The rooms a student plays, by their event's group. There is no backend yet: later the event brings its own (lib/api.ts). */
export const roomsFor = (event?: string): readonly DemoRoom[] =>
  PRESETS[lookupEvent(event ?? "").group === "Level 2" ? "L2" : "S1"].normal;
