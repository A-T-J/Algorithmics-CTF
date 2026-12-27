import * as THREE from "three";
import type { FloorGrid } from "@/lib/office/collision";
import type { Explore } from "@/lib/office/explore";
import type { Lighting } from "@/lib/office/lighting";
import { V } from "@/lib/three/builder";
import { CABIN_LOW, ENTRY, GATES, isBehind, KEYPAD, OFFICE_DOOR, SHELL, STATIONS, toWorld, turned, VAULT_LEAF, zoneAt, type P, type Zone } from "./map";
import { createRide } from "./ride";
import type { Robot, Wing } from "./types";

/*
 * You, in the rooms behind the office: doors that open for you, locks you can walk up to and try by hand, the
 * elevator. It also decides what is worth drawing, and how bright, from wherever the picture is taken.
 */

/** Something E does here. */
export type Near = { what: "lock"; room: number } | { what: "ride" };

const REACH = 0.75;                                // this close to where you'd stand at a lock
const NEAR_DOOR = 1.7;                             // the office's door opens this far ahead of you
const IN = 0.9, OUT = 0.7;                         // the camera's way to the keypad and back, seconds
/** Close up, the keypad is in the upper half of the window, and the lock you type on (HandLockHud) under it. */
const CLOSE = { back: 0.62, down: 0.165 };
const smooth = (k: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, k)));
const far = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z);

