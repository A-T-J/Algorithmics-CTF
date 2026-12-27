import * as THREE from "three";
import type { Explore } from "@/lib/office/explore";
import { V } from "@/lib/three/builder";
import { PASSING_LIGHT } from "./cabin";
import { CABIN, CABIN_HIGH, CABIN_LOW, ENTRY, toWorld, turned, WALL } from "./map";
import type { Elevator } from "./types";

/*
 * Taking the elevator: a short cutscene of your own, with no cut. You walk to the middle of the cabin while the camera
 * goes up into a corner; the doors shut; half way, you and the camera are moved to the same spot in the other cabin,
 * which looks the same (cabin.ts); the doors open, and the camera comes back down behind you.
 *
 * Everything is placed in a cabin's own frame (the middle of its floor, its doors towards +z), so moving to the other
 * cabin is only a matter of which frame is used.
 */

type Side = "low" | "high";

export interface Ride {
  /** the player is riding: the camera and their legs are the ride's */
  readonly on: boolean;
  /** a player who stands in this cabin, or in front of it, takes the elevator to the other one */
  start(from: Side): void;
  /** AlgoBot takes it: the doors shut behind him and open again. Resolves when they are shut */
  robot(from: Side): Promise<void>;
  /** the alarm: nobody is in it any more, and it is back down with its doors open (what shuts them is room 3's lock) */
  stop(): void;
  update(dt: number, now: number): void;
}

/** where each cabin is in the world, which way its doors face, and the floor it is on */
const CABINS = {
  low: { ...toWorld(2, CABIN_LOW.x, CABIN_LOW.z), face: turned(0), floor: 1 },
  high: { ...toWorld(3, CABIN_HIGH.x, CABIN_HIGH.z), face: turned(Math.PI), floor: 12 },
};
const other = (side: Side): Side => (side === "low" ? "high" : "low");

/** where you stand: a little towards the doors, so the camera has room behind you at the end */
const STAND = V(0, 0, 0.12);
/** the camera's corner, and what it looks at from there: you, the doors and the display over them */
const CORNER = V(0.52, 2.12, -0.6), LOOK = V(-0.12, 1.55, 0.6);
const BOARD = 1.2;                             // the camera's way to the corner, seconds
const WALK_MAX = 2.5;                          // whoever isn't there by then is put there
// once you are in, in seconds: the doors shut, the ride, they open, and the camera comes back
const SHUT = 0.7, TRAVEL = 1.8, OPEN_AT = SHUT + TRAVEL + 0.2, OPEN = 0.7, BACK_AT = OPEN_AT + 0.35, BACK = 0.8;
const BOT_SHUT = 0.6, BOT_GONE = 1;

const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
const smooth = (k: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(k));
const bump = (s: number) => (s > 0 && s < 0.3 ? Math.sin((Math.PI * s) / 0.3) : 0);

/** a spot of a cabin's frame, in the world */
function world(side: Side, p: THREE.Vector3, out = V(0, 0, 0)) {
  const { x, z, face } = CABINS[side], s = Math.sin(face), c = Math.cos(face);
  return out.set(x + p.x * c + p.z * s, p.y, z - p.x * s + p.z * c);
}
/** and a spot of the world, in the cabin's frame */
function local(side: Side, p: THREE.Vector3, out = V(0, 0, 0)) {
  const { x, z, face } = CABINS[side], s = Math.sin(face), c = Math.cos(face), dx = p.x - x, dz = p.z - z;
  return out.set(dx * c - dz * s, p.y, dx * s + dz * c);
}

/** the point `k` (0 to 1) of the way along a line through `pts` */
function along(pts: THREE.Vector3[], k: number, out: THREE.Vector3) {
  let left = 0;
  for (let i = 1; i < pts.length; i++) left += pts[i].distanceTo(pts[i - 1]);
  left *= k;
  for (let i = 1; i < pts.length; i++) {
    const d = pts[i].distanceTo(pts[i - 1]);
    if (left <= d || i === pts.length - 1) return out.lerpVectors(pts[i - 1], pts[i], d ? Math.min(1, left / d) : 1);
    left -= d;
  }
  return out.copy(pts[0]);
}

interface Trip {
  from: Side;
  /** the cabin you are in: the other one from half way */
  at: Side;
  /** seconds since the start, then since you got in */
  t: number;
  boarded: boolean;
  /** how far open the doors you walk through were (AlgoBot may have just taken it) */
  open: number;
  /** the camera's way to the corner, and how it was turned at the start */
  path: THREE.Vector3[];
  turn: THREE.Quaternion;
  /** the walking camera it goes back to */
  back: { pos: THREE.Vector3; turn: THREE.Quaternion } | null;
}

