import type * as THREE from "three";
import type { RobotCommand } from "@/lib/heist/protocol";
import type { Way } from "./map";

/*
 * What the parts of the map past the office offer each other (map.ts says where they are). Rooms are counted 0-3 in
 * lists, 1-4 in anything a player reads or writes.
 */

/**
 * Two things every part sticks to:
 * - it is lit by the scene's lights (office/engine.ts), and adds none of its own: another light means other shaders for
 *   everything in the scene. What must look lit by itself is unlit (three/kit.ts, glow) or has some emissive.
 * - its meshes cast and receive no shadows (the floor's are baked, three/bake.ts), and what moves has
 *   `userData.moves = true` on its topmost object, so the collision grid (office/collision.ts) leaves it out.
 */
export interface Part {
  materials: THREE.Material[];
  textures: THREE.Texture[];
}

/** The keypad on a lock (keypad.ts). Its group's origin is the middle of its back, on the wall, facing +z. */
export interface Keypad extends Part {
  group: THREE.Group;
  /** what its little display says; `right` lights those characters up */
  show(text: string, right?: readonly boolean[]): void;
  /** the key for this character goes down and comes back up */
  press(ch: string): void;
  /** red: locked. green: open. busy: somebody is typing, or AlgoBot is connected to it */
  light(state: "locked" | "busy" | "open"): void;
  update(dt: number, t: number): void;
  dispose(): void;
}

/** The elevator (cabin.ts): two cabins that look the same, so that a ride can swap one for the other. */
export interface Elevator extends Part {
  /** the lower one goes into room 3's frame, the upper one into room 4's */
  low: THREE.Group;
  high: THREE.Group;
  /** each cabin's own doors, 0 shut to 1 open; the lower ones are what room 3's lock opens */
  setDoors(which: "low" | "high", open: number): void;
  /** the display over the doors, in both cabins and outside: "1", "12", "▲ 7" */
  floor(text: string): void;
  dispose(): void;
}

/** The round door and the vault behind it (vault.ts), in room 4's frame. */
export interface Vault extends Part {
  group: THREE.Group;
  /** what stands in the vault goes in here */
  inside: THREE.Group;
  /** 0 shut, 1 wide open: the wheel turns first, then it swings */
  setOpen(open: number): void;
  dispose(): void;
}

export interface WingRoom {
  /** in the world: map.ts, AT and RY */
  group: THREE.Group;
  /** its security camera, in the group */
  camera: THREE.PerspectiveCamera;
  keypad: Keypad;
}

/** The four rooms, their doors, the elevator and the vault (rooms.ts). */
export interface Wing extends Part {
  group: THREE.Group;
  rooms: readonly WingRoom[];
  elevator: Elevator;
  /** what stands in the vault, in room 4's frame (adam.ts): not drawn while its door is shut */
  vault: THREE.Group;
  /** a room's lock is open: its door opens (at once with `now`), and its keypad turns green */
  setOpen(room: number, open: boolean, now?: boolean): void;
  /** how far that door is open right now, 0 to 1 */
  opened(room: number): number;
  /**
   * What can be seen from a camera in this room (0-3; "vault"; null: from the office): that room, and what its open
   * doors show. Everything else is hidden. `door`: the office's door to room 1 is not shut.
   */
  see(from: number | "vault" | null, door?: boolean): void;
  /** doors move, little lights blink. `live`: the room somebody is working in (0-3), or -1 */
  update(dt: number, t: number, live: number): void;
  dispose(): void;
}

/** AlgoBot (robot.ts): there is one, in the scene from the start. */
export interface Robot {
  root: THREE.Group;
  /** resolves when he is loaded, compiled and in the scene (hidden) */
  ready: Promise<void>;
  /** the room he is in: 0 the office, 1-4 */
  readonly room: number;
  /** he is doing something, not just standing there */
  readonly busy: boolean;
  /** at a room's lock, at once; or coming in through its doorway and waving at its camera */
  enter(room: number, how: "now" | "walk"): void;
  /** Queue a command. `goto` walks him there along map.ts's route(). Resolves when it has played. */
  play(cmd: RobotCommand): Promise<void>;
  /** 1 is normal */
  setRate(rate: number): void;
  /** forget every queued command (they resolve) and stand at the lock of the room he is in */
  clear(): void;
  /** make room at the keypad for a person, or come back to it */
  aside(v: boolean): void;
  /** he has reached this point of his way (which camera sees him) */
  onWay?: (w: Way) => void;
  /** he has just connected to the lock of the room he is in, or disconnected from it */
  onLink?: (connected: boolean) => void;
  update(dt: number): void;
  dispose(): void;
}

/** The security monitor's picture: four cameras on one old tube (cameras.ts). It draws with a renderer it is given. */
export interface CameraWall extends Part {
  /** watch this room (0-3) live, with a burst of static when it changes */
  show(room: number): void;
  readonly live: number;
  /** only this camera (0-3), filling the screen; null: all four */
  pick(room: number | null): void;
  /** its room's light goes red and pulses */
  alarm(on: boolean): void;
  /** the canvas is this big, in CSS pixels, at this pixel ratio */
  resize(width: number, height: number, ratio: number): void;
  /** draw what is due onto the canvas; `force`: everything, now, with no static and the tube warm */
  draw(dt: number, now: number, force?: boolean): void;
  dispose(): void;
}
