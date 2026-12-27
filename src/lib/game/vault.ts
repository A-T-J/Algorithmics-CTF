import * as THREE from "three";
import { floorMaps } from "@/lib/three/bake";
import { box, Builder, cyl } from "@/lib/three/builder";
import { glow, std } from "@/lib/three/kit";
import type { Surfaces } from "@/lib/three/surfaces";
import { EXIT, SHELL, VAULT, VAULT_DOOR } from "./map";
import type { Vault } from "./types";

/*
 * ADAM's round vault door and the vault behind it (who is in there: adam.ts), in room 4's frame. A round hole cannot be walked through, so
 * the bottom of the frame between the two sides of the walkway is a sill of its own: it sinks while the door unlocks.
 */

const { x: CX, y: CY, r: R } = VAULT_DOOR;
/** the wall's face in room 4, and how thick the wall is */
const WALL_Z = SHELL.z0, DEPTH = SHELL.z0 - VAULT.z1;
/** a hair inside the wall's hole, so the hole's edge never shows */
const TUNNEL = R - 0.004;
/** half the walkway, and how high its plate is: under the door and under the sill */
const HALF = EXIT[3].w / 2, PLATE = 0.032;
/** the hinge post, from the door's middle: it stands level with the ring's face, so the door swings clear of the ring */
const HINGE = { x: 1.18, z: 0.12 };
/** open up to here the wheel turns and the bolts pull in; after it the door swings */
const UNLOCK = 0.35, TURN = THREE.MathUtils.degToRad(200), SWING = THREE.MathUtils.degToRad(95);
/** the bolts move in by this much of their distance from the middle (about 4 cm), and the sill sinks this far */
const PULL = 0.048, SINK = 0.2;

/** The frame cut through, as [radius, z from the wall's face]: collar in the vault, tunnel through the wall, ring in the room. */
const FRAME: [number, number][] = [
  [1.14, -DEPTH], [1.14, -DEPTH - 0.02], [TUNNEL, -DEPTH - 0.02], [TUNNEL, 0.07], [1.05, 0.12], [1.22, 0.12], [1.28, 0.03], [1.3, 0],
];
/** the door's turned face, as [radius, z from its back] */
const LEAF: [number, number][] = [
  [0, 0.24], [0.1, 0.24], [0.12, 0.22], [0.48, 0.22], [0.5, 0.19], [0.74, 0.19], [0.76, 0.16], [0.92, 0.16], [0.95, 0.11], [0.98, 0.02], [0.98, 0],
];

/** Angles of a ring are counted from straight down. These give each radius its own, so that the walkway's sides are straight cuts. */
const cutAt = (r: number) => Math.asin(HALF / r);
const around = (r: number): [number, number] => [cutAt(r), Math.PI * 2 - cutAt(r)];
const under = (r: number): [number, number] => [-cutAt(r), cutAt(r)];
const whole = (): [number, number] => [0, Math.PI * 2];

