import * as THREE from "three";
import { glow } from "@/lib/three/kit";
import type { Surfaces } from "@/lib/three/surfaces";

/*
 * What you see through the office windows: one 360° photograph, on a piece of a sphere round the middle of
 * the windows. Only the half in front of the glass is in the file (scripts/bake-view.mjs), so it costs one
 * draw call and no more memory than it needs. The layout below is the same in the script.
 */

const MID = new THREE.Vector3(-1.15, 1.6, -12.6);   // middle of the windows, at eye level
const R = 41;                        // far off, yet inside the camera's far plane from anywhere in the room
const GLOW = 1.12;                   // outdoors is a little brighter than the room
/** degrees to either side of straight out */
const SWEEP = 100;
/** [elevation in degrees, row of the picture from its top]: sharp round the horizon, coarser in the sky and straight down */
const BANDS = [[60, 0], [20, 96], [-35, 796], [-80, 1024]] as const;
const HEIGHT = 1024;
const STEP = 10;                     // degrees between the mesh's corners

/** the mesh that shows the picture, for /dev/view to find */
export const VIEW = "view";

/** v in the picture (0 at its foot) for an elevation; beyond both ends the edge just carries on */
function v(el: number) {
  const i = Math.max(1, BANDS.findIndex(([e]) => e <= el)), [e0, y0] = BANDS[i - 1], [e1, y1] = BANDS[i];
  return 1 - (y0 + ((y1 - y0) * (e0 - el)) / (e0 - e1)) / HEIGHT;
}

export function createExteriorKit(surfaces: Surfaces) {
  const photo = surfaces.picture("view.jpg"), rad = THREE.MathUtils.degToRad;
  const rows = [85, ...Array.from({ length: 13 }, (_, i) => 60 - i * STEP), -35, -70, -80, -88].sort((a, b) => a - b), cols = (2 * SWEEP) / STEP;
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (const el of rows) for (let i = 0; i <= cols; i++) {
    const az = i * STEP - SWEEP, flat = R * Math.cos(rad(el));
    pos.push(MID.x + flat * Math.sin(rad(az)), MID.y + R * Math.sin(rad(el)), MID.z - flat * Math.cos(rad(az)));
    uv.push(i / cols, v(THREE.MathUtils.clamp(el, -80, 60)));
  }
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, above = a + cols + 1;
    index.push(a, a + 1, above, a + 1, above + 1, above);        // facing in
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);

  const view = glow(GLOW, photo);
  view.depthWrite = false;             // it stays "infinitely far" for the shading passes, which skip that
  const mesh = new THREE.Mesh(geometry, view), group = new THREE.Group();
  mesh.name = VIEW;
  mesh.renderOrder = 1;                // after the office, so only what shows through the glass is painted
  mesh.matrixAutoUpdate = false;
  group.add(mesh);
  return { group, materials: { view } as Record<string, THREE.Material>, textures: [photo] };
}
