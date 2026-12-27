import * as THREE from "three";
import { box, cyl, type Builder } from "@/lib/three/builder";
import type { Materials } from "../materials";

/**
 * One system-furniture cubicle (Action Office style): three framed fabric panels, a cantilevered
 * worktop, a steel pedestal and a beige mid-tower.
 *
 * Frame: origin on the floor, desk front edge at z = 0, the sitter at +z facing -z.
 * Worktop x in [-0.8, 0.8], z in [-0.75, 0]; back panel at z = -0.8; side panels at x = +-0.83
 * spanning z in [-0.83, 0.67]. Panels are 0.055 thick, 1.25 high.
 *
 * Bevels: RoundedBoxGeometry costs ~300 triangles, so edges here come from small extruded profiles
 * (`slab` = chamfered/rounded block, `ring` = frame with a window, `cap` = round-topped rail),
 * 28-90 triangles each. Their UVs are rewritten (see `fixUV`) so the steel AO map darkens the
 * bottom of every piece, which is what makes drawer gaps and frame edges read as contact shadow.
 */
export type Detail = "hero" | "bg";
export const DESK_TOP = 0.74;
export const PANEL_H = 1.25;

const T = 0.055;               // panel thickness
const KICK = 0.07;             // base raceway height
const CAP = 0.04;              // top cap rail height
const F = 0.025;               // visible steel frame width around the fabric
const HF = PANEL_H - KICK - CAP;   // height of the frame between raceway and cap
const WALL = 0.83;             // side panel centre |x|
const BACK = -0.8;             // back panel centre z
const SIDE_Z = -0.08, SIDE_L = 1.5;   // side panel centre z and length
const BACK_L = 2 * (WALL - T / 2);    // back panel runs between the side panels' inner faces
const UNDER = 0.708;           // underside of the worktop

/* ---------- geometry helpers ---------- */

/** Rounded-rectangle outline centred on the origin. */
function rect<P extends THREE.Path>(p: P, w: number, h: number, r = 0): P {
  const x = w / 2, y = h / 2, H = Math.PI / 2;
  if (r <= 0) { p.moveTo(-x, -y); p.lineTo(x, -y); p.lineTo(x, y); p.lineTo(-x, y); p.closePath(); return p; }
  p.moveTo(-x + r, -y); p.lineTo(x - r, -y); p.absarc(x - r, -y + r, r, -H, 0, false);
  p.lineTo(x, y - r); p.absarc(x - r, y - r, r, 0, H, false);
  p.lineTo(-x + r, y); p.absarc(-x + r, y - r, r, H, 2 * H, false);
  p.lineTo(-x, -y + r); p.absarc(-x + r, -y + r, r, 2 * H, 3 * H, false);
  p.closePath(); return p;
}

/** Texture coords per piece: v = height 0..1 on side faces (steel AO darkens the bottom), u along the face. */
function fixUV(g: THREE.BufferGeometry) {
  g.computeBoundingBox();
  const bb = g.boundingBox!, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const t = (v: number, a: number, c: number) => (v - a) / (c - a || 1);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Math.abs(n.getY(i)) > 0.7) uv.setXY(i, t(x, bb.min.x, bb.max.x), t(z, bb.min.z, bb.max.z));
    else uv.setXY(i, Math.abs(n.getX(i)) > Math.abs(n.getZ(i)) ? t(z, bb.min.z, bb.max.z) : t(x, bb.min.x, bb.max.x), t(y, bb.min.y, bb.max.y));
  }
  return g;
}

const extrude = (s: THREE.Shape, depth: number, c: number) =>
  new THREE.ExtrudeGeometry(s, { depth, curveSegments: 1, steps: 1, bevelEnabled: c > 0, bevelSize: c, bevelThickness: c, bevelSegments: 1 });

/** Block w x h x d with a `c` chamfer on every edge and optional corner radius `r` on the w x h outline. */
function slab(w: number, h: number, d: number, c = 0.002, r = 0) {
  const g = extrude(rect(new THREE.Shape(), w - 2 * c, h - 2 * c, Math.max(r - c, 0)), d - 2 * c, c);
  return fixUV(g.translate(0, 0, -(d - 2 * c) / 2));
}