export function createRide(o: { camera: THREE.PerspectiveCamera; explore: Explore; elevator: Elevator; reducedMotion: boolean; onDone?: (at: Side) => void }): Ride {
  const { camera, explore, elevator } = o;
  const lights = [elevator.low, elevator.high].map(g => g.getObjectByName(PASSING_LIGHT));
  let trip: Trip | null = null;
  let bot: { side: Side; t: number; open: number; done: () => void } | null = null;
  const m = new THREE.Matrix4(), UP = V(0, 1, 0), here = V(0, 0, 0), eye = V(0, 0, 0), aim = new THREE.Quaternion();

  /** a camera's rotation looking from `pos` at `at` */
  const look = (pos: THREE.Vector3, at: THREE.Vector3, out: THREE.Quaternion) => out.setFromRotationMatrix(m.lookAt(pos, at, UP));
  const corner = (side: Side) => look(world(side, CORNER, eye), world(side, LOOK, here), aim);

  function bothDoors(open: number) {
    elevator.setDoors("low", open);
    elevator.setDoors("high", open);
  }

  /** walking in while the camera goes up into its corner */
  function board(trip: Trip) {
    const k = smooth(trip.t / BOARD);
    along(trip.path, k, camera.position);
    camera.quaternion.slerpQuaternions(trip.turn, corner(trip.from), k);
    if (trip.open < 1) elevator.setDoors(trip.from, trip.open + (1 - trip.open) * k);
    let there = explore.arrived;
    if (!there && trip.t >= WALK_MAX) {
      const p = world(trip.from, STAND, here);
      explore.place(p.x, p.z, CABINS[trip.from].face, { exact: true });
      there = true;
    }
    if (there && trip.t >= BOARD) { trip.boarded = true; trip.t = 0; }
  }

  function travel(trip: Trip, now: number) {
    const { t, from } = trip, to = other(from), up = from === "low", k = clamp01((t - SHUT) / TRAVEL);
    bothDoors(t < SHUT ? 1 - smooth(t / SHUT) : smooth((t - OPEN_AT) / OPEN));

    // half way, behind shut doors: you and the camera (below) swap cabins in the same frame
    if (k >= 0.5 && trip.at === from) {
      const p = world(to, local(from, explore.state.position, here), eye);
      explore.place(p.x, p.z, CABINS[to].face, { exact: true });
      trip.at = to;
    }

    const passed = Math.round(THREE.MathUtils.lerp(CABINS[from].floor, CABINS[to].floor, smooth((k - 0.05) / 0.9)));
    elevator.floor(k <= 0.05 ? String(CABINS[from].floor) : k >= 0.95 ? String(CABINS[to].floor) : `${up ? "▲" : "▼"} ${passed}`);

    // floors going by, seen between the doors
    const run = ((t - SHUT) * 2.2) % 1, height = 0.25 + (ENTRY[3].h - 0.5) * (up ? 1 - run : run);
    for (const l of lights) if (l) { l.visible = k > 0.08 && k < 0.92; l.position.y = height; }

    // the camera: in its corner, with a jolt as the cabin sets off and another as it stops
    camera.quaternion.copy(corner(trip.at));
    world(trip.at, CORNER, camera.position);
    if (!o.reducedMotion) {
      camera.position.y += (up ? -1 : 1) * 0.012 * (bump(t - SHUT) - 0.7 * bump(t - SHUT - TRAVEL));
      if (k > 0 && k < 1) camera.position.y += 0.0012 * Math.sin(now * 46);
    }

    if (t < BACK_AT) return;
    if (!trip.back) {
      // where the walking camera will be: on its boom behind you, as far out as the walls let it
      const shot = explore.shot();
      const pos = shot.look.clone().lerp(shot.pos, explore.grid.reach(shot.look, shot.pos, 0.12));
      trip.back = { pos, turn: look(pos, shot.look, new THREE.Quaternion()) };
    }
    const home = smooth((t - BACK_AT) / BACK);
    camera.position.lerp(trip.back.pos, home);
    camera.quaternion.slerp(trip.back.turn, home);
    if (t >= BACK_AT + BACK) finish(trip.at);
  }

  function finish(at: Side) {
    trip = null;
    bothDoors(1);
    elevator.floor(String(CABINS[at].floor));
    for (const l of lights) if (l) l.visible = false;
    explore.setFrozen(false);
    o.onDone?.(at);
  }

  function updateBot(dt: number) {
    if (!bot) return;
    bot.t += dt;
    bot.open = bot.t < BOT_SHUT ? 1 - smooth(bot.t / BOT_SHUT) : smooth((bot.t - BOT_SHUT - BOT_GONE) / BOT_SHUT);
    elevator.setDoors(bot.side, bot.open);
    if (bot.t >= BOT_SHUT) bot.done();
    if (bot.t >= 2 * BOT_SHUT + BOT_GONE) bot = null;
  }

  return {
    get on() { return !!trip; },

    start(from) {
      if (trip) return;
      const open = bot?.side === from ? bot.open : 1;
      bot?.done();                                   // whoever waits for AlgoBot's doors goes on: they are yours now
      bot = null;
      explore.setFrozen(true);

      // from beside the doorway, go round to its front first, or you would walk through the wall
      const me = local(from, explore.state.position);
      const way = me.z > CABIN.d / 2 + 0.05 && Math.abs(me.x) > 0.3 ? [V(0, 0, CABIN.d / 2 + WALL + 0.25), STAND] : [STAND];
      explore.walkTo(way.map(p => world(from, p)), CABINS[from].face);

      // the camera too comes in through the doorway, under the lintel, if it is outside
      const cam = local(from, camera.position);
      const outside = Math.abs(cam.x) > CABIN.w / 2 || Math.abs(cam.z) > CABIN.d / 2;
      const door = outside ? [V(0, Math.min(cam.y, 2), CABIN.d / 2 + 0.5), V(0, 1.98, CABIN.d / 2 - 0.2)] : [];
      const path = [camera.position.clone(), ...[...door, CORNER].map(p => world(from, p))];

      elevator.floor(String(CABINS[from].floor));
      elevator.setDoors(from, open);
      trip = { from, at: from, t: 0, boarded: false, open, path, turn: camera.quaternion.clone(), back: null };
    },

    robot(from) {
      if (trip) return Promise.resolve();
      bot?.done();
      return new Promise<void>(done => { bot = { side: from, t: 0, open: 1, done }; });
    },

    stop() {
      if (!trip && !bot) return;
      bot?.done();
      trip = bot = null;
      bothDoors(1);
      elevator.floor(String(CABINS.low.floor));
      for (const l of lights) if (l) l.visible = false;
    },

    update(dt, now) {
      updateBot(dt);
      if (!trip) return;
      trip.t += dt;
      if (trip.boarded) travel(trip, now);
      else board(trip);
    },
  };
}
