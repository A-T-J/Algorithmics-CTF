import * as THREE from "three";
import { floorMaps, verticalAO } from "@/lib/three/bake";
import { box, Builder, cyl } from "@/lib/three/builder";
import { ceilingLights, chair, glow, plant, std, type Kit } from "@/lib/three/kit";
import { paint } from "@/lib/three/paint";
import { adamBanner, sign, synergyPoster, wordmark } from "@/lib/three/prints";
import type { Surfaces } from "@/lib/three/surfaces";
import { createElevator } from "./cabin";
import { createKeypads } from "./keypad";
import { AT, CAMERA, ENTRY, EXIT, KEYPAD, LASERS, RY, SHELL, VAULT_DOOR, WALL, type Doorway } from "./map";
import type { Elevator, Vault, Wing, WingRoom } from "./types";
import { createVault } from "./vault";

/*
 * The four rooms of Artificialslop's restricted wing, part of the same world as the office (map.ts). Each is a group
 * built in its own frame: the lock's wall at z0 with the way on in it, the way in through the wall at z1, the security
 * camera high in the corner. A door belongs to the room whose lock opens it.
 */

/** The rooms have no lights of their own: the office's sky and two far lights reach them. These make up for it. */
const LIGHT = {
  /** the walls' and the ceiling's own glow, through their texture */
  wall: 0.2, ceiling: 0.2,
  /** the pools of light painted under the ceiling panels: on the floor, and glowing back on the ceiling */
  floorPools: 0.4, ceilingPools: 2.2,
};
/** seconds a room's door takes to open or shut: the vault's is heavy */
const DOOR_TIME = [1.2, 1.2, 1.2, 3.6];
const CABIN_LIP = 0.05;         // cabin.ts lines this much of an elevator's doorway itself, and lays its sill

const { x0: X0, x1: X1, z0: Z0, z1: Z1, h: H } = SHELL;
const RW = X1 - X0, RD = Z1 - Z0, CX = (X0 + X1) / 2, CZ = (Z0 + Z1) / 2;
const ON_WALL = Z0 + 0.002;

type Materials = ReturnType<typeof roomMaterials>["M"];
interface Ctx { b: Builder; M: Materials; K: Kit; group: THREE.Group; elevator: Elevator; vault: Vault }
interface Spec {
  /** a material of its own: the room's baked shadows and light go on it */
  floor: THREE.MeshStandardMaterial;
  /** what covers part of the lock's wall: the keypad would go on it, the skirting stops at it */
  panel?: { x0: number; x1: number; depth: number };
  /** the lock's door, 0 shut to 1 open */
  door(v: number): void;
}

/* =====================================================================
   Materials and printed things, shared by all four rooms
   ===================================================================== */
function rackFace() {
  const units = (fn: (y: number, u: number) => void) => { for (let u = 0; u < 14; u++) fn(8 + u * 17, u); };
  const map = paint(96, 256, g => {
    g.fillStyle = "#14181e"; g.fillRect(0, 0, 96, 256);
    units(y => {
      g.fillStyle = "#262c35"; g.fillRect(6, y, 84, 15);
      g.fillStyle = "#1a1f26"; for (let x = 30; x < 86; x += 4) g.fillRect(x, y + 3, 2, 9);      // vents
    });
  });
  const leds = paint(96, 256, g => {
    g.fillStyle = "#000"; g.fillRect(0, 0, 96, 256);
    units((y, u) => {
      g.fillStyle = u % 5 === 3 ? "#ffb02e" : "#39d98a"; g.fillRect(10, y + 6, 4, 3);
      g.fillStyle = "#4aa8ff"; if (u % 3) g.fillRect(17, y + 6, 4, 3);
    });
  });
  return { map, leds };
}

