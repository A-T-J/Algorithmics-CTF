/*
 * The map: where everything past the office is. One world, no cuts: office, room 1 (front door), room 2 (laser
 * hall), room 3 (elevator), a ride up, room 4 (ADAM's vault door), and the vault behind it.
 *
 * Every room is built in its own frame, the same for all four: metres, the lock's wall at z = SHELL.z0, the wall you
 * come in through at z = SHELL.z1, the security camera high in the corner at (x1, z1). In the world they stand one
 * behind the other, to the east of the office (+x), all turned by RY. Nothing here needs three.js.
 */

/** A spot on the floor. */
export interface P { x: number; z: number }
export interface Rect { x0: number; x1: number; z0: number; z1: number }

/** A room's inside, in its own frame. */
export const SHELL = { x0: -2.6, x1: 3.4, z0: -1, z1: 4, h: 2.7 } as const;
/** how far apart two rooms stand: the depth of a doorway */
export const WALL = 0.2;
/** every room's turn: its own +z (towards the way in) is the world's -x, its own +x is the world's +z */
export const RY = -Math.PI / 2;

/** The office's right wall (ROOM.x1 in office/world.ts), and the door in it: no lock, it opens for whoever comes near. */
export const OFFICE_DOOR = { x: 4.2, z: 1.35, w: 0.915, h: 2.13 } as const;

/** A doorway: the middle of it along its wall (the room's own x), and its size. */
export interface Doorway { x: number; w: number; h: number }
/** The way into each room, in the wall at z1. */
export const ENTRY: readonly Doorway[] = [
  { x: 0.55, w: 0.98, h: 2.142 },
  { x: 2.2, w: 1.74, h: 2.08 },
  { x: 2.2, w: 1.0, h: 2.08 },
  { x: 2.2, w: 1.2, h: 2.1 },
];
/** What each room's lock opens, in the wall at z0. The last one is round: `w` is what you can walk through. */
export const EXIT: readonly Doorway[] = [
  { x: -1.35, w: 1.74, h: 2.08 },
  { x: -0.55, w: 1.0, h: 2.08 },
  { x: -1.05, w: 1.2, h: 2.1 },
  { x: -1.2, w: 1.0, h: 2.0 },
];
/** the round vault door's opening: its middle is this high, so its lowest point is just over the floor */
export const VAULT_DOOR = { x: EXIT[3].x, y: 1.02, r: 0.99 } as const;
/** the vault behind it, in room 4's frame; the wall between them is thicker */
export const VAULT = { x0: -2.9, x1: 0.5, z0: -4.35, z1: -1.35, h: 2.7 } as const;

/** The elevator's cabin (inside). The lower one is behind room 3's lock, the upper one in front of room 4's way in. */
export const CABIN = { w: 1.5, d: 1.5, h: 2.3 } as const;

/** The keypad on each room's lock wall: its middle, in the room's frame. */
export const KEYPAD = { x: [0.2, 0.95, 0.35, 0.55], y: 1.3, z: SHELL.z0 } as const;
/** The laser fence in room 2: it shuts off the floor in front of the door. */
export const LASERS = { x0: -1.55, x1: 0.45, z: -0.4 } as const;

/** Where each room's frame is in the world. */
export const AT: readonly P[] = (() => {
  const step = SHELL.z1 - SHELL.z0 + WALL;
  const at: P[] = [{ x: OFFICE_DOOR.x + WALL + SHELL.z1, z: OFFICE_DOOR.z - ENTRY[0].x }];
  for (const i of [1, 2]) at.push({ x: at[i - 1].x + step, z: at[i - 1].z + EXIT[i - 1].x - ENTRY[i].x });
  const cabins = 2 * (WALL + CABIN.d) + 0.8;       // room 4 is another floor; it just has to be clear of the shaft
  at.push({ x: at[2].x - SHELL.z0 + cabins + SHELL.z1, z: at[2].z + EXIT[2].x - ENTRY[3].x });
  return at;
})();

