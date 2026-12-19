import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** A floor area in metres. */
export interface Bounds { x0: number; x1: number; z0: number; z1: number }

/** Footprints for baked floor shadows and light pools (see bake.ts). */
export interface Layout {
  rects: { x: number; z: number; w: number; d: number; dark: number; blur: number }[];
  circles: { x: number; z: number; r: number; dark: number; blur: number }[];
  lights: { x: number; z: number }[];
}

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const cyl = (r1: number, r2: number, h: number, s = 16) => new THREE.CylinderGeometry(r1, r2, h, s);
export const rbox = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r);
export const lathe = (pts: [number, number][], s = 48) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), s);

const ONE = V(1, 1, 1);
const euler = new THREE.Euler(), quat = new THREE.Quaternion();
const frame = (x: number, y: number, z: number, rx: number, ry: number, rz: number) =>
  new THREE.Matrix4().compose(V(x, y, z), quat.setFromEuler(euler.set(rx, ry, rz)), ONE);

/**
 * Collects static geometry and merges it into one mesh per material, so a whole room
 * costs a handful of draw calls. Also records footprints for the baked floor shadows.
 */
export class Builder {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private parent = new THREE.Matrix4();
  readonly layout: Layout = { rects: [], circles: [], lights: [] };

  /** Run `fn` in a local frame moved to (x, y, z) and turned by `ry`. */
  at(x: number, y: number, z: number, ry: number, fn: () => void) {
    const prev = this.parent;
    this.parent = prev.clone().multiply(frame(x, y, z, 0, ry, 0));
    fn();
    this.parent = prev;
  }

  put(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    g.applyMatrix4(this.parent.clone().multiply(frame(x, y, z, rx, ry, rz)));
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
    const list = this.buckets.get(mat) ?? [];
    list.push(g);
    this.buckets.set(mat, list);
  }

  private world(x: number, z: number) { return V(x, 0, z).applyMatrix4(this.parent); }

  /** A shadow footprint on the floor, in the current local frame. */
  rect(x: number, z: number, w: number, d: number, dark: number, blur: number) {
    const p = this.world(x, z);
    this.layout.rects.push({ x: p.x, z: p.z, w, d, dark, blur });
  }
  circle(x: number, z: number, r: number, dark: number, blur: number) {
    const p = this.world(x, z);
    this.layout.circles.push({ x: p.x, z: p.z, r, dark, blur });
  }

  /** Merge everything collected so far and add it to `parent` (a scene, or a group that moves). */
  bake(parent: THREE.Object3D) {
    for (const [mat, geos] of this.buckets) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      for (const g of geos) g.dispose();
      const lit = !(mat as THREE.MeshBasicMaterial).isMeshBasicMaterial;
      mesh.castShadow = mesh.receiveShadow = lit;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    this.buckets.clear();
  }
}