function roomMaterials(S: Surfaces) {
  const n = (v: number) => new THREE.Vector2(v, v);
  const aoWall = verticalAO(0.4, 0.18);
  const rack = rackFace();
  const P = {
    wordmark: wordmark(), adam: adamBanner(), synergy: synergyPoster(), rack: rack.map, leds: rack.leds,
    restricted: sign(["RESTRICTED AREA", "Authorized staff only"], { accent: "#c62828" }),
    server: sign(["SERVER ROOM 2", "Badge and code required"], { accent: "#1f5fd6" }),
    core: sign(["ADAM", "Core systems · Do not disturb"], { w: 640, h: 160, bg: "#10203d", fg: "#fff", accent: "#5fb3ff" }),
  };
  const rackMat = () => std({ map: P.rack, emissive: 0xffffff, emissiveMap: P.leds, emissiveIntensity: 1.4, roughness: 0.5, metalness: 0.3 });
  const wall = S.get("wall", RW, H), ceil = S.get("ceiling", RW / 0.6, RD / 0.6);
  const M = {
    wall:     std({ ...wall, normalScale: n(0.5), color: 0xf1f2f4, roughness: 0.9, aoMap: aoWall,
                    emissive: 0xffffff, emissiveMap: wall.map, emissiveIntensity: LIGHT.wall }),
    ceil:     std({ ...ceil, normalScale: n(0.8), roughness: 1, emissive: 0xffffff, emissiveMap: ceil.map, emissiveIntensity: LIGHT.ceiling }),
    tiles:    std({ ...S.get("tiles", RW / 1.2, RD / 1.2), roughness: 0.16 }),
    carpet:   std({ ...S.get("carpet", RW, RD), normalScale: n(0.9), color: 0x5d6878, roughness: 1 }),
    stone:    std({ ...S.get("tiles", 1.5, 2), color: 0x4c535d, roughness: 0.18 }),
    steel:    std({ ...S.get("brushed", 1), normalScale: n(0.4), color: 0xdfe3e8, metalness: 0.9, roughness: 0.32 }),
    navy:     std({ color: 0x10203d, roughness: 0.45 }),
    frosted:  std({ color: 0xe4ebf1, roughness: 0.2, emissive: 0xaebfcf, emissiveIntensity: 0.25 }),
    black:    std({ color: 0x15181d, roughness: 0.4, metalness: 0.2 }),
    base:     std({ color: 0x2b2f35, roughness: 0.6 }),
    wood:     std({ color: 0x8a6b4e, roughness: 0.55 }),
    poster:   std({ map: P.synergy, roughness: 0.6 }),
    restricted: std({ map: P.restricted, roughness: 0.5 }),
    server:   std({ map: P.server, roughness: 0.5 }),
    rackA:    rackMat(),
    rackB:    rackMat(),
    logo:     glow(1.5, P.wordmark),
    tv:       glow(1.1, P.adam),
    core:     glow(1.3, P.core),
    laser:    new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.3, 0.25) }),
    halo:     new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.1, 0.08), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
  return { M, textures: [aoWall, ...Object.values(P)] };
}

/* =====================================================================
   Walls with real openings
   ===================================================================== */
/** Lay a piece's texture (and the shading up it) as if its wall or panel were whole: it starts at x `from` and is `w` long. */
function lay(g: THREE.BufferGeometry, from: number, w: number) {
  const p = g.getAttribute("position"), n = g.getAttribute("normal"), uv = g.getAttribute("uv");
  for (let i = 0; i < p.count; i++) {
    const side = Math.abs(n.getX(i)) > 0.5, top = Math.abs(n.getY(i)) > 0.5;
    uv.setXY(i, side ? p.getZ(i) / w : (p.getX(i) - from) / w, (top ? p.getZ(i) : p.getY(i)) / H);
  }
  return g;
}

/** A wall or a panel from `a` to `b` round an opening in it: what is left beside it and over it, as [from, to, bottom]. */
const around = (a: number, b: number, d: Doorway) =>
  ([[a, d.x - d.w / 2, 0], [d.x - d.w / 2, d.x + d.w / 2, d.h], [d.x + d.w / 2, b, 0]] as const).filter(([p, q]) => q - p > 0.001);

