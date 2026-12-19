import * as THREE from "three";
import { box, Builder, cyl, lathe } from "@/lib/three/builder";
import { glow } from "@/lib/three/kit";
import { paint } from "@/lib/three/paint";
import type { Materials } from "@/lib/office/materials";

/*
 * Suspended ceiling: 600 mm exposed T-bar grid, 600 x 1200 louvred troffers, supply diffusers, return
 * grilles, pendant sprinklers, smoke detectors, an EXIT sign. Everything hangs at or just below y = h;
 * the tile plane itself (drawn elsewhere, at y = h) sits on top of the grid flanges.
 * Layout is all derived from the troffer positions so the grid, fixtures and tiles stay aligned.
 */

const P = 0.6;          // grid module
const TW = 0.024;       // T-bar flange width
const FT = 0.003;       // flange thickness (a few mm below the tile plane)

export function createCeilingKit() {
  // Parabolic louvre seen from below: 6 x 12 cells, each bright in the middle and falling off to the blades.
  const louvre = paint(192, 384, (g, w, h) => {
    g.fillStyle = "#6a6a6a";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 12; j++) {
      const cx = i * 32 + 16, cy = j * 32 + 16;
      const r = g.createRadialGradient(cx, cy, 2, cx, cy, 22);
      r.addColorStop(0, "#ffffff");
      r.addColorStop(0.55, "#e4e4e4");
      r.addColorStop(1, "#9a9a9a");
      g.fillStyle = r;
      g.fillRect(i * 32 + 2, j * 32 + 2, 28, 28);
    }
  });
  const exit = paint(256, 160, (g, w, h) => {
    g.fillStyle = "#0b8a3c";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#eafff0";
    g.font = "bold 104px Arial, Helvetica, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("EXIT", w / 2, h / 2 + 6);
  });
  return {
    materials: {
      tbar: new THREE.MeshStandardMaterial({ color: 0xeeeeec, roughness: 0.42, metalness: 0.12 }), // white-enamelled steel
      louvre: glow(4.2, louvre),
      exit: glow(2.4, exit),
    },
    textures: [louvre, exit] as THREE.Texture[],
  };
}

/** Wrap a position onto the first grid line at or after `lo`. */
const firstLine = (g: number, lo: number) => g + Math.ceil((lo - g) / P - 1e-6) * P;
const linesIn = (g: number, lo: number, hi: number) => {
  const out: number[] = [];
  for (let v = firstLine(g, lo + 0.02); v < hi - 0.02; v += P) out.push(v);
  return out;
};

