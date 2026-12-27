import * as THREE from "three";
import { box, Builder, cyl, V } from "@/lib/three/builder";
import { rng } from "@/lib/three/rng";
import type { Materials } from "./materials";
import { createCeilingKit, suspendedCeiling } from "./props/ceiling";
import { CHAIR_SEAT_Y, officeChair } from "./props/chair";
import { createClutterKit, emptiedDesk, heroDesk, livedInDesk, namePlate } from "./props/clutter";
import { createCrtKit, crt, curvedScreen, SCREEN_LOCAL, SCREEN_SIZE } from "./props/crt";
import { cubicle } from "./props/cubicle";
import { createInputKit, HOME_KEYS, keyboard, mouse } from "./props/input";
import { createWallsKit, type DoorName, dressWalls, hinge } from "./props/walls";
import { createExteriorKit } from "./props/exterior";
import { OFFICE_DOOR } from "@/lib/game/map";
import type { Surfaces } from "@/lib/three/surfaces";
import type { OfficeFonts } from "./textures";

/** The open-plan office, in metres. You sit at the origin facing −z (the windows). */
export const ROOM = { x0: -6.5, x1: 4.2, z0: -12.6, z1: 4, h: 2.7 };

/** Your CRT: where it stands on the desk and where its screen is. */
const MONITOR = V(0, 0.74, -0.45);
export const SCREEN = MONITOR.clone().add(SCREEN_LOCAL);

// Your keyboard sits so its home row (F, J) is centred in front of you; the numpad sticks out right.
export const KEYBOARD = V(-(HOME_KEYS.left.x + HOME_KEYS.right.x) / 2, 0.74, -0.15);
export const MOUSE_PAD = V(0.44, 0.74, -0.16);
export const CHAIR_Z = 0.4;
/** how your chair was left: turned a touch off square (it swivels from here) */
export const CHAIR_RY = 0.04;

/** Cubicle columns in pairs that share a side panel (1.66 m apart), the main aisle between the pairs. */
const COLUMNS = [-4.86, -3.2, 0, 1.66];
const ROWS = [0, -2.4, -4.8, -7.2, -9.6];
/** The ceiling light grid (also drawn into the reflections, see environment.ts). */
export const LIGHTS = { xs: [-4, -1.6, 0.8, 3.2], zs: [1.4, -1, -3.4, -5.8, -8.2, -10.6] };

// the people who used to sit here
const STAFF: [string, string][] = [
  ["Priya Nair", "Senior Developer"], ["Mark Ellis", "QA Engineer"], ["Omar Haddad", "Backend Developer"],
  ["Lina Berrada", "Junior Developer"], ["Dave Okafor", "Frontend Developer"], ["Sofia Marin", "Data Analyst"],
  ["Karim Tazi", "Senior Developer"], ["Jess Whitfield", "Scrum Master"], ["Tom Becker", "DevOps Engineer"],
  ["Yasmine Alaoui", "Junior Developer"], ["Ben Carter", "QA Engineer"], ["Aisha Diallo", "Backend Developer"],
  ["Leo Rossi", "Mobile Developer"], ["Nadia Fassi", "UX Designer"], ["Sam Lee", "Junior Developer"],
  ["Hana Sato", "Developer"], ["Raj Patel", "Tech Lead"], ["Emma Novak", "Developer"], ["Youssef Amrani", "Intern"],
];

/** Somebody else's desk: its place (the cubicle's frame), and the glass of its monitor. */
export interface Desk { x: number; z: number; screen: THREE.Vector3 }

/** The office before the firings (the prologue, lib/prologue): what moves or comes later is left out of the merged room. */
export interface Staffed {
  /** everyone else's desk, in the order of their names; their monitors have no picture */
  desks: Desk[];
  /** hung from the ceiling by its top edge: scale y from 0 to 1 to let it down */
  banner: THREE.Group;
  /** what is on the walls and pinned up because of ADAM */
  news: THREE.Group;
  /** the leaves of the doors to the stairwell and to room 1; the origin is the hinge, the width along -x */
  doors: Record<DoorName, THREE.Group>;
  /** somebody else sits at this desk: their name on its plate */
  rename(desk: number, name: string, role: string): void;
}

/** The printed and painted things each prop family brings. The engine disposes them. Painted in slices (lib/slice.ts). */
export function* createKits(fonts: OfficeFonts, surfaces: Surfaces, staffed = false) {
  const crt = createCrtKit(); yield;
  const input = createInputKit(); yield;
  const clutter = yield* createClutterKit(fonts); yield;
  const ceiling = createCeilingKit(); yield;
  const walls = yield* createWallsKit(fonts, staffed);
  yield;
  const exterior = createExteriorKit(surfaces);
  const kits = { crt, input, clutter, ceiling, walls, exterior };
  const all = Object.values(kits) as { materials: Record<string, THREE.Material>; textures: THREE.Texture[] }[];
  return { ...kits, materials: all.flatMap(k => Object.values(k.materials)), textures: all.flatMap(k => k.textures) };
}
export type Kits = ReturnType<typeof createKits> extends Generator<unknown, infer K> ? K : never;