/**
 * A sheet from `a` to `b` with the vault door's opening cut out: the round hole, and straight down to the floor where
 * vault.ts runs its walkway (a hair wider, so its sides hide this cut). `depth` 0: a wall. More: a panel standing on one.
 */
function vaultSheet(a: number, b: number, depth: number) {
  const { x, y, r } = VAULT_DOOR, half = EXIT[3].w / 2 + 0.004, cut = Math.asin(half / r), low = y - r * Math.cos(cut);
  const arc = Array.from({ length: 63 }, (_, i) => {           // angles from straight down: over the top, left to right
    const angle = Math.PI * 2 - cut - (Math.PI * 2 - cut * 2) * (i + 1) / 64;
    return [x + r * Math.sin(angle), y - r * Math.cos(angle)];
  });
  const outline = [[a, 0], [x - half, 0], [x - half, low], ...arc, [x + half, low], [x + half, 0], [b, 0], [b, H], [a, H]];
  const sheet = new THREE.Shape(outline.map(([px, py]) => new THREE.Vector2(px, py)));
  return depth ? new THREE.ExtrudeGeometry(sheet, { depth, bevelEnabled: false }) : new THREE.ShapeGeometry(sheet);
}

/** One of the two walls with a doorway: the lock's (at z0, facing +z) or the way in (at z1, turned round by `ry`). */
function endWall({ b, M }: Ctx, z: number, d: Doorway, ry: number) {
  for (const [p, q, y] of around(X0, X1, d)) {
    const g = new THREE.PlaneGeometry(q - p, H - y).rotateY(ry).translate((p + q) / 2, (y + H) / 2, z);
    b.put(lay(g, ry ? X1 : X0, ry ? -RW : RW), M.wall);
  }
}

/** A steel frame round an opening, `post` wide, from the wall at `z` out to `to`. */
function frame({ b, M }: Ctx, d: Doorway, z: number, to: number, post = 0.06) {
  const mid = (z + to) / 2, deep = Math.abs(to - z);
  b.put(box(d.w + post * 2, 0.1, deep), M.steel, d.x, d.h + 0.05, mid);
  for (const s of [-1, 1]) b.put(box(post, d.h, deep), M.steel, d.x + s * (d.w + post) / 2, d.h / 2, mid);
}

/** The inside of a doorway, from `z` and `deep` towards +z: its sides, its top and, unless there is a sill, a metal threshold. */
function lining({ b, M }: Ctx, d: Doorway, z: number, deep: number = WALL, sill = false) {
  const mid = z + deep / 2;
  for (const s of [-1, 1]) b.put(new THREE.PlaneGeometry(deep, d.h), M.steel, d.x + s * d.w / 2, d.h / 2, mid, -s * Math.PI / 2);
  b.put(new THREE.PlaneGeometry(d.w, deep), M.steel, d.x, d.h, mid, 0, Math.PI / 2);
  if (!sill) b.put(new THREE.PlaneGeometry(d.w, deep), M.steel, d.x, 0.003, mid, 0, -Math.PI / 2);
}

/** The base strip along an end wall, stopping at what is from `a` to `b`. */
function skirting({ b, M }: Ctx, z: number, a: number, q: number) {
  for (const [from, to] of [[X0, a], [q, X1]]) if (to - from > 0.001) b.put(box(to - from, 0.08, 0.015), M.base, (from + to) / 2, 0.04, z);
}