export function suspendedCeiling(
  b: Builder, M: Materials, kit: ReturnType<typeof createCeilingKit>,
  room: { x0: number; x1: number; z0: number; z1: number; h: number },
  xs: number[], zs: number[],
): void {
  const { x0, x1, z0, z1, h } = room;
  const { tbar, louvre, exit } = kit.materials;
  const yF = h - FT / 2 - 0.001;                  // flange centre: 1 mm clear of the tile plane so nothing z-fights
  // A troffer replaces two tiles, so its edges are grid lines: that fixes the whole grid.
  const gx = xs[0] - P / 2, gz = zs[0] - P;
  const xl = linesIn(gx, x0, x1), zl = linesIn(gz, z0, z1);

  /* ---- T-bar grid: mains along z, cross tees between them (cross tees under a troffer's middle are left out) ---- */
  for (const x of xl) b.put(box(TW, FT, z1 - z0), tbar, x, yF, (z0 + z1) / 2);
  const edges = [x0, ...xl, x1];
  for (const z of zl) for (let i = 0; i < edges.length - 1; i++) {
    const a = edges[i], c = edges[i + 1], cx = (a + c) / 2;
    if (xs.some(x => Math.abs(x - cx) < 0.01) && zs.some(t => Math.abs(t - z) < 0.01)) continue;
    b.put(box(c - a - TW, FT, TW), tbar, cx, yF, z);
  }

  /* ---- wall angle: 25 mm shelf under the tile edge plus a 22 mm leg up the wall ---- */
  const wx = x1 - x0, wz = z1 - z0 - 0.05, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  for (const [z, s] of [[z0, 1], [z1, -1]] as const) {
    b.put(box(wx, FT, 0.025), tbar, mx, yF, z + s * 0.0125);
    b.put(box(wx, 0.022, 0.002), tbar, mx, h - 0.011, z + s * 0.001);
  }
  for (const [x, s] of [[x0, 1], [x1, -1]] as const) {
    b.put(box(0.025, FT, wz), tbar, x + s * 0.0125, yF, mz);
    b.put(box(0.002, 0.022, wz), tbar, x + s * 0.001, h - 0.011, mz);
  }

  /* ---- troffers: 2 cm flange ring, 4.5 cm deep recess, louvre blades under a lit face ---- */
  const D = 0.05;                                   // recess depth below the ceiling
  for (const x of xs) for (const z of zs) {
    const fy = h - 0.0055;
    for (const s of [-1, 1]) {
      b.put(box(0.02, 0.004, 1.196), tbar, x + s * 0.288, fy, z);        // flange ring (outer 596 x 1196)
      b.put(box(0.556, 0.004, 0.02), tbar, x, fy, z + s * 0.588);
      b.put(box(0.003, D - 0.004, 1.156), tbar, x + s * 0.2785, h - 0.004 - (D - 0.004) / 2, z);   // recess walls
      b.put(box(0.556, D - 0.004, 0.003), tbar, x, h - 0.004 - (D - 0.004) / 2, z + s * 0.5785);
    }
    const face = new THREE.PlaneGeometry(0.556, 1.156);
    b.put(face, louvre, x, h - 0.014, z, 0, Math.PI / 2);                // lit face, lamps sit above the blades
    for (let i = 1; i < 6; i++) b.put(box(0.002, D - 0.014, 1.156), tbar, x - 0.278 + (i * 0.556) / 6, h - 0.014 - (D - 0.014) / 2, z);
    for (let j = 1; j < 12; j++) b.put(box(0.556, D - 0.014, 0.002), tbar, x, h - 0.014 - (D - 0.014) / 2, z - 0.578 + (j * 1.156) / 12);
    b.layout.lights.push({ x, z });
  }

  /* Tile centres in the gaps between lights: x + 0.6 / 1.2 / 1.8 across, z - 0.9 / 1.5 along. */
  const gapsX = xs.slice(0, -1), gapsZ = zs.slice(0, -1);

  /* ---- supply diffusers (stepped, centre lowest) in alternate gaps; slotted returns in some of the others ---- */
  gapsX.forEach((gxp, i) => gapsZ.forEach((gzp, j) => {
    if ((i + j) % 2 === 0) diffuser(gxp + 1.2, gzp - 0.9);
    else if (j % 2 === 1) returnGrille(gxp + 1.2, gzp - 0.9);
  }));

  function diffuser(x: number, z: number) {
    b.put(box(0.596, 0.004, 0.596), tbar, x, h - 0.0055, z);              // outer frame plate
    const sizes = [0.57, 0.43, 0.29, 0.15];
    sizes.forEach((s, k) => {
      const bottom = h - 0.008 - 0.01 * k;
      if (k > 0) b.put(box(s + 0.014, 0.003, s + 0.014), M.black, x, bottom + 0.01 - 0.0008 + 0.0015, z); // shadow gap around each step
      b.put(box(s, 0.012, s), tbar, x, bottom + 0.006, z);
    });
  }

  function returnGrille(x: number, z: number) {
    b.put(box(0.55, 0.004, 0.55), M.black, x, h - 0.009, z);               // dark duct behind the slats
    for (const s of [-1, 1]) {
      b.put(box(0.03, 0.006, 0.596), tbar, x + s * 0.283, h - 0.007, z);
      b.put(box(0.536, 0.006, 0.03), tbar, x, h - 0.007, z + s * 0.283);
    }
    for (let k = 0; k < 9; k++)                                             // slats tilted 30 deg so you cannot see straight in
      b.put(box(0.536, 0.003, 0.04), tbar, x, h - 0.015, z - 0.216 + k * 0.054, 0, 0.5);
  }

  /* ---- pendant sprinklers: escutcheon, body, two frame arms, deflector; one per 2.4 m cell ---- */
  for (const x of xs) for (const z of zs) {
    const sx = x + 0.6, sz = z - 1.5;
    if (sx > x1 - 0.2 || sz < z0 + 0.2) continue;
    b.put(cyl(0.03, 0.03, 0.005, 12), tbar, sx, h - 0.0055, sz);
    b.put(cyl(0.007, 0.007, 0.03, 6), M.steelLight, sx, h - 0.023, sz);
    for (const s of [-1, 1]) b.put(box(0.003, 0.03, 0.003), M.steelLight, sx + s * 0.012, h - 0.026, sz);
    b.put(cyl(0.02, 0.02, 0.002, 10), M.steelLight, sx, h - 0.043, sz);
  }

  /* ---- smoke detectors: shallow white domes ---- */
  const dome = [[0, -0.034], [0.02, -0.033], [0.05, -0.026], [0.065, -0.012], [0.065, 0]] as [number, number][];
  for (const [i, j] of [[0, 1], [1, 3], [2, 0], [2, 4]]) {
    if (i >= gapsX.length || j >= gapsZ.length) continue;
    b.put(lathe(dome, 16), tbar, gapsX[i] + 1.8, h, gapsZ[j] - 0.9);
  }

  /* ---- EXIT sign over the main aisle: ceiling canopy, two rods, double-sided lit face ---- */
  const ex = xs[Math.min(1, xs.length - 1)], ez = zs[Math.min(2, zs.length - 1)] - 1.2;  // middle of a gap between rows
  const top = h - 0.25;
  b.put(box(0.12, 0.012, 0.04), tbar, ex, h - 0.0075, ez);
  for (const s of [-1, 1]) b.put(cyl(0.004, 0.004, 0.25, 6), M.steelLight, ex + s * 0.1, h - 0.125, ez);
  b.put(box(0.3, 0.18, 0.05), tbar, ex, top - 0.09, ez);
  for (const s of [-1, 1]) b.put(new THREE.PlaneGeometry(0.27, 0.15), exit, ex, top - 0.09, ez + s * 0.0255, s > 0 ? 0 : Math.PI);

  // the tile plane (one 0.6 m tile per texture repeat, starting at x0/z0) slides so its seams sit on the grid
  for (const t of [M.ceil.map, M.ceil.normalMap]) t?.offset.set(-(xl[0] - x0) / P, -(zl[0] - z0) / P);
}