function geometry(position: number[], normal: number[], uv: number[], index: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** Turned on a lathe around the z axis, with sharp edges between the faces of the profile. UVs are in metres. */
function turned(profile: [number, number][], segments: number, arc: (r: number) => [number, number] = whole) {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  let along = 0;
  for (let i = 0; i + 1 < profile.length; i++) {
    const [p, q] = [profile[i], profile[i + 1]];
    const dr = q[0] - p[0], dz = q[1] - p[1], length = Math.hypot(dr, dz);
    const first = position.length / 3;
    for (let a = 0; a <= segments; a++) for (const [r, z, v] of [[p[0], p[1], along], [q[0], q[1], along + length]]) {
      const [from, to] = arc(r), angle = from + ((to - from) * a) / segments;
      const x = Math.sin(angle), y = -Math.cos(angle);
      position.push(x * r, y * r, z);
      normal.push((-dz / length) * x, (-dz / length) * y, dr / length);
      uv.push(angle * r, v);
    }
    for (let a = 0, k = first; a < segments; a++, k += 2) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    along += length;
  }
  return geometry(position, normal, uv, index);
}

/** The side of the walkway where the frame was cut, facing in. `side`: -1 left, 1 right. */
function jamb(side: -1 | 1) {
  const height = (r: number) => CY - Math.sqrt(r * r - HALF * HALF);
  const back = -DEPTH - 0.02;
  const outline = [[back, 0], [back, height(TUNNEL)], [0.07, height(TUNNEL)], [0.12, height(1.05)], [0.12, 0]];
  if (side > 0) outline.reverse();
  return geometry(
    outline.flatMap(([z, y]) => [CX + side * HALF, y, WALL_Z + z]),
    outline.flatMap(() => [-side, 0, 0]),
    outline.flat(),
    [0, 1, 2, 0, 2, 3, 0, 3, 4],
  );
}

/** The flat plate you walk over, with a short bevel at each end. */
function walkway() {
  const from = WALL_Z + 0.2, to = VAULT.z1 - 0.3;
  const side = [[from, 0], [from - 0.06, PLATE], [to + 0.06, PLATE], [to, 0]].map(([z, y]) => new THREE.Vector2(z, y));
  return new THREE.ExtrudeGeometry(new THREE.Shape(side), { depth: HALF * 2, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(CX + HALF, 0, 0);
}

/** Flat pieces whose texture repeats every metre, whatever their size. */
function inMetres(g: THREE.BufferGeometry, w: number, h: number) {
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
  return g;
}
const panel = (w: number, h: number) => inMetres(new THREE.PlaneGeometry(w, h), w, h);
const disc = (r: number) => inMetres(new THREE.CircleGeometry(r, 80), r * 2, r * 2);

/** The vault's wall around the door, seen from inside: a round hole that reaches the floor where the walkway runs. */
function doorWall() {
  const low = CY - Math.sqrt(R * R - HALF * HALF), cut = cutAt(R);
  const points: [number, number][] = [[VAULT.x0, 0], [CX - HALF, 0], [CX - HALF, low]];
  for (let i = 1; i < 64; i++) {
    const a = Math.PI * 2 - cut - ((Math.PI * 2 - cut * 2) * i) / 64;
    points.push([CX + R * Math.sin(a), CY - R * Math.cos(a)]);
  }
  points.push([CX + HALF, low], [CX + HALF, 0], [VAULT.x1, 0], [VAULT.x1, VAULT.h], [VAULT.x0, VAULT.h]);
  // drawn mirrored, then turned round to face into the vault
  return new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(-x, y)))).rotateY(Math.PI);
}