/** Room `i`'s walls, ceiling lights and doorways. */
function shell(c: Ctx, i: number, panel: Spec["panel"]) {
  const { b, M, K } = c, entry = ENTRY[i], exit = EXIT[i];
  if (i === 3) b.put(lay(vaultSheet(X0, X1, 0).translate(0, 0, Z0), X0, RW), M.wall);     // vault.ts frames and lines it
  else {
    endWall(c, Z0, exit, 0);
    if (i === 2) lining(c, exit, Z0 - WALL + CABIN_LIP, WALL - CABIN_LIP, true);
    else lining(c, exit, Z0 - WALL);
  }
  endWall(c, Z1, entry, Math.PI);
  // the ways in that no lock opens: from the office, and out of the elevator
  if (i === 0) lining(c, entry, Z1);
  if (i === 3) lining(c, entry, Z1, WALL - CABIN_LIP, true);
  frame(c, entry, Z1, Z1 - 0.08);

  b.put(new THREE.PlaneGeometry(RD, H), M.wall, X0, H / 2, CZ, Math.PI / 2);
  b.put(new THREE.PlaneGeometry(RD, H), M.wall, X1, H / 2, CZ, -Math.PI / 2);
  for (const x of [X0 + 0.008, X1 - 0.008]) b.put(box(0.015, 0.08, RD), M.base, x, 0.04, CZ);
  const jamb = (d: Doorway) => [d.x - d.w / 2 - 0.06, d.x + d.w / 2 + 0.06] as const;
  skirting(c, Z0 + 0.008, ...(panel ? [panel.x0, panel.x1] as const : jamb(exit)));
  skirting(c, Z1 - 0.008, ...jamb(entry));
  ceilingLights(b, K, [-1.2, 1.6], [0.2, 2.6], H);
}

/* =====================================================================
   Pieces more than one room uses
   ===================================================================== */
/** A frosted glass panel in the depth of the lock's doorway, so that it slides away into the wall. */
function leaf({ M, group }: Ctx, x: number, w: number, h: number) {
  const mesh = new THREE.Mesh(box(w, h, 0.03), M.frosted);
  mesh.position.set(x, h / 2, Z0 - WALL / 2);
  mesh.userData.moves = true;
  group.add(mesh);
  return mesh;
}

/** Something framed on the right wall, at eye height. */
function picture({ b, M }: Ctx, mat: THREE.Material, w: number, h: number, y = 1.55) {
  b.at(X1, y, 1.5, -Math.PI / 2, () => {
    b.put(box(w + 0.05, h + 0.05, 0.03), M.black, 0, 0, 0.015);
    b.put(new THREE.PlaneGeometry(w, h), mat, 0, 0, 0.031);
  });
}

/* =====================================================================
   1 · The front door: lobby of the restricted wing, sliding glass doors
   ===================================================================== */
function frontDoor(c: Ctx): Spec {
  const { b, M, K } = c, d = EXIT[0], floor = M.tiles.clone();
  floor.color.set(0xb9bcc0);                                    // white tiles, but not blinding under this much light
  const panel = { x0: d.x - 1.25, x1: d.x + 1.25, depth: 0.03 };
  const cut = { x: d.x, w: d.w + 0.004, h: d.h + 0.002 };       // a hair wide: its edges hide in the frame, or they would flicker
  for (const [p, q, y] of around(panel.x0, panel.x1, cut)) b.put(box(q - p, H - y, panel.depth), M.navy, (p + q) / 2, (y + H) / 2, Z0 + panel.depth / 2);
  b.put(new THREE.PlaneGeometry(1.7, 0.32), M.logo, d.x, 2.38, Z0 + 0.032);
  frame(c, d, Z0, Z0 + 0.08);
  const leaves = [-1, 1].map(s => ({ s, mesh: leaf(c, d.x + s * d.w / 4, d.w / 2 - 0.002, d.h) }));

  b.put(new THREE.PlaneGeometry(0.5, 0.156), M.restricted, 0.2, 1.75, ON_WALL);
  b.put(box(1.38, 0.5, 0.05), M.black, 2.15, 1.55, Z0 + 0.025);                   // MEET ADAM on the lobby screen
  b.put(new THREE.PlaneGeometry(1.3, 0.43), M.tv, 2.15, 1.55, Z0 + 0.051);
  plant(b, K, -2.2, 0, 0.9, { seed: 3 });
  chair(b, K, -2.1, 2.0, -Math.PI / 2);
  chair(b, K, -2.1, 2.75, -Math.PI / 2);
  picture(c, M.poster, 0.6, 0.8);
  return {
    floor, panel,
    door: v => { for (const l of leaves) l.mesh.position.x = d.x + l.s * d.w * (0.25 + v / 2); },
  };
}