/** Panel frame: a slab with a window of (w-2f) x (h-2f). The hole is drawn c larger because the bevel shrinks it. */
function ring(w: number, h: number, f: number, d: number, r: number, c = 0.002) {
  const s = rect(new THREE.Shape(), w - 2 * c, h - 2 * c, r);
  s.holes.push(rect(new THREE.Path(), w - 2 * f + 2 * c, h - 2 * f + 2 * c));
  return fixUV(extrude(s, d - 2 * c, c).translate(0, 0, -(d - 2 * c) / 2));
}

/** Cap rail along x: flat underside, round top, centred on its own height. */
function cap(len: number, w: number, h: number, r: number) {
  const x = w / 2, y = h / 2, H = Math.PI / 2, s = new THREE.Shape();
  s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, H, false);
  s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, H, 2 * H, false); s.closePath();
  return fixUV(extrude(s, len, 0).translate(0, 0, -len / 2).rotateY(H));
}

/* ---------- panel ---------- */

/**
 * A panel lying along local x, centred on the origin, thickness along z. Fabric sits 5 mm inside
 * a steel frame (so the frame reads as a slim border), on a dark raceway, under a round cap rail.
 * `free` puts a trim strip on the +x end, where the panel stops in open air.
 */
function panel(b: Builder, M: Materials, L: number, o: { hero: boolean; free?: boolean; capL: number }) {
  const yc = KICK + HF / 2;
  b.put(ring(L, HF, F, T, o.hero ? 0.004 : 0), M.steel, 0, yc, 0);
  // slightly larger than the window so its edge tucks under the frame; uv v runs 0..1 bottom to top
  b.put(box(L - 2 * F + 0.004, HF - 2 * F + 0.004, T - 0.01), M.fabric, 0, yc, 0);
  b.put(o.hero ? slab(L, KICK, T + 0.008, 0.003) : box(L, KICK, T + 0.008), M.skirting, 0, KICK / 2, 0);
  b.put(cap(o.capL, T + 0.014, CAP, 0.015), M.steelLight, 0, PANEL_H - CAP / 2, 0);
  if (o.free) b.put(slab(0.022, HF, T + 0.008, 0.002), M.steelLight, L / 2 - 0.009, yc, 0);
}

/** Duplex outlet in the raceway: plate, two sockets, a screw. Faces +z at z. */
function outlet(b: Builder, M: Materials, x: number, z: number) {
  b.put(slab(0.078, 0.05, 0.005, 0.001), M.beige, x, KICK / 2, z + 0.0025);
  for (const s of [-1, 1]) {
    b.put(box(0.022, 0.026, 0.002), M.black, x + s * 0.02, KICK / 2, z + 0.0055);
    b.put(box(0.002, 0.008, 0.001), M.alu, x + s * 0.02 - 0.004, KICK / 2 + 0.003, z + 0.0065);
    b.put(box(0.002, 0.008, 0.001), M.alu, x + s * 0.02 + 0.004, KICK / 2 + 0.003, z + 0.0065);
  }
  b.put(cyl(0.003, 0.003, 0.002, 6), M.alu, x, KICK / 2, z + 0.0055, 0, Math.PI / 2);
}

/* ---------- worktop and supports ---------- */

function worktop(b: Builder, M: Materials, hero: boolean, ped: number) {
  // PVC-banded core, then the laminate sheet 2 mm inset on top: reads as the dark edge band around the front and ends
  b.put(slab(1.6, 0.03, 0.75, 0.003), M.edge, 0, UNDER + 0.015, -0.375);
  b.put(slab(1.596, 0.014, 0.746, 0.0015), M.laminate, 0, DESK_TOP - 0.007, -0.375 - 0.002);
  // modesty panel under the back edge, 12 mm sheet hung from the worktop
  b.put(slab(1.5, 0.27, 0.012, 0.002), M.steel, 0, UNDER - 0.135, -0.72);
  // slim leg at the free front corner (the pedestal carries the other side)
  const lx = -ped * 0.775;
  b.put(hero ? slab(0.04, UNDER - 0.008, 0.04, 0.002, 0.004) : box(0.04, UNDER - 0.008, 0.04), M.steel, lx, 0.008 + (UNDER - 0.008) / 2, -0.04);
  b.put(cyl(0.021, 0.024, 0.008, hero ? 12 : 6), M.rubber, lx, 0.004, -0.04);
  if (!hero) return;
  // cantilever brackets: hook plate on the back panel, arm under the worktop, diagonal brace
  const len = Math.hypot(0.32, 0.125), tilt = -Math.atan2(0.125, 0.32);
  for (const x of [-0.25, 0.25]) {
    b.put(box(0.05, 0.14, 0.004), M.steel, x, 0.64, BACK + T / 2 + 0.002);
    b.put(box(0.04, 0.006, 0.34), M.steel, x, UNDER - 0.003, -0.6);
    b.put(box(0.02, 0.006, len), M.steel, x, 0.6425, -0.61, 0, tilt);
  }
  // cable grommet near the back right: collar with a dark opening
  b.put(slab(0.07, 0.07, 0.005, 0.0012, 0.033).rotateX(-Math.PI / 2), M.charcoal, 0.6, DESK_TOP + 0.0025, -0.62);
  b.put(cyl(0.022, 0.022, 0.001, 16), M.black, 0.6, DESK_TOP + 0.0054, -0.62);
}