/** Room `i` (0-3): a spot in its own frame, in the world. */
export const toWorld = (i: number, x: number, z: number): P => ({ x: AT[i].x - z, z: AT[i].z + x });
/** The same for a direction (radians, 0 looks along +z like the models). */
export const turned = (a: number) => a + RY;
const rect = (i: number, r: Rect): Rect => {
  const a = toWorld(i, r.x0, r.z1), b = toWorld(i, r.x1, r.z0);
  return { x0: a.x, x1: b.x, z0: a.z, z1: b.z };
};

/** the middle of each cabin's floor, in its room's frame */
export const CABIN_LOW: P = { x: EXIT[2].x, z: SHELL.z0 - WALL - CABIN.d / 2 };
export const CABIN_HIGH: P = { x: ENTRY[3].x, z: SHELL.z1 + WALL + CABIN.d / 2 };
const cabinRect = (i: number, c: P): Rect => rect(i, { x0: c.x - CABIN.w / 2, x1: c.x + CABIN.w / 2, z0: c.z - CABIN.d / 2, z1: c.z + CABIN.d / 2 });

/** The floors, in the world. */
export const FLOORS = {
  rooms: AT.map((_, i) => rect(i, SHELL)),
  low: cabinRect(2, CABIN_LOW),
  high: cabinRect(3, CABIN_HIGH),
  vault: rect(3, VAULT),
};
/** all of it, for the collision grid (the office's own floor is added to it) */
export const WING: Rect = { x0: OFFICE_DOOR.x, x1: FLOORS.vault.x1 + 0.2, z0: Math.min(FLOORS.vault.z0, ...FLOORS.rooms.map(r => r.z0)) - 0.2, z1: Math.max(...FLOORS.rooms.map(r => r.z1)) + 0.2 };

/** office, room 1-4, the elevator's two cabins, the vault */
export type Zone = 0 | 1 | 2 | 3 | 4 | "low" | "high" | "vault";
const inside = (r: Rect, p: P, m = 0) => p.x > r.x0 - m && p.x < r.x1 + m && p.z > r.z0 - m && p.z < r.z1 + m;
/** Which part of the map a spot is in. In a doorway: the room behind it. */
export function zoneAt(p: P): Zone {
  if (p.x < OFFICE_DOOR.x) return 0;
  const { rooms, low, high, vault } = FLOORS;
  if (inside(low, p, WALL)) return "low";
  if (inside(high, p, WALL)) return "high";
  const i = rooms.findIndex(r => inside(r, p, WALL / 2));
  if (i >= 0) return (i + 1) as Zone;
  return inside(vault, p, 0.4) ? "vault" : 0;
}

/** What a doorway takes up on the floor, from one room to the next, in the world. */
const through = (i: number, d: Doorway, z0: number, z1: number) => rect(i, { x0: d.x - d.w / 2, x1: d.x + d.w / 2, z0, z1 });
/** Where walls have a hole you can walk (and look) through: `h` high. */
export const PASSAGES: readonly (Rect & { h: number })[] = [
  ...ENTRY.map((d, i) => ({ ...through(i, d, SHELL.z1 - 0.12, SHELL.z1 + WALL + 0.12), h: d.h })),
  ...EXIT.map((d, i) => ({ ...through(i, d, SHELL.z0 - (i === 3 ? 0.35 : WALL) - 0.12, SHELL.z0 + 0.15), h: d.h })),
];
/** What each lock shuts off until it opens. */
export const GATES: readonly Rect[] = EXIT.map((d, i) => i === 1
  ? rect(1, { x0: LASERS.x0, x1: LASERS.x1, z0: SHELL.z0, z1: LASERS.z + 0.05 })
  : through(i, d, SHELL.z0 - 0.1, SHELL.z0 + 0.15));
/** Behind this room's lock (0-3), or in its doorway: the rooms stand one behind the other. */
export function isBehind(i: number, p: P): boolean {
  const g = GATES[i], m = 0.25;                      // half as wide as somebody
  return p.x > toWorld(i, 0, SHELL.z0).x || (p.x > g.x0 - m && p.x < g.x1 + m && p.z > g.z0 - m && p.z < g.z1 + m);
}
/** What the round vault door takes up once it stands open (vault.ts). */
export const VAULT_LEAF: Rect = rect(3, { x0: -0.15, x1: 0.32, z0: -0.98, z1: 1.29 });

