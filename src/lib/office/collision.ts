import * as THREE from "three";
import type { Rect } from "@/lib/game/map";
import type { Bounds } from "@/lib/three/builder";

/*
 * What you can walk into, as a 5 cm grid over the floor, made once from the map's fixed meshes.
 * A cell is solid if any surface passes through it between the ankles and the chest. Each cell also
 * keeps the height of the highest thing in it under the ceiling, so the camera knows where it would
 * end up inside something. What moves (userData.moves) is left out: a door a lock holds shut is a gate().
 *
 * Made in slices (a generator for drain(), lib/slice.ts): sampling the whole office takes ~0.5 s.
 */

const CELL = 0.05;
const FEET = 0.06, CHEST = 1.4;       // what you bump into: not cables on the carpet, not the banner overhead
const CEILING = 2.35;                 // the suspended ceiling, its lights and grilles are above this
const GATE = 2.2;                     // how high a shut gate stops the camera: over any door it stands for

/** Doors, keys: what can move is never part of the fixed map. */
const moves = (o: THREE.Object3D | null): boolean => !!o && (o.userData.moves === true || moves(o.parent));

/**
 * `passages`: where walls have a hole you walk and look through, `h` high (map.ts PASSAGES).
 * `floors`: when given, there is no standing anywhere outside them and the passages.
 */