/* =====================================================================
   The office (built in slices: a generator for drain(), lib/slice.ts)
   ===================================================================== */
/** `staff`: these people still work here (the prologue), so nothing is packed. */
export function* buildOffice(scene: THREE.Object3D, M: Materials, K: Kits, screenMat: THREE.Material, staff?: readonly [name: string, role: string][]) {
  const b = new Builder(), news = staff ? new Builder() : b, leaves = { exit: new Builder(), room1: new Builder() };
  const desks: Desk[] = [];
  const RW = ROOM.x1 - ROOM.x0, RD = ROOM.z1 - ROOM.z0, CX = (ROOM.x0 + ROOM.x1) / 2, CZ = (ROOM.z0 + ROOM.z1) / 2;

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), M.carpet);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(CX, 0, CZ);
  floor.receiveShadow = true;
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), M.ceil);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(CX, ROOM.h, CZ);
  scene.add(floor, ceil);

  // walls (the window wall at z0 comes with dressWalls)
  b.put(new THREE.PlaneGeometry(RD, ROOM.h), M.wall, ROOM.x0, ROOM.h / 2, CZ, Math.PI / 2);
  // the right wall in three pieces, round the doorway to room 1 (the door's frame covers the edges); one picture on all of them
  const right = (za: number, zb: number, y0: number) => {
    const g = new THREE.PlaneGeometry(zb - za, ROOM.h - y0), uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (za - ROOM.z0 + uv.getX(i) * (zb - za)) / RD, (y0 + uv.getY(i) * (ROOM.h - y0)) / ROOM.h);
    b.put(g, M.wall, ROOM.x1, (ROOM.h + y0) / 2, (za + zb) / 2, -Math.PI / 2);
  };
  const hole = OFFICE_DOOR.w / 2 + 0.012;
  right(ROOM.z0, OFFICE_DOOR.z - hole, 0);
  right(OFFICE_DOOR.z + hole, ROOM.z1, 0);
  right(OFFICE_DOOR.z - hole, OFFICE_DOOR.z + hole, OFFICE_DOOR.h + 0.02);
  b.put(new THREE.PlaneGeometry(RW, ROOM.h), M.wall, CX, ROOM.h / 2, ROOM.z1, Math.PI);
  dressWalls(b, M, K.walls, staff && { leaves, news });
  yield;

  suspendedCeiling(b, M, K.ceiling, ROOM, LIGHTS.xs, LIGHTS.zs);
  yield;

  // the ADAM banner over the aisle, hung on two wires; printed both sides, so it reads from either end of the room
  const banner = new THREE.Group();
  if (staff) {
    banner.position.set(0.3, 2.395, -8.3);
    const cloth = new THREE.Mesh(box(2.4, 0.79, 0.004).translate(0, -0.395, 0), M.banner);
    cloth.receiveShadow = true;
    banner.add(cloth);
    scene.add(banner);
  } else b.put(box(2.4, 0.79, 0.004), M.banner, 0.3, 2.0, -8.3);
  for (const x of [-0.84, 1.44]) b.put(cyl(0.0015, 0.0015, 0.31, 4), M.alu, x, 2.545, -8.3);

  /* ---------- everyone else's cubicle: emptied, or not yet ---------- */
  const r = rng(77);
  let who = 0;
  for (const [col, x] of COLUMNS.entries()) for (const z of ROWS) {
    if (x === 0 && z === 0) continue;        // that one is yours
    const names = staff ?? STAFF, [name, role] = names[who++ % names.length];
    if (staff) {
      const dx = (r() - 0.5) * 0.06, plate = { name, role, side: col % 2 === 0 ? "right" : "left" } as const;
      desks.push({ x, z, screen: V(x + dx, 0.74, z - 0.45).add(SCREEN_LOCAL) });
      b.at(x, 0, z, 0, () => {
        cubicle(b, M, { detail: "bg", left: col % 2 === 0, tower: r() < 0.6 });
        b.at(dx, 0.74, -0.45, 0, () => crt(b, M, K.crt, { detail: "bg", body: r() < 0.5 ? M.beigeOld : M.beige, screen: null }));
        b.at(KEYBOARD.x, KEYBOARD.y, KEYBOARD.z, 0, () => keyboard(b, M, { detail: "bg" }));
        b.at(MOUSE_PAD.x, MOUSE_PAD.y, MOUSE_PAD.z, 0, () => mouse(b, M, K.input, { detail: "bg", ry: -0.1 }));
        officeChair(b, M, 0, CHAIR_Z, 0, { detail: "bg", seed: who });
        livedInDesk(b, M, K.clutter, { seed: who });
        namePlate(b, M, K.clutter, plate);
      });
      yield;
      continue;
    }
    b.at(x, 0, z, 0, () => {
      cubicle(b, M, { detail: "bg", left: col % 2 === 0, tower: r() < 0.6 });
      b.at((r() - 0.5) * 0.12, 0.74, -0.45, 0, () => crt(b, M, K.crt, { detail: "bg", body: r() < 0.5 ? M.beigeOld : M.beige, screen: r() < 0.45 ? M.saver : null }));
      b.at(KEYBOARD.x, KEYBOARD.y, KEYBOARD.z, (r() - 0.5) * 0.2, () => keyboard(b, M, { detail: "bg" }));
      if (r() < 0.6) b.at(MOUSE_PAD.x, MOUSE_PAD.y, MOUSE_PAD.z, 0, () => mouse(b, M, K.input, { detail: "bg", ry: (r() - 0.5) * 0.6 }));
      officeChair(b, M, (r() - 0.5) * 0.4, 0.45 + r() * 0.35, (r() - 0.5) * 1.6, { detail: "bg", seed: who });
      emptiedDesk(b, M, K.clutter, { seed: who * 13 + 5, name: name.split(" ")[0] });
      namePlate(b, M, K.clutter, { name, role, side: col % 2 === 0 ? "right" : "left" });
    });
    yield;
  }

  /* ---------- your cubicle ---------- */
  cubicle(b, M, { detail: "hero", tower: true });
  b.at(MONITOR.x, MONITOR.y, MONITOR.z, 0, () => crt(b, M, K.crt, { detail: "hero" }));
  const screen = new THREE.Mesh(curvedScreen(SCREEN_SIZE.w, SCREEN_SIZE.h, 0.01), screenMat);
  screen.position.copy(SCREEN);
  scene.add(screen);
  // "password: password1", stuck on the top-right of the bezel and hanging over the screen corner
  const sticky = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.07), M.sticky);
  sticky.position.copy(MONITOR).add(V(0.152, 0.384, 0.1606));
  sticky.rotation.z = -0.1;
  scene.add(sticky);
  b.at(KEYBOARD.x, KEYBOARD.y, KEYBOARD.z, 0, () => keyboard(b, M, { detail: "hero" }));
  b.at(MOUSE_PAD.x, MOUSE_PAD.y, MOUSE_PAD.z, 0, () => mouse(b, M, K.input, { detail: "hero", ry: -0.12 }));
  // your chair swivels when you sit down and stand up: the base stays with the room, the rest is a group turning on the column
  const chair = new THREE.Group();
  chair.position.set(0, 0, CHAIR_Z);
  chair.rotation.y = CHAIR_RY;
  const top = new Builder();
  officeChair(b, M, 0, CHAIR_Z, CHAIR_RY, { detail: "hero", seed: 1, top });
  top.bake(chair);
  scene.add(chair);
  const { mug } = heroDesk(b, M, K.clutter, scene, news);
  yield;

  // pinned to the fabric (its face is 7.5 mm inside the panel centre line), between the desk and the top rail
  const poster = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.4), M.synergy);
  poster.position.set(0.806, 0.975, -0.3);
  poster.rotation.y = -Math.PI / 2;
  scene.add(poster);

  b.bake(scene);
  let staffed: Staffed | null = null;
  if (staff) {
    const papers = new THREE.Group(), doors = { exit: new THREE.Group(), room1: new THREE.Group() };
    news.bake(papers);
    for (const name of ["exit", "room1"] as const) {
      const { z, ry } = hinge(name);
      doors[name].position.set(ROOM.x1, 0, z);
      doors[name].rotation.y = ry;
      leaves[name].bake(doors[name]);
    }
    doors.room1.userData.moves = true;               // you walk through it (collision.ts)
    scene.add(papers, doors.exit, doors.room1);
    staffed = { desks, banner, news: papers, doors, rename: (desk, name, role) => K.clutter.labels.replate(staff[desk], [name, role]) };
  }
  yield;

  /** where he sits: hips ~9 cm over the cushion, fingers on the home row, eyes on the screen; the chair turns on `pivot` */
  const seat = {
    hip: V(0, CHAIR_SEAT_Y + 0.09, CHAIR_Z + 0.03),
    keys: { left: KEYBOARD.clone().add(HOME_KEYS.left), right: KEYBOARD.clone().add(HOME_KEYS.right) },
    screen: SCREEN,
    pivot: V(0, 0, CHAIR_Z),
  };
  return { layout: b.layout, mug, seat, chair, staffed };
}
