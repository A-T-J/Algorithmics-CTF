import * as THREE from "three";

export const blend = (k: number, dt: number) => 1 - Math.exp(-k * dt);
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const P = (x: number, z: number) => new THREE.Vector3(x, 0, z);

/** Walks `root` along points on the floor, turning into each leg and slowing into the last one. */
export function createWalker(root: THREE.Object3D) {
  let pts: THREE.Vector3[] = [], pace = 1.3, face: number | null = null, v = 0;

  return {
    /** m/s right now */
    get speed() { return v; },
    get arrived() { return !pts.length; },
    /** through `path` at `speed`, then turn to `turn` (radians, the model faces +z) */
    go(path: THREE.Vector3[], speed: number, turn: number | null = null) { pts = [...path]; pace = speed; face = turn; },
    /** turn on the spot */
    turnTo(a: number) { face = a; },
    place(x: number, z: number, a: number) {
      pts = []; face = null; v = 0;
      root.position.set(x, 0, z);
      root.rotation.y = a;
    },
    update(dt: number) {
      const to = pts[0], p = root.position;
      if (!to) {
        v += -v * blend(12, dt);
        if (face !== null) root.rotation.y += wrap(face - root.rotation.y) * blend(7, dt);
        return;
      }
      const dx = to.x - p.x, dz = to.z - p.z, left = Math.hypot(dx, dz), last = pts.length === 1;
      v += ((last ? Math.min(pace, 0.4 + left * 3) : pace) - v) * blend(8, dt);
      const step = Math.min(v * dt, left);
      if (left > 1e-4) {
        p.x += (dx / left) * step;
        p.z += (dz / left) * step;
        root.rotation.y += wrap(Math.atan2(dx, dz) - root.rotation.y) * blend(8, dt);
      }
      if (left - step < (last ? 0.01 : 0.18)) pts.shift();    // corners are cut a little
    },
  };
}