export function createVault(S: Surfaces): Vault {
  const W = VAULT.x1 - VAULT.x0, D = VAULT.z1 - VAULT.z0, H = VAULT.h;
  const MX = (VAULT.x0 + VAULT.x1) / 2, MZ = (VAULT.z0 + VAULT.z1) / 2;

  const lights = [-0.8, 0, 0.8].map(z => ({ x: MX, z: MZ + z }));
  const { aoTex, lightTex } = floorMaps({ rects: [], circles: [], lights }, VAULT, 0.4);
  const brushed = S.get("brushed", 1), tiles = S.get("tiles", W / 1.2, D / 1.2);
  const small = new THREE.Vector2(0.4, 0.4);
  const M = {
    steel:  std({ ...brushed, normalScale: small, color: 0xdfe3e8, metalness: 0.9, roughness: 0.32 }),
    chrome: std({ color: 0x2a2a2a, metalness: 0.85, roughness: 0.3 }),
    dark:   std({ color: 0x23272e, metalness: 0.2, roughness: 0.6 }),
    // no window and no lamp of its own in here: the walls give off a little light
    wall:   std({ ...brushed, normalScale: small, color: 0xb4bcc7, metalness: 0.65, roughness: 0.42, emissive: 0xb4bcc7, emissiveMap: brushed.map, emissiveIntensity: 0.15 }),
    floor:  std({ ...tiles, color: 0x3b424d, roughness: 0.14, aoMap: aoTex, lightMap: lightTex, lightMapIntensity: 0.7 }),
    light:  glow(3.2),
  };

  const group = new THREE.Group(), inside = new THREE.Group();
  const still = new Builder();

  /* ---------- the frame, the hinge post and the walkway ---------- */
  still.put(turned(FRAME, 80, around), M.steel, CX, CY, WALL_Z);
  still.put(jamb(-1), M.steel);
  still.put(jamb(1), M.steel);
  still.put(walkway(), M.steel);
  for (let i = 0; i < 16; i++) {                                  // the sockets the bolts slide into
    const a = (i / 16) * Math.PI * 2, x = Math.cos(a) * (TUNNEL - 0.002), y = Math.sin(a) * (TUNNEL - 0.002);
    if (y > 0 || Math.abs(x) > HALF + 0.05) still.put(box(0.006, 0.07, 0.05), M.dark, CX + x, CY + y, WALL_Z - 0.013, 0, 0, a);
  }
  const hx = CX + HINGE.x, hz = WALL_Z + HINGE.z;
  still.put(cyl(0.09, 0.09, 1.3, 24), M.steel, hx, CY, hz);
  for (const s of [-1, 1]) {
    still.put(cyl(0.11, 0.11, 0.04, 24), M.chrome, hx, CY + s * 0.67, hz);
    still.put(box(0.16, 0.09, HINGE.z), M.steel, hx + 0.02, CY + s * 0.59, WALL_Z + HINGE.z / 2);
  }

  /* ---------- the vault: steel panels, a dark floor, one strip of light ---------- */
  still.put(new THREE.PlaneGeometry(W, D), M.floor, MX, 0, MZ, 0, -Math.PI / 2);
  still.put(panel(W, D), M.wall, MX, H, MZ, 0, Math.PI / 2);
  still.put(panel(W, H), M.wall, MX, H / 2, VAULT.z0);
  still.put(panel(D, H), M.wall, VAULT.x0, H / 2, MZ, Math.PI / 2);
  still.put(panel(D, H), M.wall, VAULT.x1, H / 2, MZ, -Math.PI / 2);
  still.put(doorWall(), M.wall, 0, 0, VAULT.z1);

  const SEAM = 0.01, ACROSS = 2.1, SKIRT = 0.09;                  // the seam across is just over the top of the door
  const seam = (x: number, z: number, from: number, to: number, ry: number) => still.put(box(SEAM, to - from, 0.004), M.dark, x, (from + to) / 2, z, ry);
  for (let k = 1; k < 4; k++) {
    const x = VAULT.x0 + (W * k) / 4, z = VAULT.z0 + (D * k) / 4, dx = x - CX;
    seam(x, VAULT.z0, 0, H, 0);
    seam(VAULT.x0, z, 0, H, Math.PI / 2);
    seam(VAULT.x1, z, 0, H, Math.PI / 2);
    if (Math.abs(dx) >= R) seam(x, VAULT.z1, 0, H, 0);
    else {                                                        // on the door's wall a seam stops at the hole
      const half = Math.sqrt(R * R - dx * dx);
      if (Math.abs(dx) >= HALF) seam(x, VAULT.z1, 0, CY - half, 0);
      seam(x, VAULT.z1, CY + half, H, 0);
    }
  }
  for (const z of [VAULT.z0, VAULT.z1]) still.put(box(W, SEAM, 0.004), M.dark, MX, ACROSS, z);
  for (const x of [VAULT.x0, VAULT.x1]) {
    still.put(box(0.004, SEAM, D), M.dark, x, ACROSS, MZ);
    still.put(box(0.024, SKIRT, D), M.dark, x, SKIRT / 2, MZ);
  }
  still.put(box(W, SKIRT, 0.024), M.dark, MX, SKIRT / 2, VAULT.z0);
  for (const [x0, x1] of [[VAULT.x0, CX - HALF], [CX + HALF, VAULT.x1]]) still.put(box(x1 - x0, SKIRT, 0.024), M.dark, (x0 + x1) / 2, SKIRT / 2, VAULT.z1);
  still.put(box(0.28, 0.02, 2.3), M.dark, MX, H - 0.01, MZ);
  still.put(new THREE.PlaneGeometry(0.18, 2.2), M.light, MX, H - 0.022, MZ, 0, Math.PI / 2);
  still.bake(group);

  /* ---------- the sill: the bottom of the frame, which sinks out of the way ---------- */
  const sill = new THREE.Group();
  sill.userData.moves = true;
  const low = new Builder();
  low.put(turned(FRAME, 16, under), M.steel, CX, CY, WALL_Z);
  low.bake(sill);

  /* ---------- the door: hinge > leaf > wheel and bolts. The leaf's origin is the middle of its back. ---------- */
  const hinge = new THREE.Group(), leaf = new THREE.Group(), wheel = new THREE.Group(), bolts = new THREE.Group();
  hinge.userData.moves = true;
  hinge.position.set(hx, CY, hz);
  leaf.position.set(-HINGE.x, 0, -HINGE.z);
  hinge.add(leaf);
  leaf.add(wheel, bolts);
  const door = new Builder(), turning = new Builder(), sliding = new Builder();

  door.put(turned(LEAF, 80), M.steel);
  door.put(cyl(0.12, 0.12, 0.02, 32), M.steel, 0, 0, 0.245, 0, Math.PI / 2);
  door.put(cyl(0.045, 0.045, 0.05, 16), M.steel, -0.52, 0.05, 0.21, 0, Math.PI / 2);       // the dial on its stem
  door.put(cyl(0.09, 0.1, 0.05, 32), M.chrome, -0.52, 0.05, 0.25, 0, Math.PI / 2);
  for (const s of [-1, 1]) {                                                               // the straps that hold it to the post
    door.put(box(0.56, 0.1, 0.06), M.steel, HINGE.x - 0.28, s * 0.45, 0.17);
    door.put(cyl(0.1, 0.1, 0.14, 24), M.steel, HINGE.x, s * 0.45, HINGE.z);
    for (const x of [0.68, 0.8]) door.put(cyl(0.022, 0.022, 0.02, 10), M.chrome, x, s * 0.45, 0.205, 0, Math.PI / 2);
  }
  // its back: a plain disc, a boss in the middle, and a channel for every bolt
  door.put(disc(0.98), M.steel, 0, 0, 0, Math.PI);
  door.put(turned([[0.36, 0], [0.36, -0.03], [0.3, -0.04], [0, -0.04]], 48), M.steel);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    door.put(cyl(0.02, 0.02, 0.014, 10), M.chrome, Math.cos(a) * 0.25, Math.sin(a) * 0.25, -0.045, 0, Math.PI / 2);
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), turn = a - Math.PI / 2;
    door.put(box(0.07, 0.6, 0.004), M.dark, x * 0.66, y * 0.66, -0.002, 0, 0, turn);
    for (const s of [-1, 1]) door.put(box(0.012, 0.6, 0.028), M.steel, x * 0.66 - y * s * 0.04, y * 0.66 + x * s * 0.04, -0.014, 0, 0, turn);
    sliding.put(box(0.044, 0.5, 0.02), M.chrome, x * 0.732, y * 0.732, -0.015, 0, 0, turn);
    sliding.put(cyl(0.03, 0.03, 0.05, 12), M.chrome, x * 0.84, y * 0.84, 0.18, 0, Math.PI / 2);
  }

  turning.put(new THREE.TorusGeometry(0.34, 0.026, 12, 64), M.chrome, 0, 0, 0.3);
  turning.put(cyl(0.08, 0.08, 0.1, 24), M.chrome, 0, 0, 0.3, 0, Math.PI / 2);
  for (let i = 0; i < 4; i++) turning.put(cyl(0.018, 0.018, 0.68, 10), M.chrome, 0, 0, 0.3, 0, 0, (i * Math.PI) / 4);

  door.bake(leaf);
  turning.bake(wheel);
  sliding.bake(bolts);
  group.add(sill, hinge, inside);
  group.traverse(o => { o.castShadow = o.receiveShadow = false; });

  const ease = (v: number) => THREE.MathUtils.smoothstep(v, 0, 1);

  return {
    group,
    inside,
    materials: Object.values(M),
    textures: [brushed.map, brushed.normalMap, tiles.map, tiles.normalMap, aoTex, lightTex],
    setOpen(open) {
      const unlock = ease(open / UNLOCK);
      wheel.rotation.z = -TURN * unlock;
      bolts.scale.set(1 - PULL * unlock, 1 - PULL * unlock, 1);
      sill.position.y = -SINK * unlock;
      hinge.rotation.y = SWING * ease((open - UNLOCK) / (1 - UNLOCK));
    },
    dispose() {
      group.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
      for (const m of Object.values(M)) m.dispose();
      aoTex.dispose();                                            // the surfaces' textures are the surfaces' to free
      lightTex.dispose();
    },
  };
}