/* =====================================================================
   2 · The laser hall: server corridor, a laser fence in front of the server room
   ===================================================================== */
function laserHall(c: Ctx): Spec {
  const { b, M, group } = c, d = EXIT[1];
  for (let i = 0; i < 5; i++) {                                                   // racks along the left wall
    const z = -0.6 + i * 0.66;
    b.put(box(0.9, 2.0, 0.62), M.black, X0 + 0.45, 1.0, z);
    b.put(new THREE.PlaneGeometry(0.6, 1.96), i % 2 ? M.rackB : M.rackA, X0 + 0.902, 1.0, z, Math.PI / 2);
    b.rect(X0 + 0.45, z, 0.9, 0.62, 0.5, 0.1);
  }
  frame(c, d, Z0, Z0 + 0.08);
  const door = leaf(c, d.x, d.w, d.h);
  b.put(new THREE.PlaneGeometry(0.6, 0.187), M.server, d.x, 2.42, ON_WALL);
  picture(c, M.restricted, 0.64, 0.2);

  const { x0, x1, z } = LASERS;                                                    // two posts, beams between them
  for (const x of [x0, x1]) { b.put(box(0.08, 2.1, 0.08), M.black, x, 1.05, z); b.rect(x, z, 0.1, 0.1, 0.5, 0.06); }
  const fence = new Builder(), beams = new THREE.Group();
  const beam = (y1: number, y2: number) => {
    const from = x0 + 0.04, to = x1 - 0.04, length = Math.hypot(to - from, y2 - y1), lean = Math.atan2(from - to, y2 - y1);
    for (const [r, m] of [[0.005, M.laser], [0.025, M.halo]] as const) fence.put(cyl(r, r, length, 8), m, (from + to) / 2, (y1 + y2) / 2, z, 0, 0, lean);
  };
  for (const y of [0.3, 0.7, 1.1, 1.5, 1.9]) beam(y, y);
  beam(0.25, 1.95); beam(1.95, 0.25);
  fence.bake(beams);
  beams.userData.moves = true;                                                    // or you would bump into them after they are off
  group.add(beams);

  const floor = M.tiles.clone();                                                   // grey raised-floor tiles
  floor.color.set(0xa8afb8);
  return {
    floor,
    door: v => {
      beams.visible = v < 0.25;                                                    // the fence goes off, then the door is out of the way
      door.position.x = d.x - (d.w + 0.005) * v;
    },
  };
}

/* =====================================================================
   3 · The elevator: executive lift, its doors (cabin.ts) in a stone surround
   ===================================================================== */
function lift(c: Ctx): Spec {
  const { b, M, K, elevator } = c, d = EXIT[2];
  const panel = { x0: d.x - 1, x1: d.x + 1, depth: 0.05 };
  for (const [p, q, y] of around(panel.x0, panel.x1, d)) {
    const stone = box(q - p, H - y, panel.depth).translate((p + q) / 2, (y + H) / 2, Z0 + panel.depth / 2);
    b.put(lay(stone, panel.x0, panel.x1 - panel.x0), M.stone);
  }
  frame(c, d, Z0 + panel.depth, Z0 + 0.08, 0.07);

  b.put(box(0.66, 0.86, 0.03), M.black, 1.75, 1.5, Z0 + 0.015);                   // SYNERGY, framed
  b.put(new THREE.PlaneGeometry(0.6, 0.8), M.poster, 1.75, 1.5, Z0 + 0.031);
  plant(b, K, 2.95, 0, -0.5, { seed: 8 });
  b.put(box(0.42, 0.05, 1.4), M.wood, -2.3, 0.45, 1.9);                            // bench
  for (const z of [1.35, 2.45]) b.put(box(0.36, 0.43, 0.05), M.steel, -2.3, 0.215, z);
  b.rect(-2.3, 1.9, 0.42, 1.4, 0.35, 0.12);
  picture(c, M.logo, 1.6, 0.3, 1.7);
  return { floor: M.carpet.clone(), panel, door: v => elevator.setDoors("low", v) };
}