/** Pedestal: plinth, steel carcass, black reveal behind 3 drawer fronts (box, box, file) with 4 mm gaps. */
function pedestal(b: Builder, M: Materials, hero: boolean, sx: number) {
  const px = sx * 0.52, FZ = -0.019;           // front face 1.9 cm behind the worktop edge
  b.put(box(0.38, 0.045, 0.56), M.skirting, px, 0.0225, -0.33);
  b.put(hero ? slab(0.4, UNDER - 0.045, 0.58, 0.003) : box(0.4, UNDER - 0.045, 0.58), M.steel, px, 0.045 + (UNDER - 0.045) / 2, -0.33);
  const drawers: [number, number][] = [[0.536, 0.686], [0.382, 0.532], [0.058, 0.378]];
  if (!hero) {   // grooves only
    for (const y of [0.534, 0.38]) b.put(box(0.39, 0.004, 0.003), M.black, px, y, -0.0185);
    return;
  }
  b.put(box(0.394, 0.636, 0.001), M.black, px, 0.372, -0.0385);
  for (const [y0, y1] of drawers) b.put(slab(0.388, y1 - y0, 0.018, 0.0015, 0.004), M.steel, px, (y0 + y1) / 2, FZ - 0.009);
  // aluminium bar pulls on standoffs
  for (const [i, w] of [[0, 0.12], [1, 0.12], [2, 0.18]] as const) {
    const y = i < 2 ? drawers[i][1] - 0.05 : drawers[2][1] - 0.04;
    b.put(slab(w, 0.011, 0.012, 0.002, 0.004), M.alu, px, y, FZ + 0.0105);
    for (const s of [-1, 1]) b.put(box(0.008, 0.008, 0.007), M.alu, px + s * (w / 2 - 0.012), y, FZ + 0.0035 - 0.0005);
  }
  // cylinder lock, top right of the top drawer
  b.put(cyl(0.0085, 0.0085, 0.004, 14), M.alu, px + 0.15, 0.665, FZ - 0.0005, 0, Math.PI / 2);
  b.put(box(0.0015, 0.007, 0.001), M.black, px + 0.15, 0.665, FZ + 0.0027);
}

/** The desk on its own, with no walls round it: worktop, drawers, tower. The cubicle's frame. */
export function loneDesk(b: Builder, M: Materials) {
  worktop(b, M, false, -1);
  pedestal(b, M, true, -1);
  tower(b, M, false, 0.5);
}

/* ---------- beige tower ---------- */