/* ---------- AlgoBot, and you at a lock ---------- */

/** One room's lock as somebody working it needs it, in the world. */
export interface Station {
  /** where he stands to type; the keypad is at arm's length */
  stand: P;
  /** where he waits while you are at the keypad */
  aside: P;
  /** he looks at the keypad from `stand` in this direction */
  face: number;
  /** the middle of the keypad's keys */
  key: P & { y: number };
  /** the room's security camera */
  eye: P & { y: number };
  /** where algobot.walk() may take him */
  floor: Rect;
}
/** The security camera in every room, in its frame. */
export const CAMERA = { x: 3.05, y: 2.5, z: 3.55, look: { x: -0.75, y: 0.85, z: -0.6 }, fov: 60 } as const;
const STAND_Z = SHELL.z0 + 0.55, MARGIN = 0.3;

export const STATIONS: readonly Station[] = AT.map((_, i) => ({
  stand: toWorld(i, KEYPAD.x[i], STAND_Z),
  aside: toWorld(i, KEYPAD.x[i] + 0.95, STAND_Z + 0.25),
  face: turned(Math.PI),
  key: { ...toWorld(i, KEYPAD.x[i], SHELL.z0 + 0.05), y: KEYPAD.y - 0.03 },
  eye: { ...toWorld(i, CAMERA.x, CAMERA.z), y: CAMERA.y },
  floor: rect(i, { x0: SHELL.x0 + MARGIN, x1: SHELL.x1 - MARGIN, z0: SHELL.z0 + MARGIN, z1: SHELL.z1 - MARGIN }),
}));

/** Each room's ways, clear of what stands in it, in its frame: from the doorway to the lock, and from the lock on through its door. */
const WAYS: readonly { in: readonly P[]; out: readonly P[] }[] = [
  { in: [{ x: 0.55, z: 4.1 }, { x: 0.5, z: 3 }], out: [{ x: -0.6, z: 0.35 }, { x: -1.35, z: -0.2 }, { x: -1.35, z: -1.1 }] },
  { in: [{ x: 2.2, z: 3.3 }, { x: 1.3, z: 1.2 }], out: [{ x: 0.8, z: 0.45 }, { x: -0.4, z: 0.35 }, { x: -0.55, z: -0.4 }, { x: -0.55, z: -1.1 }] },
  { in: [{ x: 2.2, z: 3.3 }, { x: 1.2, z: 1.2 }], out: [{ x: -0.5, z: 0.35 }, { x: -1.05, z: -0.3 }, CABIN_LOW] },
  { in: [CABIN_HIGH, { x: 2.2, z: 3.3 }, { x: 1.5, z: 1.4 }], out: [{ x: 0.6, z: 1.6 }, { x: -1.0, z: 1.5 }, { x: -1.2, z: 0.4 }, { x: -1.2, z: -2.6 }] },
];

/** A point on AlgoBot's way. `room`: 1-4, whose camera sees him there. `jump`: he took the elevator, he is there at once. */
export interface Way extends P { room: number; jump?: boolean }

/** From one room's lock to another's (1-4), or from the office's door (0) to a lock. */
export function route(from: number, to: number): Way[] {
  const way: Way[] = [];
  const add = (room: number, ps: readonly P[], jump = false) => ps.forEach((p, i) => way.push({ ...toWorld(room - 1, p.x, p.z), room, ...(jump && !i ? { jump } : {}) }));
  if (from === to) return way;
  if (from < to) {
    for (let n = from; n < to; n++) {
      if (n > 0) add(n, WAYS[n - 1].out);
      add(n + 1, WAYS[n].in, n === 3);
    }
  } else {
    for (let n = from; n > to; n--) {
      add(n, [...WAYS[n - 1].in].reverse());
      if (n > 1) add(n - 1, [...WAYS[n - 2].out].reverse(), n === 4);
    }
  }
  if (to > 0) way.push({ ...STATIONS[to - 1].stand, room: to });
  return way;
}