/* =====================================================================
   4 · The safe: ADAM's core, behind the round vault door (vault.ts)
   ===================================================================== */
function safe(c: Ctx): Spec {
  const { b, M, K, vault } = c, vx = VAULT_DOOR.x;
  const panel = { x0: vx - 1.3, x1: vx + 1.3, depth: 0.03 };
  b.put(vaultSheet(panel.x0, panel.x1, panel.depth).translate(0, 0, Z0), M.navy);
  b.put(new THREE.PlaneGeometry(0.8, 0.2), M.core, vx, 2.5, Z0 + 0.032);           // high enough to clear the door's frame
  b.rect(vx, Z0 + 0.2, 2.1, 0.25, 0.35, 0.12);

  for (let r = 0; r < 8; r++) for (let col = 0; col < 5; col++) {                  // deposit boxes on the left wall
    const y = 0.35 + r * 0.22, z = 0.2 + col * 0.32;
    b.put(box(0.03, 0.2, 0.3), M.steel, X0 + 0.016, y, z);
    b.put(box(0.02, 0.02, 0.08), K.chrome, X0 + 0.036, y, z);
  }
  picture(c, M.tv, 1.3, 0.43);

  const dark = M.tiles.clone();
  dark.color.set(0x5a6371);
  dark.roughness = 0.12;
  return { floor: dark, panel, door: v => vault.setOpen(v) };
}

/* =====================================================================
   Assembly
   ===================================================================== */
const smooth = (v: number) => v * v * (3 - 2 * v);