export function* createFloorGrid(meshes: THREE.Mesh[], bounds: Bounds, ceiling: number,
                                 passages: readonly (Rect & { h: number })[] = [], floors?: readonly Rect[]) {
  const { x0, z0 } = bounds;
  const nx = Math.ceil((bounds.x1 - x0) / CELL), nz = Math.ceil((bounds.z1 - z0) / CELL);
  // `solid` counts what is in a cell (the map, each shut gate, each block()), so taking one away never frees another's
  const solid = new Uint8Array(nx * nz), top = new Float32Array(nx * nz);
  // how many shut gates lie on a cell; in a doorway, how high the hole in the wall is (0: not a doorway)
  const gated = new Uint8Array(nx * nz), head = new Float32Array(nx * nz);

  const mark = (x: number, y: number, z: number) => {
    const i = Math.floor((x - x0) / CELL), k = Math.floor((z - z0) / CELL);
    if (i < 0 || k < 0 || i >= nx || k >= nz) return;
    const n = k * nx + i;
    if (y > top[n]) top[n] = y;
    if (y >= FEET && y <= CHEST) solid[n] = 1;
  };

  // In one room the grid's edge stops the camera at the walls; with rooms side by side the walls themselves must,
  // so what runs on up past CEILING counts as endlessly high there
  const manyRooms = passages.length > 0;
  // sample every triangle densely enough that no cell it crosses is skipped
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  /** Mark what the triangle a b c crosses, n steps a side. A function of its own: a loop inside a generator is optimised late. */
  const face = (n: number) => {
    // plain numbers: reading them off the vectors at every sample is slow
    const ax = a.x, ay = a.y, az = a.z, ux = b.x - ax, uy = b.y - ay, uz = b.z - az, vx = c.x - ax, vy = c.y - ay, vz = c.z - az;
    for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
      const s = u / n, r = v / n;
      const y = ay + s * uy + r * vy, x = ax + s * ux + r * vx, z = az + s * uz + r * vz;
      if (y <= CEILING) mark(x, y, z);
      else if (manyRooms) mark(x, Infinity, z);
    }
  };
  let work = 0;                                   // samples taken since the last pause: a wall is thousands of them
  for (const mesh of meshes) {
    if (moves(mesh)) continue;
    const pos = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
    mesh.updateWorldMatrix(true, false);
    const count = index ? index.count : pos.count;
    for (let t = 0; t + 2 < count; t += 3) {
      if (t % 96 === 0 || work > 20000) { work = 0; yield; }     // a place to pause: drain() decides when
      a.fromBufferAttribute(pos, index ? index.getX(t) : t).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(pos, index ? index.getX(t + 1) : t + 1).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(pos, index ? index.getX(t + 2) : t + 2).applyMatrix4(mesh.matrixWorld);
      if (Math.max(a.y, b.y, c.y) < FEET || Math.min(a.y, b.y, c.y) > CEILING) continue;
      const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (CELL * 0.7)));
      work += (n * n) / 2;
      face(n);
    }
  }
  yield;

  /** Every cell whose middle is in the rectangle. */
  const each = (rect: Rect, fn: (n: number) => void) => {
    const i0 = Math.max(0, Math.ceil((rect.x0 - x0) / CELL - 0.5)), i1 = Math.min(nx - 1, Math.floor((rect.x1 - x0) / CELL - 0.5));
    const k0 = Math.max(0, Math.ceil((rect.z0 - z0) / CELL - 0.5)), k1 = Math.min(nz - 1, Math.floor((rect.z1 - z0) / CELL - 0.5));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) fn(k * nx + i);
  };

  // no floor, nowhere to stand: the empty space between the rooms
  if (floors) {
    const floored = new Uint8Array(nx * nz);
    for (const rect of floors) each(rect, n => { floored[n] = 1; });
    for (let n = 0; n < floored.length; n++) if (!floored[n]) solid[n] = 1;
  }
  // a doorway is open whatever was found in it (frames, sills), and only what is above it stops the camera
  for (const door of passages) each(door, n => { solid[n] = 0; head[n] = head[n] ? Math.min(head[n], door.h) : door.h; });

  const cell = (x: number, z: number) => {
    const i = Math.floor((x - x0) / CELL), k = Math.floor((z - z0) / CELL);
    return i < 0 || k < 0 || i >= nx || k >= nz ? -1 : k * nx + i;
  };

  /** Would a body of radius r standing at (x, z) be inside something? */
  function hits(x: number, z: number, r: number) {
    const i0 = Math.floor((x - r - x0) / CELL), i1 = Math.floor((x + r - x0) / CELL);
    const k0 = Math.floor((z - r - z0) / CELL), k1 = Math.floor((z + r - z0) / CELL);
    if (i0 < 0 || k0 < 0 || i1 >= nx || k1 >= nz) return true;
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      if (!solid[k * nx + i]) continue;
      const cx = x0 + (i + 0.5) * CELL - x, cz = z0 + (k + 0.5) * CELL - z;
      if (cx * cx + cz * cz < r * r) return true;
    }
    return false;
  }

  /**
   * A gate shut on top of him, and nudging can't get out of the middle of a block: go straight out by
   * the nearest side that can be reached without crossing anything else (a wall).
   */
  function escape(p: { x: number; z: number }, r: number) {
    let ways = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let d = CELL; d < 3 && ways.length; d += CELL) {
      ways = ways.filter(([ux, uz]) => { const n = cell(p.x + ux * d, p.z + uz * d); return n >= 0 && solid[n] === gated[n]; });
      const way = ways.find(([ux, uz]) => !hits(p.x + ux * d, p.z + uz * d, r * 0.9));
      if (way) { p.x += way[0] * d; p.z += way[1] * d; return; }
    }
  }

  /**
   * Push a body of radius r at p out of whatever it overlaps: out of the deepest solid cell, a few
   * times over. Run after every move, this slides along walls and round corners. False if it is still stuck.
   */
  function resolve(p: { x: number; z: number }, r: number) {
    const under = cell(p.x, p.z);
    if (under >= 0 && gated[under]) escape(p, r);
    for (let iter = 0; iter < 6; iter++) {
      const i0 = Math.max(0, Math.floor((p.x - r - x0) / CELL)), i1 = Math.min(nx - 1, Math.floor((p.x + r - x0) / CELL));
      const k0 = Math.max(0, Math.floor((p.z - r - z0) / CELL)), k1 = Math.min(nz - 1, Math.floor((p.z + r - z0) / CELL));
      let best = r, bx = 0, bz = 0;
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
        if (!solid[k * nx + i]) continue;
        const dx = p.x - (x0 + (i + 0.5) * CELL), dz = p.z - (z0 + (k + 0.5) * CELL), d = Math.hypot(dx, dz);
        if (d < best && d > 1e-6) { best = d; bx = dx / d; bz = dz / d; }
      }
      if (best >= r) break;
      p.x += bx * (r - best + 1e-3);
      p.z += bz * (r - best + 1e-3);
    }
    p.x = Math.min(bounds.x1 - r, Math.max(x0 + r, p.x));
    p.z = Math.min(bounds.z1 - r, Math.max(z0 + r, p.z));
    return !hits(p.x, p.z, r * 0.9);
  }

  const p = new THREE.Vector3();
  return {
    hits,
    resolve,

    /** Something that isn't part of the room stands at (x, z), `r` wide. Returns what takes it away again. */
    block(x: number, z: number, r: number) {
      const taken: number[] = [];
      for (let dz = -r; dz <= r; dz += CELL) for (let dx = -r; dx <= r; dx += CELL) {
        const n = dx * dx + dz * dz > r * r ? -1 : cell(x + dx, z + dz);
        if (n >= 0) { solid[n]++; taken.push(n); }
      }
      return () => { for (const n of taken.splice(0)) solid[n]--; };
    },

    /** What a lock shuts off (map.ts GATES), open to begin with. Shut, nobody walks through and the camera stays this side. */
    gate(rect: Rect) {
      const cells: number[] = [];
      each(rect, n => { cells.push(n); });
      let closed = false;
      return {
        shut(v: boolean) {
          if (v === closed) return;
          closed = v;
          for (const n of cells) { solid[n] += v ? 1 : -1; gated[n] += v ? 1 : -1; }
        },
      };
    },

    /** How far (0..1) along from → to a camera can go and stay `pad` clear of walls, ceiling and furniture. */
    reach(from: THREE.Vector3, to: THREE.Vector3, pad: number) {
      const len = from.distanceTo(to);
      const steps = Math.max(1, Math.ceil(len / (CELL * 0.5)));
      for (let s = 1; s <= steps; s++) {
        p.lerpVectors(from, to, s / steps);
        let blocked = p.y > ceiling - pad || p.x < x0 + pad || p.x > bounds.x1 - pad || p.z < z0 + pad || p.z > bounds.z1 - pad;
        for (let j = 0; j < 9 && !blocked; j++) {         // the cell and its neighbours: a few cm of margin
          const n = cell(p.x + ((j % 3) - 1) * CELL, p.z + (Math.floor(j / 3) - 1) * CELL);
          if (n < 0) continue;
          const h = head[n];                              // in a doorway, under the lintel is clear
          blocked = (gated[n] > 0 && p.y - pad < GATE) || (top[n] > p.y - pad && (!h || (p.y > h - pad && top[n] > h - 0.01)));
        }
        if (blocked) return Math.max(0, (s - 1) / steps - pad / len);
      }
      return 1;
    },

    /** The free spot nearest (x, z) for a body of radius r, searching outward up to 3 m. */
    nearestFree(x: number, z: number, r: number) {
      for (let ring = 0; ring * CELL < 3; ring++) {
        for (let k = -ring; k <= ring; k++) for (let i = -ring; i <= ring; i++) {
          if (Math.max(Math.abs(i), Math.abs(k)) !== ring) continue;
          const px = x + i * CELL, pz = z + k * CELL;
          if (!hits(px, pz, r)) return { x: px, z: pz };
        }
      }
      return { x, z };
    },
  };
}

export type FloorGrid = ReturnType<typeof createFloorGrid> extends Generator<unknown, infer G> ? G : never;