function tower(b: Builder, M: Materials, hero: boolean, tx: number) {
  const tz = -0.35, y0 = 0.012, h = 0.42, zF = tz + 0.2145;   // zF: front face of the bezel
  b.put(slab(0.19, h, 0.416, 0.003, hero ? 0.008 : 0), M.beige, tx, y0 + h / 2, tz - 0.007);
  if (!hero) { b.put(box(0.15, 0.04, 0.002), M.beige2, tx, 0.395, tz + 0.216); return; }
  b.put(slab(0.192, h + 0.002, 0.014, 0.002, 0.008), M.beige, tx, y0 + h / 2, tz + 0.2075);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.put(cyl(0.016, 0.018, 0.012, 8), M.rubber, tx + sx * 0.07, 0.006, tz + sz * 0.17);
  // a drive bay: dark reveal behind a door that stands 3.5 mm proud
  const bay = (y: number, w: number, hh: number, mat = M.beige) => {
    b.put(box(w + 0.004, hh + 0.004, 0.002), M.black, tx, y, zF + 0.0005);
    b.put(slab(w, hh, 0.004, 0.0008), mat, tx, y, zF + 0.0015);
  };
  bay(0.395, 0.15, 0.042);                                  // 5.25" CD-ROM: tray line, eject button
  b.put(box(0.134, 0.0018, 0.001), M.charcoal, tx, 0.403, zF + 0.0037);
  b.put(slab(0.018, 0.008, 0.004, 0.0008), M.beige2, tx + 0.048, 0.382, zF + 0.0045);
  bay(0.349, 0.15, 0.042); bay(0.303, 0.15, 0.042);         // blank covers
  bay(0.256, 0.1, 0.034);                                   // 3.5" floppy: slot and eject button
  b.put(box(0.032, 0.003, 0.001), M.black, tx - 0.01, 0.2625, zF + 0.0037);
  b.put(slab(0.014, 0.006, 0.004, 0.0008), M.beige2, tx + 0.03, 0.245, zF + 0.0045);
  // power, reset, LEDs
  b.put(box(0.026, 0.026, 0.002), M.black, tx - 0.045, 0.16, zF + 0.0005);
  b.put(slab(0.02, 0.02, 0.006, 0.001, 0.003), M.beige2, tx - 0.045, 0.16, zF + 0.002);
  b.put(slab(0.01, 0.01, 0.004, 0.0008), M.beige2, tx + 0.055, 0.16, zF + 0.0015);
  b.put(box(0.006, 0.0035, 0.002), M.ledGreen, tx + 0.012, 0.165, zF + 0.0008);
  b.put(box(0.006, 0.0035, 0.002), M.ledAmber, tx + 0.028, 0.165, zF + 0.0008);
  for (let i = 0; i < 6; i++) b.put(box(0.12, 0.0035, 0.0015), M.charcoal, tx, 0.04 + i * 0.009, zF + 0.0003);   // intake vent slots
}

/* ---------- the cubicle ---------- */

/** One cubicle's furniture. Shared walls: pass left/right = false when the neighbour already built that side panel. */
export function cubicle(b: Builder, M: Materials, o: { detail: Detail; left?: boolean; right?: boolean; pedestal?: "left" | "right"; tower?: boolean }) {
  const hero = o.detail === "hero", ped = o.pedestal === "right" ? 1 : -1;
  const sides = [o.left !== false ? -1 : 0, o.right !== false ? 1 : 0].filter(Boolean);

  // back panel sits between the side panels; its cap stops 6 mm short so the side caps own the corner
  b.at(0, 0, BACK, 0, () => panel(b, M, BACK_L, { hero, capL: BACK_L - 0.012 }));
  b.rect(0, BACK, 1.7, 0.06, 0.6, 0.05); b.rect(0, BACK, 1.7, 0.06, 0.22, 0.32);
  for (const s of sides) {
    b.at(s * WALL, 0, SIDE_Z, -Math.PI / 2, () => panel(b, M, SIDE_L, { hero, free: true, capL: SIDE_L }));
    // connector post proud of both skins at the back corner, hiding the butt joints
    b.put(hero ? slab(0.064, HF, 0.064, 0.003) : box(0.064, HF, 0.064), M.steel, s * WALL, KICK + HF / 2, BACK);
    b.rect(s * WALL, SIDE_Z, 0.06, 1.54, 0.6, 0.05); b.rect(s * WALL, SIDE_Z, 0.06, 1.54, 0.22, 0.32);
  }
  if (hero) { outlet(b, M, 0.15, BACK + T / 2 + 0.004); outlet(b, M, 0.55, BACK + T / 2 + 0.004); }

  worktop(b, M, hero, ped);
  b.rect(0, -0.375, 1.6, 0.75, 0.38, 0.28);
  pedestal(b, M, hero, ped);
  b.rect(ped * 0.52, -0.33, 0.4, 0.58, 0.55, 0.06);
  if (o.tower) { tower(b, M, hero, -ped * 0.5); b.rect(-ped * 0.5, -0.35, 0.19, 0.43, 0.6, 0.05); }
}