export function createVisit(o: {
  camera: THREE.PerspectiveCamera;
  explore: Explore;
  grid: FloorGrid;
  wing: Wing;
  lighting: Lighting;
  /** everything on this side of the door; hidden when nobody can see it */
  office: THREE.Object3D;
  /** the leaf of the office's door: it hangs on its hinge, 0 is shut */
  leaf: THREE.Object3D;
  reducedMotion: boolean;
  onNear?: (n: Near | null) => void;
  /** you are at this room's keypad now, close up; null: on your way back */
  onLock?: (room: number | null) => void;
}) {
  const { camera, explore, grid, wing, lighting } = o;
  const ride = createRide({ camera, explore, elevator: wing.elevator, reducedMotion: o.reducedMotion });
  const gates = GATES.map(r => grid.gate(r)), leaf = grid.gate(VAULT_LEAF);     // the vault's door is in the way when it is open
  const opened = [false, false, false, false];
  for (const g of gates) g.shut(true);

  let robot: Robot | null = null;
  let near: Near | null = null, door = 0, inside = 0, alarmed = -1;
  let lock: { room: number; t: number; leaving: boolean; told: boolean; from: THREE.Vector3; turn: THREE.Quaternion } | null = null;
  const shut = o.leaf.rotation.y;
  const pos = V(0, 0, 0), look = V(0, 0, 0), aim = new THREE.Quaternion(), m = new THREE.Matrix4(), UP = V(0, 1, 0);

  const same = (a: Near | null, b: Near | null) => a?.what === b?.what && (a?.what !== "lock" || a.room === (b as { room: number }).room);
  function setNear(n: Near | null) {
    if (same(n, near)) return;
    near = n;
    o.onNear?.(n);
  }
  function whatIsNear(): Near | null {
    if (lock || ride.on || explore.state.mode !== "walk") return null;
    const p = explore.state.position, zone = zoneAt(p);
    if (zone === "high" || (opened[2] && (zone === "low" || far(p, toWorld(2, CABIN_LOW.x, SHELL.z0 + 0.4)) < REACH))) return { what: "ride" };
    if (typeof zone !== "number" || !zone || opened[zone - 1]) return null;
    return far(p, STATIONS[zone - 1].stand) < REACH ? { what: "lock", room: zone - 1 } : null;
  }

  /** the camera in front of this room's keypad */
  function closeUp(room: number) {
    const at = toWorld(room, KEYPAD.x[room], SHELL.z0 + CLOSE.back), wall = toWorld(room, KEYPAD.x[room], SHELL.z0);
    pos.set(at.x, KEYPAD.y - CLOSE.down, at.z);
    look.set(wall.x, KEYPAD.y - CLOSE.down, wall.z);
    return aim.setFromRotationMatrix(m.lookAt(pos, look, UP));
  }

  function atLock(dt: number) {
    const l = lock!;
    l.t += dt / (l.leaving ? OUT : IN) * (o.reducedMotion ? 3 : 1);
    const k = smooth(l.t);
    if (l.leaving) {
      const back = explore.shot();
      aim.setFromRotationMatrix(m.lookAt(back.pos, back.look, UP));
      camera.position.lerpVectors(l.from, back.pos, k);
    } else {
      closeUp(l.room);
      camera.position.lerpVectors(l.from, pos, k);
    }
    camera.quaternion.slerpQuaternions(l.turn, aim, k);
    explore.setBodyShown(l.leaving ? k > 0.45 : k < 0.45);         // the camera ends up where your head is
    if (l.t < 1) return;
    if (!l.leaving) { if (!l.told) { l.told = true; o.onLock?.(l.room); } return; }
    lock = null;
    explore.setFrozen(false);
  }

  /** AlgoBot is in your way where he stands, and makes room at the keypad when you come to it; he is back once you are gone */
  let made = false, standing: { x: number; z: number; free: () => void } | null = null;
  function aroundRobot() {
    if (!robot?.root.visible) return;
    const p = explore.state.position, r = robot.root.position, s = robot.room ? STATIONS[robot.room - 1] : null;
    const close = !!s && !!robot.room && (lock?.room === robot.room - 1 || far(p, s.stand) < (made ? 1.15 : REACH));
    if (close !== made) { made = close; robot.aside(close); }
    if (!robot.room) return;                                       // in the office the story sees to that
    if (standing && (robot.busy || far(standing, r) > 0.02)) { standing.free(); standing = null; }
    if (!standing && !robot.busy && far(p, r) > 0.6) standing = { x: r.x, z: r.z, free: grid.block(r.x, r.z, 0.3) };
  }

  /** the office's door opens for whoever comes near, and shuts behind them */
  function officeDoor(dt: number) {
    const at = { x: OFFICE_DOOR.x, z: OFFICE_DOOR.z };
    const wanted = far(explore.state.position, at) < NEAR_DOOR || (!!robot?.root.visible && far(robot.root.position, at) < NEAR_DOOR);
    door += ((wanted ? 1 : 0) - door) * (1 - Math.exp(-dt * 5));
    if (Math.abs(door - (wanted ? 1 : 0)) < 0.002) door = wanted ? 1 : 0;
    o.leaf.rotation.y = shut - door * 1.62;                        // into the room, away from the office
  }

  return {
    ride,
    /** AlgoBot, once he is loaded: doors open for him too, and he makes room at the keypad */
    set robot(r: Robot | null) { robot = r; },
    get near() { return near; },
    /** the camera and your legs belong to a lock or the elevator */
    get busy() { return !!lock || ride.on; },
    /** 0: your camera is in the office. 1: in the bright rooms behind it */
    get inside() { return inside; },

    /** E. True if there was something to do. */
    act(): boolean {
      const n = whatIsNear();
      if (!n) return false;
      setNear(null);
      if (n.what === "ride") { ride.start(zoneAt(explore.state.position) === "high" ? "high" : "low"); return true; }
      const s = STATIONS[n.room];
      explore.release();
      explore.setFrozen(true);
      explore.walkTo([V(s.stand.x, 0, s.stand.z)], turned(Math.PI));
      lock = { room: n.room, t: 0, leaving: false, told: false, from: camera.position.clone(), turn: camera.quaternion.clone() };
      return true;
    },
    /** step back from the keypad */
    leave() {
      if (!lock || lock.leaving) return;
      o.onLock?.(null);
      lock = { ...lock, t: 0, leaving: true, from: camera.position.clone(), turn: camera.quaternion.clone() };
    },

    /** The locks as they are now. `now`: this is how things were left, so doors don't move. */
    setOpened(next: readonly boolean[], now = false) {
      next.forEach((v, i) => {
        if (v === opened[i] && !now) return;
        opened[i] = v;
        wing.setOpen(i, v, now);
        gates[i].shut(!v);
        if (i === 3) leaf.shut(v);
      });
    },
    /** The alarm shut this room's lock (0-3): if you are behind it, you are back in the room, a little way in. True if you were. */
    bringBack(room: number): boolean {
      ride.stop();
      if (!isBehind(room, explore.state.position)) return false;
      if (lock && !lock.leaving) o.onLock?.(null);
      lock = null;
      explore.setBodyShown(true);
      explore.setFrozen(false);
      const at = toWorld(room, ENTRY[room].x - Math.random() * 1.2, 2 + Math.random());      // not all of a team on one spot
      explore.place(at.x, at.z, turned(Math.PI));
      return true;
    },
    /** red light in this room (0-3), or none */
    alarm(room: number | null) { alarmed = room ?? -1; },

    update(dt: number, now: number, live: number) {
      officeDoor(dt);
      wing.update(dt, now, lock ? lock.room : live);
      ride.update(dt, now);                                        // always: AlgoBot may be taking it
      if (lock) atLock(dt);
      aroundRobot();
      setNear(whatIsNear());
      // your eyes get used to the light on the other side of the door
      const goal = camera.position.x > OFFICE_DOOR.x ? 1 : 0;
      inside += (goal - inside) * (1 - Math.exp(-dt * 6));
    },

    /** Get the scene ready for a picture taken from `camera` (yours), or by the camera in room `room` (0-3), or in the office (null). */
    aim(room?: number | null, red = 0) {
      if (room === undefined) {
        const zone: Zone = zoneAt(camera.position), at = zone === "low" ? 2 : zone === "high" ? 3 : zone === "vault" ? "vault" : zone ? zone - 1 : null;
        wing.see(at, door > 0.01);
        o.office.visible = at === null || (at === 0 && door > 0.01) || (at === 1 && door > 0.01 && opened[0]);
        const pulse = alarmed >= 0 && at === alarmed ? 0.75 + 0.25 * Math.sin(performance.now() / 140) : 0;
        lighting.apply(inside, pulse);
      } else {
        wing.see(room, door > 0.01);
        o.office.visible = room === null;
        lighting.apply(room === null ? 0 : 1, red);
      }
    },
  };
}
export type Visit = ReturnType<typeof createVisit>;