/** Built a piece at a time (a generator for drain(), lib/slice.ts). */
export function* buildWing(S: Surfaces, K: Kit): Generator<unknown, Wing> {
  const { M, textures: prints } = roomMaterials(S);
  yield;
  const elevator = createElevator();
  yield;
  const vault = createVault(S);
  yield;
  const keypads = createKeypads(4);

  // what is made here, to be thrown away here (the other parts throw away their own)
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = Object.values(M);
  const textures: THREE.Texture[] = [...prints];

  const wing = new THREE.Group();
  const rooms: WingRoom[] = [];
  const doors: { at: number; to: number; move(v: number): void }[] = [];
  for (const [i, plan] of [frontDoor, laserHall, lift, safe].entries()) {
    yield;
    const group = new THREE.Group();
    group.position.set(AT[i].x, 0, AT[i].z);
    group.rotation.y = RY;
    wing.add(group);

    const ctx: Ctx = { b: new Builder(), M, K, group, elevator, vault };
    const spec = plan(ctx);
    shell(ctx, i, spec.panel);
    yield;

    // baked contact shadows and light pools on the floor, the same pools glowing back on the ceiling
    const { aoTex, lightTex } = floorMaps(ctx.b.layout, SHELL, 0.28);
    const ceilTex = lightTex.clone();
    ceilTex.flipY = false;                                  // the ceiling faces down, so its rows run the other way
    const floor = spec.floor, ceil = M.ceil.clone();
    Object.assign(floor, { aoMap: aoTex, lightMap: lightTex, lightMapIntensity: LIGHT.floorPools });
    Object.assign(ceil, { lightMap: ceilTex, lightMapIntensity: LIGHT.ceilingPools });
    ctx.b.put(new THREE.PlaneGeometry(RW, RD), floor, CX, 0, CZ, 0, -Math.PI / 2);
    ctx.b.put(new THREE.PlaneGeometry(RW, RD), ceil, CX, H, CZ, 0, Math.PI / 2);
    ctx.b.bake(group);
    materials.push(floor, ceil);
    textures.push(aoTex, lightTex, ceilTex);
    group.traverse(o => { if ((o as THREE.Mesh).isMesh) geometries.push((o as THREE.Mesh).geometry); });

    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 4 / 3, 0.05, 20);
    camera.position.set(CAMERA.x, CAMERA.y, CAMERA.z);
    camera.lookAt(CAMERA.look.x, CAMERA.look.y, CAMERA.look.z);      // before it has a parent: so this is in the room's frame

    const keypad = keypads[i], { panel } = spec;
    const covered = panel && KEYPAD.x[i] > panel.x0 && KEYPAD.x[i] < panel.x1;
    keypad.group.position.set(KEYPAD.x[i], KEYPAD.y, KEYPAD.z + (covered ? panel.depth : 0));
    keypad.light("locked");

    group.add(camera, keypad.group);
    if (i === 2) group.add(elevator.low);
    if (i === 3) group.add(elevator.high, vault.group);
    group.traverse(o => { o.castShadow = o.receiveShadow = false; });
    rooms.push({ group, camera, keypad });
    doors.push({ at: 0, to: 0, move: spec.door });
  }

  const opened = (i: number) => smooth(doors[i].at);
  /** lock `i`'s doorway shows the next room; never through the elevator, from room 3 to room 4 */
  const through = (i: number) => i !== 2 && opened(i) > 0.01;

  return {
    group: wing,
    rooms,
    elevator,
    vault: vault.inside,
    materials: [...new Set([...materials, ...keypads.flatMap(k => k.materials), ...elevator.materials, ...vault.materials])],
    textures: [...new Set([...textures, ...keypads.flatMap(k => k.textures), ...elevator.textures, ...vault.textures])],
    opened,
    setOpen(room, open, now = false) {
      const door = doors[room], to = open ? 1 : 0;
      if (door.to !== to) {                                  // only then: somebody typing keeps the keypad "busy"
        door.to = to;
        keypads[room].light(open ? "open" : "locked");
      }
      if (now && door.at !== to) { door.at = to; door.move(to); }
    },
    see(from, door = false) {
      let first = 0, last = -1;                              // the rooms from `first` to `last` are on view
      if (from === null) {
        if (door) for (last = 0; last < 3 && through(last);) last++;
      } else {
        const n = from === "vault" ? 3 : from;
        first = last = n;
        while (last < 3 && last - n < 2 && through(last)) last++;
        while (first > 0 && n - first < 2 && through(first - 1)) first--;
      }
      for (let i = 0; i < rooms.length; i++) rooms[i].group.visible = i >= first && i <= last;
    },
    update(dt, t) {
      for (const [i, door] of doors.entries()) {
        if (door.at === door.to) continue;
        const step = dt / DOOR_TIME[i];
        door.at = door.to > door.at ? Math.min(door.to, door.at + step) : Math.max(door.to, door.at - step);
        door.move(smooth(door.at));
      }
      vault.inside.visible = doors[3].at > 0;
      M.halo.opacity = 0.3 + 0.06 * Math.sin(t * 9);
      M.rackA.emissiveIntensity = 1.2 + 0.5 * Math.max(0, Math.sin(t * 5.3));
      M.rackB.emissiveIntensity = 1.2 + 0.5 * Math.max(0, Math.sin(t * 4.1 + 2));
      for (let i = 0; i < rooms.length; i++) if (rooms[i].group.visible) rooms[i].keypad.update(dt, t);
    },
    dispose() {
      for (const k of keypads) k.dispose();
      elevator.dispose();
      vault.dispose();
      for (const d of [...geometries, ...materials, ...textures]) d.dispose();
    },
  };
}
