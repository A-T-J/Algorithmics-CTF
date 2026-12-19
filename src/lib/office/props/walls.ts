import * as THREE from "three";
import { box, Builder, cyl, lathe, V } from "@/lib/three/builder";
import { glow, std } from "@/lib/three/kit";
import { paint, rng } from "@/lib/three/paint";
import { drawLogo } from "@/lib/three/prints";
import type { Materials } from "@/lib/office/materials";
import type { OfficeFonts } from "@/lib/office/textures";
import { ROOM } from "@/lib/office/world";

/*
 * Everything fixed to the walls of the office, plus the whole window wall at z0.
 *
 *  - Skirting: a vinyl cove base swept along x0, x1 and z1 and around the column; steel corner guards.
 *  - Window wall: perimeter heating cabinet with a bar grille, curtain-wall frame (mullions every
 *    ~1.2 m with snap caps, a transom), venetian blinds in the states real offices leave them in,
 *    and the city outside: three unlit painted planes at 4, 14 and 50 m behind the glass, so the
 *    view shifts as the camera sways.
 *  - Right wall (x1), from the camera towards the windows: stairwell door with its EXIT sign, light
 *    switch, thermostat and call point, fire extinguisher, whiteboard, clock, two framed prints,
 *    copier, notice board, water cooler.
 *
 * Right-wall frame: b.at(x1, 0, 0, -PI/2) gives local x = world z, local z = distance into the room.
 * Printed things share one 2048² atlas (two roughness variants plus the lit EXIT face); small coloured
 * plastic parts sample a solid swatch in it, so they cost no extra materials. ROOM is only read
 * inside functions because world.ts imports this module.
 */

type V2 = [number, number];
type V3 = [number, number, number];
type Vt = [V3, V3, V2];
type Rect = readonly [number, number, number, number];
type Ctx = CanvasRenderingContext2D;

const A = 2048;                                   // both atlases are A x A
const TILE = {
  board:  [0, 0, 1296, 720],
  poster: [1312, 0, 512, 717],
  clock:  [0, 736, 512, 512],
  eotm:   [528, 736, 410, 512],
  cork:   [954, 736, 683, 512],
  fire:   [1653, 736, 256, 384],
  order:  [0, 1264, 512, 225],
  exit:   [528, 1264, 384, 165],
  wire:   [928, 1264, 128, 512],
  stair:  [1072, 1264, 256, 128],
  thermo: [1344, 1264, 128, 80],
  panel:  [1488, 1264, 320, 112],
  pull:   [1824, 1264, 112, 144],
} as const satisfies Record<string, Rect>;
const SWATCH = {
  red: "#b0161d", white: "#f1f0ec", black: "#17181b", blue: "#1f4db0", grey: "#6a6d71",
  felt: "#55585c", gauge: "#eceae4", hot: "#c4262b", cold: "#2360b8",
} as const;
type Swatch = keyof typeof SWATCH;
const swatchXY = (i: number): V2 => [1840 + (i % 3) * 72, Math.floor(i / 3) * 72];   // 64 px squares

/* ===================================================================== geometry helpers */

/** Triangles with normals and uvs; each one is wound to agree with its vertex normals. */
class Tris {
  private p: number[] = [];
  private n: number[] = [];
  private t: number[] = [];
  tri(a: Vt, b: Vt, c: Vt) {
    const [pa, pb, pc] = [a[0], b[0], c[0]];
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = [0, 1, 2].map(i => a[1][i] + b[1][i] + c[1][i]);
    for (const [p, n, t] of g[0] * m[0] + g[1] * m[1] + g[2] * m[2] < 0 ? [a, c, b] : [a, b, c]) {
      this.p.push(...p); this.n.push(...n); this.t.push(...t);
    }
  }
  quad(a: Vt, b: Vt, c: Vt, d: Vt) { this.tri(a, b, c); this.tri(a, c, d); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.t, 2));
    return g;
  }
}

/**
 * Box with chamfered edges (44 triangles instead of RoundedBox's 300). Chamfer vertices keep their
 * face's normal, so shading rolls over the edge like a small radius and catches a highlight.
 */
function cbox(w: number, h: number, d: number, c = 0.004) {
  const H = [w / 2, h / 2, d / 2], k = Math.min(c, H[0] * 0.9, H[1] * 0.9, H[2] * 0.9), m = new Tris();
  const vt = (ax: number, s: number[]): Vt => {
    const p = [0, 1, 2].map(i => (i === ax ? s[i] * H[i] : s[i] * (H[i] - k))) as V3;
    const n = [0, 1, 2].map(i => (i === ax ? s[i] : 0)) as V3;
    const t: V2 = ax === 1 ? [p[0] / w + 0.5, p[2] / d + 0.5] : [(ax === 0 ? p[2] / d : p[0] / w) + 0.5, p[1] / h + 0.5];
    return [p, n, t];
  };
  const S = [-1, 1];
  for (let ax = 0; ax < 3; ax++) for (const sa of S) {
    const [u, v] = [(ax + 1) % 3, (ax + 2) % 3];
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const s = [0, 0, 0]; s[ax] = sa; s[u] = a; s[v] = b; return vt(ax, s); });
    m.quad(q[0], q[1], q[2], q[3]);
  }
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) for (const si of S) for (const sj of S) {
    const s = (sk: number) => { const r = [0, 0, 0]; r[i] = si; r[j] = sj; r[3 - i - j] = sk; return r; };
    m.quad(vt(i, s(-1)), vt(i, s(1)), vt(j, s(1)), vt(j, s(-1)));
  }
  for (const sx of S) for (const sy of S) for (const sz of S) m.tri(vt(0, [sx, sy, sz]), vt(1, [sx, sy, sz]), vt(2, [sx, sy, sz]));
  return m.geometry();
}

/** A 2D profile ([z, y] points, outside on the right when walking them) swept along x. */
function sweep(prof: V2[], len: number) {
  const m = new Tris(), x0 = -len / 2, x1 = len / 2;
  const seg = prof.slice(1).map((q, i) => {
    const dz = q[0] - prof[i][0], dy = q[1] - prof[i][1], l = Math.hypot(dz, dy);
    return { z: dy / l, y: -dz / l, l };
  });
  const total = seg.reduce((s, q) => s + q.l, 0);
  const blend = (i: number, j: number): V3 => {                  // smooth across shallow bends, crisp at corners
    const a = seg[i], b = seg[j];
    if (!b || a.z * b.z + a.y * b.y < 0.75) return [0, a.y, a.z];
    const l = Math.hypot(a.y + b.y, a.z + b.z);
    return [0, (a.y + b.y) / l, (a.z + b.z) / l];
  };
  let acc = 0;
  seg.forEach((s, i) => {
    const na = i > 0 ? blend(i, i - 1) : blend(i, -1), nb = blend(i, i + 1);
    const [za, ya] = prof[i], [zb, yb] = prof[i + 1], v0 = acc / total, v1 = (acc += s.l) / total;
    m.quad([[x0, ya, za], na, [0, v0]], [[x1, ya, za], na, [1, v0]], [[x1, yb, zb], nb, [1, v1]], [[x0, yb, zb], nb, [0, v1]]);
  });
  return m.geometry();
}

function uvMap<G extends THREE.BufferGeometry>(geo: G, f: (u: number, v: number) => V2): G {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) { const [u, v] = f(uv.getX(i), uv.getY(i)); uv.setXY(i, u, v); }
  return geo;
}
/** Map a geometry's 0..1 uvs onto an atlas rectangle (canvas pixels, y down). */
const onTile = <G extends THREE.BufferGeometry>(geo: G, [x, y, w, h]: Rect) =>
  uvMap(geo, (u, v) => [(x + u * w) / A, 1 - (y + (1 - v) * h) / A]);
/** Every vertex samples the middle of one swatch: zero uv derivatives, so no mip bleeding. */
const inSwatch = <G extends THREE.BufferGeometry>(geo: G, s: Swatch) => {
  const [x, y] = swatchXY(Object.keys(SWATCH).indexOf(s));
  return uvMap(geo, () => [(x + 32) / A, 1 - (y + 32) / A]);
};
const card = (w: number, h: number, r: Rect) => onTile(new THREE.PlaneGeometry(w, h), r);

/* ===================================================================== kit */

export function createWallsKit(fonts: OfficeFonts) {
  const prints = paint(A, A, g => paintPrints(g, fonts));
  const view = cityTexture();
  const outside = glow(3, view);                  // a bright overcast day: blooms around the frames
  outside.alphaTest = 0.5;                        // nearer layers are cut out; the MSAA target smooths the cut
  outside.alphaToCoverage = true;
  return {
    materials: {
      gloss: std({ map: prints, roughness: 0.3 }),          // whiteboard, prints behind acrylic, signs, swatches
      matte: std({ map: prints, roughness: 0.85 }),         // paper and cork
      exit: glow(2.4, prints),                              // same brightness as the ceiling's EXIT sign
      view: outside,
      enamel: std({ color: 0xe0ddd4, roughness: 0.42, metalness: 0.1 }),   // painted steel: heater cabinet, sign housing
      plastic: std({ color: 0xeceae3, roughness: 0.38 }),                  // switch plates, water cooler
      door: std({ color: 0x6e7a85, roughness: 0.45, metalness: 0.25 }),    // painted hollow-metal fire door
      water: std({ color: 0x5f9bd0, roughness: 0.12, transparent: true, opacity: 0.5 }),
      bottle: std({ color: 0xb4d3ea, roughness: 0.06, transparent: true, opacity: 0.36 }),
    },
    textures: [prints, view] as THREE.Texture[],
  };
}

type Kit = ReturnType<typeof createWallsKit>["materials"];

export function dressWalls(b: Builder, M: Materials, kit: ReturnType<typeof createWallsKit>) {
  const K = kit.materials;
  skirting(b, M);
  windowWall(b, M, K);
  b.at(ROOM.x1, 0, 0, -Math.PI / 2, () => {
    door(b, M, K, DOOR);
    extinguisher(b, M, K, -3.6);
    whiteboard(b, M, K, -5.05);
    clock(b, M, K, -6.75);
    framed(b, M.steelLight, K.gloss, -7.6, 1.62, 0.62, 0.86, 0.022, 0.014, TILE.poster);
    framed(b, M.black, K.gloss, -8.4, 1.6, 0.42, 0.52, 0.03, 0.022, TILE.eotm, 0.012);   // hung slightly crooked
    copier(b, M, K, -9.4);
    framed(b, M.steelLight, K.matte, -10.65, 1.62, 1.2, 0.9, 0.022, 0.02, TILE.cork);
    cooler(b, M, K, -11.85);
  });
}

/* ===================================================================== skirting and the column */

const DOOR = -2.35;                                 // stairwell door centre, world z
const DOOR_HALF = 0.511;                            // half its frame's outside width
const SKIRT: V2[] = [[0.013, 0], [0.0095, 0.0025], [0.0062, 0.0068], [0.0046, 0.013], [0.0046, 0.094], [0.0036, 0.0988], [0.0016, 0.1], [0, 0.1]];

function skirting(b: Builder, M: Materials) {
  const { x0, x1, z0, z1 } = ROOM, s0 = z0 + 0.22;      // side walls start at the heater cabinet's face
  const run = (x: number, z: number, ry: number, len: number) => b.put(sweep(SKIRT, len), M.skirting, x, 0, z, ry);
  run(x0, (s0 + z1) / 2, Math.PI / 2, z1 - s0);
  run(x1, (s0 + DOOR - DOOR_HALF) / 2, -Math.PI / 2, DOOR - DOOR_HALF - s0);
  run(x1, (DOOR + DOOR_HALF + z1) / 2, -Math.PI / 2, z1 - DOOR - DOOR_HALF);
  run((x0 + x1) / 2, z1, Math.PI, x1 - x0);

  // the column: four runs, each long enough to lap over its neighbour's toe at the corner
  const cx = -1.65, cz = -3.6, hw = 0.25;
  for (const [dx, dz, ry] of [[hw, 0, Math.PI / 2], [-hw, 0, -Math.PI / 2], [0, hw, 0], [0, -hw, Math.PI]]) run(cx + dx, cz + dz, ry, 2 * hw + 0.026);
  // stainless corner guards above the skirting, up to where trolleys and shoulders stop hitting it
  const L = 1.5, y = 0.11 + L / 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = cx + sx * hw, pz = cz + sz * hw;
    b.put(box(0.0016, L, 0.036), M.steelLight, px + sx * 0.0008, y, pz - sz * 0.018);
    b.put(box(0.036, L, 0.0016), M.steelLight, px - sx * 0.018, y, pz + sz * 0.0008);
    b.put(cyl(0.0028, 0.0028, L, 6), M.steelLight, px + sx * 0.0012, y, pz + sz * 0.0012);
  }
}

/* ===================================================================== window wall */

interface Blind { raise: number; tilt: number; crook?: number }
/** Nobody agrees on the blinds: some down with the slats tilted, some up, two pulled crooked. */
const BLINDS: Blind[] = [
  { raise: 0, tilt: 0.45 }, { raise: 1.6, tilt: 0.3 }, { raise: 9, tilt: 0 }, { raise: 0, tilt: 0.28 },
  { raise: 1.78, tilt: 0.35, crook: -0.035 }, { raise: 0, tilt: 0.55 }, { raise: 1.36, tilt: 0.25, crook: 0.03 },
  { raise: 0, tilt: 0.33 }, { raise: 2.02, tilt: 0.3 },
];

function windowWall(b: Builder, M: Materials, K: Kit) {
  const { x0, x1, z0, h } = ROOM, W = x1 - x0, n = Math.round(W / 1.2), bw = W / n, CX = (x0 + x1) / 2;
  const SILL = 0.72, HEAD = 2.5, TRAN = 2.1, FZ = 0.015;      // frame centre line; the glass plane is z = 0
  const X = (i: number) => -W / 2 + i * bw;                  // mullion lines
  b.at(CX, 0, z0, 0, () => {
    /* perimeter heating cabinet: recessed toe, one access panel per bay, linear bar grille on top */
    b.put(box(W, 0.07, 0.2), M.skirting, 0, 0.035, 0.1);
    for (let i = 0; i < n; i++) {
      b.put(cbox(bw - 0.006, 0.53, 0.02, 0.003), K.enamel, X(i + 0.5), 0.335, 0.21);
      b.put(box(bw - 0.16, 0.022, 0.004), M.black, X(i + 0.5), 0.115, 0.222);      // air inlet slot along the foot
    }
    b.put(cbox(W, 0.05, 0.036, 0.006), K.enamel, 0, 0.625, 0.202);
    b.put(box(W, 0.05, 0.03), K.enamel, 0, 0.625, 0.015);
    b.put(box(W, 0.004, 0.155), M.black, 0, 0.612, 0.107);                          // fins seen between the bars
    for (let k = 0; k < 10; k++) b.put(box(W, 0.028, 0.005), M.steelLight, 0, 0.636, 0.037 + k * 0.0155);
    b.rect(0, 0.11, W, 0.22, 0.5, 0.04);
    b.rect(0, 0.2, W, 0.4, 0.18, 0.3);

    /* curtain wall: sill and head members, mullions with snap caps, a transom per bay, painted fascia above */
    b.put(cbox(W, 0.08, 0.11, 0.005), M.mullion, 0, SILL - 0.04, FZ);
    b.put(cbox(W, 0.07, 0.11, 0.005), M.mullion, 0, HEAD + 0.035, FZ);
    b.put(uvMap(box(W, h - HEAD - 0.07, 0.04), (u, v) => [u, 0.95 + v * 0.05]), M.wall, 0, (h + HEAD + 0.07) / 2, 0.02);
    for (let i = 0; i <= n; i++) {
      const y = (SILL + HEAD) / 2, hgt = HEAD - SILL;
      if (i === 0 || i === n) { b.put(box(0.045, hgt, 0.11), M.mullion, X(i) + (i === 0 ? 0.0225 : -0.0225), y, FZ); continue; }
      b.put(cbox(0.065, hgt, 0.11, 0.004), M.mullion, X(i), y, FZ);
      b.put(cbox(0.042, hgt, 0.022, 0.007), M.mullion, X(i), y, FZ + 0.064);
    }
    for (let i = 0; i < n; i++) b.put(cbox(bw - 0.065, 0.055, 0.09, 0.004), M.mullion, X(i + 0.5), TRAN, FZ);
    for (let i = 0; i < n; i++) blind(b, M, X(i + 0.5), bw - 0.075, BLINDS[i % BLINDS.length]);

    /* the city: three cut-out layers, nearest first in the atlas order of depth */
    for (const L of Object.values(LAYERS))
      b.put(onTile(new THREE.PlaneGeometry(L.w, L.yt - L.yb), [0, L.y0, A, L.rows]), K.view, L.cx - CX, (L.yb + L.yt) / 2, -L.dz);
  });
}

/**
 * One 50 mm venetian blind hanging in front of a bay. Raising it lifts the bottom rail, which
 * collects slats into a stack on top of itself; the rest keep hanging from their ladders.
 */
function blind(b: Builder, M: Materials, xc: number, w: number, st: Blind) {
  const TOP = 2.455, REST = 0.736, Z = 0.13, P = 0.042, T = 0.0045, SW = 0.05;
  const N = Math.floor((TOP - REST) / P);
  const yr = Math.min(Math.max(st.raise, REST), TOP - N * T);                 // top of the bottom rail
  const nh = Math.max(0, Math.min(N, Math.floor((TOP - yr - N * T) / (P - T))));
  const top = yr + (N - nh) * T, c = st.crook ?? 0, lift = Math.abs(Math.tan(c)) * w / 2;
  b.put(cbox(w + 0.01, 0.036, 0.048, 0.004), M.blind, xc, TOP + 0.018, Z);
  for (const s of [-1, 1]) b.put(box(0.025, 0.045, 0.06), M.steelLight, xc + s * (w / 2 - 0.09), TOP + 0.0225, 0.1);
  for (let k = 0; k < nh; k++) {
    const y = TOP - (k + 0.6) * P;
    if (y - (SW / 2) * Math.abs(Math.sin(st.tilt)) < top + lift + 0.003) break;
    b.put(box(w, 0.0022, SW), M.blind, xc, y, Z, 0, st.tilt);
  }
  // stack and rail turn together about the rail when one lift cord is shorter than the other
  const at = (dy: number) => [xc - Math.sin(c) * dy, yr + Math.cos(c) * dy] as const;
  if (top - yr > 0.001) { const [x, y] = at((top - yr) / 2); b.put(box(w - 0.004, top - yr, SW), M.blind, x, y, Z, 0, 0, c); }
  { const [x, y] = at(-0.009); b.put(cbox(w, 0.018, 0.054, 0.004), M.blind, x, y, Z, 0, 0, c); }
  // ladder cords at the slat edges, lift cord through the middle
  for (const f of [-0.4, 0, 0.4]) {
    const x = xc + f * w, yEnd = top + Math.tan(c) * (x - xc), yRail = yr + Math.tan(c) * (x - xc);
    if (TOP - yEnd > 0.01) for (const s of [-1, 1]) b.put(box(0.0022, TOP - yEnd, 0.0022), M.blind, x, (TOP + yEnd) / 2, Z + s * (SW / 2) * Math.cos(st.tilt));
    b.put(box(0.0016, TOP - yRail, 0.0016), M.blind, x + 0.012, (TOP + yRail) / 2, Z);
  }
  // tilt wand at one end; at the other the pull cords, which hang lower the higher the blind is
  b.put(cyl(0.0045, 0.0045, 0.8, 6), M.blind, xc - w / 2 + 0.05, TOP - 0.41, Z + 0.035);
  const cordEnd = Math.max(0.55, 1.55 - (yr - REST));
  for (const s of [-1, 1]) b.put(box(0.002, TOP - cordEnd, 0.002), M.blind, xc + w / 2 - 0.05 + s * 0.004, (TOP + cordEnd) / 2, Z + 0.032);
  b.put(cyl(0.007, 0.005, 0.04, 8), M.blind, xc + w / 2 - 0.05, cordEnd - 0.02, Z + 0.032);
}

/* ===================================================================== right wall */

function door(b: Builder, M: Materials, K: Kit, x: number) {
  const DW = 0.915, DH = 2.13, FW = 0.05, FD = 0.03, face = 0.014;
  // hollow-metal frame 3 cm proud of the wall; the leaf sits 16 mm back inside it
  const jambH = DH + 0.012 + FW;
  for (const s of [-1, 1]) b.put(cbox(FW, jambH, FD, 0.004), M.steel, x + s * (DW / 2 + 0.003 + FW / 2), jambH / 2, FD / 2);
  b.put(cbox(DW + 0.006 + 2 * FW, FW, FD, 0.004), M.steel, x, DH + 0.012 + FW / 2, FD / 2);
  b.put(cbox(DW, DH, 0.012, 0.003), K.door, x, 0.008 + DH / 2, 0.008);
  // narrow wired-glass vision panel on the latch side, in a painted bead
  const vx = x - DW / 2 + 0.17, vy = 1.55, vw = 0.1, vh = 0.72;
  b.put(card(vw, vh, TILE.wire), K.gloss, vx, vy, face + 0.002);
  for (const s of [-1, 1]) {
    b.put(cbox(0.02, vh + 0.04, 0.008, 0.003), K.door, vx + s * (vw / 2 + 0.01), vy, face + 0.004);
    b.put(cbox(vw, 0.02, 0.008, 0.003), K.door, vx, vy + s * (vh / 2 + 0.01), face + 0.004);
  }
  b.put(card(0.2, 0.1, TILE.stair), K.gloss, x + 0.14, 1.58, face + 0.002);
  // push bar (the door swings out into the stairwell), kick plate
  const by = 1.0, bx0 = x - DW / 2 + 0.1, bx1 = x + DW / 2 - 0.07;
  b.put(cbox(0.1, 0.11, 0.06, 0.008), M.steelLight, bx0, by, face + 0.03);
  b.put(cbox(0.05, 0.09, 0.055, 0.008), M.steelLight, bx1, by, face + 0.0275);
  b.put(cyl(0.017, 0.017, bx1 - bx0, 14), M.alu, (bx0 + bx1) / 2, by, face + 0.04, 0, 0, Math.PI / 2);
  b.put(box(DW - 0.04, 0.25, 0.0016), M.steelLight, x, 0.14, face + 0.0012);
  // parallel-arm closer on the hinge side, its arm running under the head to a shoe on the frame
  const cx = x + DW / 2 - 0.2, cy = DH - 0.05;
  b.put(cbox(0.28, 0.055, 0.05, 0.008), M.steelLight, cx, cy, face + 0.025);
  b.put(cyl(0.01, 0.01, 0.02, 10), M.steelLight, cx - 0.11, cy + 0.035, face + 0.035);
  b.put(box(0.26, 0.012, 0.016), M.steelLight, cx - 0.24, 2.125, 0.05);
  b.put(cbox(0.05, 0.05, 0.03, 0.005), M.steelLight, cx - 0.37, 2.155, 0.045);
  // EXIT sign on a wall plate, flag-mounted so it reads along the aisle; lit faces both sides
  const ey = 2.36;
  b.put(cbox(0.07, 0.2, 0.02, 0.004), K.enamel, x, ey, 0.01);
  b.put(cbox(0.045, 0.17, 0.37, 0.006), K.enamel, x, ey, 0.205);
  for (const s of [-1, 1]) b.put(card(0.34, 0.145, TILE.exit), K.exit, x + s * 0.0245, ey, 0.205, s * Math.PI / 2);
  // latch side: two-gang switch, thermostat above it; hinge side: the fire alarm call point
  const sx = x - 0.63;
  b.put(cbox(0.12, 0.12, 0.008, 0.002), K.plastic, sx, 1.2, 0.004);
  for (const [dx, t] of [[-0.028, 0.09], [0.028, -0.09]]) b.put(cbox(0.026, 0.05, 0.01, 0.003), K.plastic, sx + dx, 1.2, 0.01, 0, t);
  b.put(cbox(0.13, 0.09, 0.028, 0.008), M.beige, sx, 1.5, 0.014);
  b.put(card(0.112, 0.07, TILE.thermo), K.gloss, sx, 1.5, 0.0302);
  const px = x + 0.65;
  b.put(inSwatch(cbox(0.1, 0.13, 0.05, 0.006), "red"), K.gloss, px, 1.22, 0.025);
  b.put(card(0.088, 0.115, TILE.pull), K.gloss, px, 1.22, 0.052);
  b.put(inSwatch(cbox(0.06, 0.018, 0.022, 0.004), "white"), K.gloss, px, 1.225, 0.06);
}

const EXT: V2[] = [[0, 0], [0.055, 0], [0.064, 0.012], [0.065, 0.03], [0.065, 0.34], [0.06, 0.38], [0.045, 0.405], [0.02, 0.415], [0, 0.415]];

function extinguisher(b: Builder, M: Materials, K: Kit, x: number) {
  const z = 0.08, y0 = 1.0;                                   // hung high enough to clear a trolley
  b.put(cbox(0.06, 0.24, 0.008, 0.002), M.steel, x, 1.3, 0.004);
  b.put(cbox(0.03, 0.025, z, 0.004), M.steel, x, 1.41, z / 2);
  b.put(new THREE.CylinderGeometry(0.068, 0.068, 0.024, 18, 1, true), M.steel, x, 1.3, z);   // strap
  b.put(inSwatch(lathe(EXT, 20), "red"), K.gloss, x, y0, z);
  b.put(inSwatch(new THREE.CylinderGeometry(0.0656, 0.0656, 0.15, 10, 1, true, -1.1, 2.2), "white"), K.gloss, x, y0 + 0.17, z);
  b.put(cyl(0.017, 0.019, 0.04, 10), M.alu, x, y0 + 0.432, z);
  b.put(inSwatch(cbox(0.12, 0.012, 0.024, 0.004), "black"), K.gloss, x + 0.035, y0 + 0.478, z, 0, 0, 0.12);
  b.put(inSwatch(cbox(0.1, 0.01, 0.022, 0.004), "black"), K.gloss, x + 0.03, y0 + 0.455, z, 0, 0, 0.03);
  b.put(inSwatch(cyl(0.015, 0.015, 0.012, 12), "gauge"), K.gloss, x - 0.022, y0 + 0.44, z + 0.022, 0, Math.PI / 2);
  const hose = new THREE.CatmullRomCurve3([V(0.02, 0.43, 0.01), V(0.07, 0.4, 0.012), V(0.078, 0.3, 0.012), V(0.075, 0.12, 0.01), V(0.07, 0.03, 0.008)]);
  b.put(new THREE.TubeGeometry(hose, 18, 0.008, 6), M.rubber, x, y0, z);
  b.put(inSwatch(cyl(0.012, 0.009, 0.05, 8), "black"), K.gloss, x + 0.07, y0 + 0.01, z + 0.008);
  b.put(inSwatch(box(0.2, 0.3, 0.003), "red"), K.gloss, x, 1.88, 0.0015);
  b.put(card(0.2, 0.3, TILE.fire), K.gloss, x, 1.88, 0.0045);
}

function whiteboard(b: Builder, M: Materials, K: Kit, x: number) {
  const y = 1.62, W = 1.8, H = 1.0;
  b.put(card(W - 0.03, H - 0.03, TILE.board), K.gloss, x, y, 0.012);
  for (const s of [-1, 1]) {
    b.put(cbox(W, 0.024, 0.022, 0.005), M.steelLight, x, y + s * (H / 2 - 0.012), 0.011);
    b.put(cbox(0.024, H - 0.048, 0.022, 0.005), M.steelLight, x + s * (W / 2 - 0.012), y, 0.011);
    for (const t of [-1, 1]) b.put(cbox(0.036, 0.036, 0.026, 0.009), M.charcoal, x + s * (W / 2 - 0.012), y + t * (H / 2 - 0.012), 0.013);
  }
  // marker tray under the bottom rail: three markers and the eraser
  const ty = y - H / 2 - 0.02;
  b.put(box(1.2, 0.004, 0.07), M.steelLight, x, ty, 0.046);
  b.put(cbox(1.2, 0.024, 0.006, 0.002), M.steelLight, x, ty + 0.01, 0.08);
  b.put(box(1.2, 0.034, 0.004), M.steelLight, x, ty + 0.015, 0.012);
  for (const s of [-1, 1]) b.put(cbox(0.01, 0.03, 0.078, 0.003), M.charcoal, x + s * 0.6, ty + 0.012, 0.046);
  const my = ty + 0.002 + 0.0095;
  marker(b, K, x - 0.36, my, 0.045, 0.04, "blue");
  marker(b, K, x - 0.2, my, 0.06, -0.1, "red");
  marker(b, K, x + 0.34, my, 0.05, 0.06, "black");
  b.put(inSwatch(box(0.148, 0.008, 0.048), "felt"), K.gloss, x + 0.08, ty + 0.006, 0.047);
  b.put(cbox(0.15, 0.028, 0.05, 0.006), M.black, x + 0.08, ty + 0.024, 0.047);
}

/** A whiteboard marker lying on its side, turned `ry` about the vertical. */
function marker(b: Builder, K: Kit, x: number, y: number, z: number, ry: number, cap: Swatch) {
  const dx = Math.cos(ry), dz = -Math.sin(ry);
  const rod = (len: number, r: number, off: number, s: Swatch) =>
    b.put(inSwatch(cyl(r, r, len, 10), s), K.gloss, x + dx * off, y, z + dz * off, ry, 0, Math.PI / 2);
  rod(0.1, 0.0095, 0, "white");
  rod(0.036, 0.0105, 0.065, cap);
  rod(0.008, 0.007, -0.054, cap);
}

const CLOCK: V2[] = [[0.128, 0], [0.15, 0], [0.154, 0.012], [0.154, 0.034], [0.148, 0.043], [0.139, 0.045], [0.135, 0.04], [0.135, 0.03]];

function clock(b: Builder, M: Materials, K: Kit, x: number) {
  const y = 2.22, H = 2, MIN = 47, SEC = 12;              // 2:47 on a weekday afternoon
  b.put(lathe(CLOCK, 40), M.black, x, y, 0, 0, Math.PI / 2);
  b.put(onTile(new THREE.CircleGeometry(0.1352, 40), TILE.clock), K.gloss, x, y, 0.03);
  const hand = (len: number, wid: number, tail: number, turns: number, z: number, red = false) => {
    const g = box(wid, len + tail, 0.0015);
    g.translate(0, (len - tail) / 2, 0);
    b.put(red ? inSwatch(g, "red") : g, red ? K.gloss : M.black, x, y, z, 0, 0, -turns * Math.PI * 2);
  };
  hand(0.07, 0.009, 0.015, (H + MIN / 60) / 12, 0.0325);
  hand(0.108, 0.006, 0.018, (MIN + SEC / 60) / 60, 0.0345);
  hand(0.115, 0.0022, 0.03, SEC / 60, 0.0365, true);
  b.put(cyl(0.006, 0.006, 0.004, 12), M.black, x, y, 0.038, 0, Math.PI / 2);
}

/** A picture frame of four bevelled profiles around a print; `rz` hangs it a little crooked. */
function framed(b: Builder, frame: THREE.Material, faceMat: THREE.Material, x: number, y: number, w: number, h: number, prof: number, depth: number, tile: Rect, rz = 0) {
  const at = (dx: number, dy: number) => [x + dx * Math.cos(rz) - dy * Math.sin(rz), y + dx * Math.sin(rz) + dy * Math.cos(rz)] as const;
  for (const s of [-1, 1]) {
    let [px, py] = at(0, s * (h / 2 - prof / 2));
    b.put(cbox(w, prof, depth, 0.004), frame, px, py, depth / 2, 0, 0, rz);
    [px, py] = at(s * (w / 2 - prof / 2), 0);
    b.put(cbox(prof, h - 2 * prof, depth, 0.004), frame, px, py, depth / 2, 0, 0, rz);
  }
  b.put(card(w - 2 * prof + 0.004, h - 2 * prof + 0.004, tile), faceMat, x, y, depth * 0.55, 0, 0, rz);
}

function copier(b: Builder, M: Materials, K: Kit, x: number) {
  const z = 0.3, D = 0.56, W = 0.6;                        // 2 cm off the wall: world x 3.62..4.18
  b.put(box(W - 0.06, 0.06, D - 0.06), M.charcoal, x, 0.03, z);
  b.put(box(W - 0.02, 0.46, D - 0.02), M.beige2, x, 0.29, z);              // carcass, seen in the drawer gaps
  for (const y of [0.165, 0.375]) {
    b.put(cbox(W, 0.192, D, 0.008), M.beige, x, y, z);
    b.put(box(0.22, 0.022, 0.004), M.charcoal, x, y + 0.065, z + D / 2 + 0.002);
  }
  b.put(cbox(W, 0.49, D, 0.012), M.beige, x, 0.725, z);
  b.put(box(0.004, 0.42, 0.004), M.charcoal, x + 0.12, 0.72, z + D / 2 + 0.002);   // front door seam
  b.put(cbox(W, 0.05, D, 0.008), M.beige2, x, 0.995, z);                            // platen deck
  b.put(cbox(W - 0.05, 0.065, D - 0.06, 0.014), M.beige, x + 0.01, 1.0525, z - 0.01); // document feeder
  b.put(cbox(0.15, 0.05, D - 0.06, 0.014), M.beige, x - 0.2, 1.1, z - 0.01);
  b.put(cbox(0.3, 0.01, 0.32, 0.003), M.beige2, x + 0.06, 1.09, z - 0.03, 0, 0, 0.05);
  // control panel sloping towards the user
  const t = 0.4, pc = [x + 0.08, 0.995, z + D / 2 - 0.065];
  b.put(cbox(0.4, 0.03, 0.15, 0.006), M.beige2, pc[0], pc[1], pc[2], 0, t);
  b.put(card(0.38, 0.13, TILE.panel), K.gloss, pc[0], pc[1] + Math.cos(t) * 0.017, pc[2] + Math.sin(t) * 0.017, 0, t - Math.PI / 2);
  // output tray on the left, a sheet hanging out of the exit slot (the jam)
  b.put(cbox(0.24, 0.012, 0.3, 0.003), M.beige2, x - W / 2 - 0.1, 0.8, z, 0, 0, -0.14);
  b.put(box(0.21, 0.01, 0.28), M.paper, x - W / 2 - 0.095, 0.812, z, 0, 0, -0.14);
  b.put(box(0.12, 0.002, 0.2), M.paper, x - W / 2 - 0.03, 0.88, z + 0.02, 0, 0, 0.55);
  // a folded tent card on the lid, turned towards the room so people actually read it
  b.at(x + 0.06, 1.085, z + 0.03, 0.55, () => {
    const w = 0.25, s = 0.115, a = 0.32, cy = (s / 2) * Math.cos(a), cz = (s / 2) * Math.sin(a);
    b.put(card(w, s, TILE.order), K.matte, 0, cy, cz, 0, -a);
    b.put(card(w, s, TILE.order), K.matte, 0, cy, -cz, Math.PI, a);
    b.put(inSwatch(new THREE.PlaneGeometry(w, s), "white"), K.matte, 0, cy, cz - 0.0005, Math.PI, -a);
    b.put(inSwatch(new THREE.PlaneGeometry(w, s), "white"), K.matte, 0, cy, -cz + 0.0005, 0, a);
  });
  b.rect(x, z, D, W, 0.55, 0.05);                         // world x extent = local depth here
  b.rect(x, z, D + 0.12, W + 0.12, 0.22, 0.25);
}

const BOTTLE: V2[] = [[0, 0], [0.027, 0], [0.027, 0.07], [0.042, 0.088], [0.1, 0.122], [0.13, 0.16], [0.135, 0.2], [0.132, 0.235], [0.135, 0.27], [0.135, 0.31], [0.132, 0.345], [0.135, 0.38], [0.135, 0.43], [0.122, 0.472], [0.075, 0.494], [0, 0.5]];
const WATER: V2[] = [[0, 0.004], [0.024, 0.004], [0.024, 0.07], [0.039, 0.088], [0.097, 0.122], [0.127, 0.16], [0.131, 0.2], [0.129, 0.235], [0.131, 0.27], [0.131, 0.31], [0.13, 0.34], [0, 0.34]];

function cooler(b: Builder, M: Materials, K: Kit, x: number) {
  const z = 0.2;
  b.put(box(0.26, 0.02, 0.26), M.charcoal, x, 0.01, z);
  b.put(cbox(0.3, 0.9, 0.3, 0.02), K.plastic, x, 0.47, z);
  b.put(box(0.2, 0.2, 0.004), M.charcoal, x, 0.8, z + 0.152);                 // dispensing alcove
  b.put(cbox(0.21, 0.02, 0.07, 0.004), M.charcoal, x, 0.705, z + 0.175);      // drip tray
  for (const [dx, s] of [[-0.05, "hot"], [0.05, "cold"]] as const) {
    b.put(inSwatch(cbox(0.034, 0.03, 0.045, 0.006), s), K.gloss, x + dx, 0.865, z + 0.175);
    b.put(inSwatch(cbox(0.022, 0.035, 0.008, 0.003), s), K.gloss, x + dx, 0.85, z + 0.2, 0, -0.25);
  }
  b.put(cyl(0.12, 0.135, 0.03, 20), K.plastic, x, 0.935, z);
  b.put(lathe(WATER, 24), K.water, x, 0.95, z);        // water first: the shell must draw over it
  b.put(lathe(BOTTLE, 24), K.bottle, x, 0.95, z);
  b.put(box(0.03, 0.06, 0.04), K.plastic, x + 0.165, 0.8, z);                 // cup tube on the aisle side
  b.put(cyl(0.04, 0.04, 0.3, 14), K.plastic, x + 0.195, 0.78, z);
  b.put(cyl(0.036, 0.028, 0.05, 12), M.paper, x + 0.195, 0.605, z);
  b.rect(x, z, 0.3, 0.3, 0.5, 0.05);
  b.rect(x, z, 0.42, 0.42, 0.2, 0.2);
}

/* ===================================================================== the city outside */

/** The shot the view is painted for (engine.ts SHOT.pos): the horizon sits at its eye height. */
const EYE = { x: -1.3, y: 1.74, z: 2.75 };
const HAZE = "#dde2e4";
interface Layer { dz: number; cx: number; w: number; yb: number; yt: number; y0: number; rows: number }
/** Behind the glass: dz metres back, cx/w/yb/yt in world metres, y0/rows its strip in the atlas. */
const LAYERS: Record<"far" | "mid" | "near", Layer> = {
  far:  { dz: 50, cx: -4,   w: 62, yb: -4,   yt: 10,  y0: 0,    rows: 752 },
  mid:  { dz: 14, cx: -2,   w: 27, yb: -0.5, yt: 4.5, y0: 768,  rows: 624 },
  near: { dz: 4,  cx: -1.4, w: 17, yb: -0.3, yt: 2.4, y0: 1408, rows: 640 },
};

const hex = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (c: string, to: string, k: number) => {
  const a = hex(c), b = hex(to);
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, "0")).join("");
};
const shade = (c: string, f: number) => (f < 1 ? mix(c, "#000000", 1 - f) : mix(c, "#ffffff", f - 1));
const stops = (g: CanvasGradient, list: [number, string][]) => list.forEach(([o, c]) => g.addColorStop(o, c));

/** Soft elliptical blob (a radial gradient, so it works without canvas filters). */
function blob(g: Ctx, x: number, y: number, rx: number, ry: number, rgb: string, a: number) {
  g.save();
  g.translate(x, y);
  g.scale(rx, ry);
  const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  stops(r, [[0, `rgba(${rgb},${a})`], [1, `rgba(${rgb},0)`]]);
  g.fillStyle = r;
  g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
  g.restore();
}

/** Drawing in degrees for one layer: azimuth `a` and elevation `e` as seen from EYE. */
function pen(g: Ctx, L: Layer, z0: number, seed: number) {
  const D = EYE.z - (z0 - L.dz), t = (d: number) => Math.tan((d * Math.PI) / 180) * D;
  const X = (a: number) => ((EYE.x + t(a) - (L.cx - L.w / 2)) / L.w) * A;
  const Y = (e: number) => L.y0 + ((L.yt - (EYE.y + t(e))) / (L.yt - L.yb)) * L.rows;
  const r = rng(seed);
  let haze = 0;
  const col = (c: string) => mix(c, HAZE, haze);
  return {
    g, X, Y, r, col, bottom: L.y0 + L.rows,
    haze(k: number) { haze = k; },
    pick<T>(list: readonly T[]) { return list[Math.floor(r() * list.length)]; },
    /** fill from elevation e0 up to e1 */
    rect(a0: number, e0: number, a1: number, e1: number, c: string) {
      g.fillStyle = col(c);
      const x = X(a0), y = Y(e1);
      g.fillRect(x, y, Math.max(1, X(a1) - x), Math.max(1, Y(e0) - y));
    },
    win() {
      const v = r();
      return v < 0.1 ? "#808990" : v < 0.16 ? "#a6aeb5" : ["#38434d", "#3f4a54", "#34404a", "#46515b"][Math.floor(r() * 4)];
    },
  };
}
type Pen = ReturnType<typeof pen>;
const DEEP = -14;                                           // "down to the bottom of the layer"

function cityTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = A;
  const g = c.getContext("2d")!;
  const z0 = ROOM.z0;
  for (const [L, draw] of [[LAYERS.far, paintFar], [LAYERS.mid, paintMid], [LAYERS.near, paintNear]] as const) {
    g.save();
    g.beginPath(); g.rect(0, L.y0, A, L.rows); g.clip();
    draw(g, z0);
    g.restore();
  }
  // Where a layer is see-through, store the colour of what lies behind it instead of black, so
  // filtering and mipmaps never draw dark fringes around rooftops. Rows flip to match flipY.
  const src = g.getImageData(0, 0, A, A).data, out = new Uint8Array(A * A * 4);
  const behindMid = hex(HAZE), behindNear = hex("#c2c7ca");
  for (let y = 0; y < A; y++) {
    const bg = y < LAYERS.near.y0 - 8 ? behindMid : behindNear;
    for (let x = 0; x < A; x++) {
      const i = (y * A + x) * 4, o = ((A - 1 - y) * A + x) * 4, a = src[i + 3] / 255;
      for (let k = 0; k < 3; k++) out[o + k] = Math.round(src[i + k] * a + bg[k] * (1 - a));
      out[o + 3] = src[i + 3];
    }
  }
  const t = new THREE.DataTexture(out, A, A, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Overcast sky, far towers fading into haze, and the hazy city below the horizon. */
function paintFar(g: Ctx, z0: number) {
  const L = LAYERS.far, P = pen(g, L, z0, 11), { X, Y, r } = P, hz = Y(0), y0 = L.y0, y1 = P.bottom;
  let s = g.createLinearGradient(0, y0, 0, hz);
  stops(s, [[0, "#a5b4c3"], [0.55, "#c4ced7"], [0.9, "#dfe3e6"], [1, "#e9ebea"]]);
  g.fillStyle = s; g.fillRect(0, y0, A, hz - y0);
  s = g.createLinearGradient(0, hz, 0, y1);
  stops(s, [[0, "#d9dee0"], [1, "#b9c1c8"]]);
  g.fillStyle = s; g.fillRect(0, hz, A, y1 - hz);
  for (let i = 0; i < 60; i++) {                            // thicker and thinner cloud, in long soft bands
    const light = r() < 0.55;
    blob(g, r() * A, y0 + r() * (Y(1) - y0), 120 + r() * 420, 10 + r() * 36, light ? "255,255,255" : "118,134,152", light ? 0.08 + r() * 0.1 : 0.04 + r() * 0.06);
  }
  P.haze(0.3);
  for (let a = -30; a < 27;) {                              // a low band of distant roofs on the horizon
    const w = 0.1 + r() * 0.45;
    P.rect(a, DEEP, a + w, 0.05 + r() * r() * 0.5, P.pick(["#aab4be", "#b4bdc6", "#a3aeb9"]));
    a += w;
  }
  for (let i = 0; i < 18; i++) {
    const a = -29 + r() * 55, w = 0.45 + r() * 1.1, top = 0.6 + r() * r() * 3.6, c = P.pick(["#96a4b3", "#9eabb9", "#a7b3bf", "#8f9eae"]);
    P.haze(0.1 + r() * 0.2);
    P.rect(a, DEEP, a + w, top, c);
    P.rect(a + w * 0.7, DEEP, a + w, top, shade(c, 0.93));       // the face turned away from the sky
    g.fillStyle = "rgba(70,86,104,0.07)";
    for (let e = 0.05; e < top; e += 0.07) g.fillRect(X(a), Y(e), X(a + w) - X(a), 1);
    const k = r();
    if (k < 0.3) P.rect(a + w * 0.2, top, a + w * 0.8, top + 0.25 + r() * 0.35, c);
    else if (k < 0.42) {
      g.fillStyle = P.col(c);
      g.beginPath(); g.moveTo(X(a + w * 0.3), Y(top)); g.lineTo(X(a + w * 0.5), Y(top + 0.6 + r() * 0.6)); g.lineTo(X(a + w * 0.7), Y(top)); g.fill();
    } else if (k < 0.6) P.rect(a + w * 0.48, top, a + w * 0.52, top + 0.6 + r() * 0.8, shade(c, 0.9));
  }
  s = g.createLinearGradient(0, Y(1.8), 0, hz + 6);            // haze thickening towards the horizon
  stops(s, [[0, "rgba(227,231,232,0)"], [1, "rgba(227,231,232,0.75)"]]);
  g.fillStyle = s; g.fillRect(0, Y(1.8), A, hz + 6 - Y(1.8));
}

/** Office buildings a few hundred metres off: ribbon windows, punched windows, glass. */
function paintMid(g: Ctx, z0: number) {
  const P = pen(g, LAYERS.mid, z0, 23), { r } = P;
  for (const row of [{ k: 0.4, lo: 0.3, hi: 2.4, fh: 0.42, w0: 1.4, w1: 3.6 }, { k: 0.2, lo: -0.6, hi: 3.3, fh: 0.6, w0: 2.2, w1: 6 }])
    for (let a = -30; a < 27;) {
      const w = row.w0 + r() * (row.w1 - row.w0);
      office(P, a, a + w, row.lo + r() * (row.hi - row.lo), row.fh * (0.85 + r() * 0.3), row.k + r() * 0.08);
      a += w + (r() < 0.45 ? 0.15 + r() * 1.2 : 0);
    }
}

function office(P: Pen, a0: number, a1: number, top: number, fh: number, k: number) {
  const { g, X, Y, r } = P;
  P.haze(k);
  const kind = P.pick(["ribbon", "punched", "glass", "punched", "ribbon"] as const);
  const base = kind === "glass" ? "#647888" : P.pick(kind === "ribbon" ? ["#a49e93", "#9a958c", "#b0aba1"] : ["#a39a8c", "#8f7867", "#b3ada2", "#97928a"]);
  // the side face that shows is the one turned towards the middle of the view
  const mid = (a0 + a1) / 2, sw = Math.min(0.35 * (a1 - a0), Math.abs(mid) * 0.05);
  const [f0, f1] = mid > 0 ? [a0 + sw, a1] : [a0, a1 - sw];
  if (kind === "glass") {
    const s = g.createLinearGradient(0, Y(top), 0, Y(top - 6));
    stops(s, [[0, P.col("#8c9dac")], [1, P.col("#56697a")]]);
    g.fillStyle = s; g.fillRect(X(a0), Y(top), X(a1) - X(a0), P.bottom - Y(top));
    for (let i = 0; i < 14; i++) {                             // panes catching more or less sky
      g.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.07})`;
      const a = f0 + r() * (f1 - f0), e = top - r() * 5;
      g.fillRect(X(a), Y(e), X(a + 0.26 * (1 + Math.floor(r() * 3))) - X(a), Y(e - fh) - Y(e));
    }
  } else P.rect(a0, DEEP, a1, top, base);
  for (let e = top - fh * 0.3; e > -8; e -= fh) {
    if (kind === "ribbon") P.rect(f0 + 0.04, e - fh * 0.55, f1 - 0.04, e, P.pick(["#47545f", "#4f5d69", "#43505b"]));
    else if (kind === "glass") P.rect(f0, e - 0.03, f1, e, "#44525e");
    else { const p = fh * 0.6; for (let a = f0 + p * 0.3; a + p * 0.5 < f1; a += p) P.rect(a, e - fh * 0.6, a + p * 0.5, e - fh * 0.1, P.win()); }
  }
  if (kind !== "punched") {
    g.fillStyle = `rgba(225,230,235,${0.22 * (1 - k)})`;
    for (let a = f0 + 0.22; a < f1; a += 0.22) g.fillRect(X(a), Y(top), 1, P.bottom - Y(top));
  }
  if (sw > 0.05) { g.fillStyle = "rgba(20,28,36,0.16)"; const s0 = mid > 0 ? a0 : a1 - sw; g.fillRect(X(s0), Y(top), X(s0 + sw) - X(s0), P.bottom - Y(top)); }
  const c = (a0 + a1) / 2;
  if (top < 0.15) {                                            // a roof we look down on, with its plant
    P.rect(a0, top, a1, top + 0.03, "#8a8884");
    P.rect(a0, top - 0.015, a1, top, shade(base, 1.15));
    for (let i = 0, n = 1 + Math.floor(r() * 3); i < n; i++) { const a = a0 + r() * (a1 - a0 - 0.6); P.rect(a, top, a + 0.2 + r() * 0.4, top + 0.08 + r() * 0.2, "#9c9d9c"); }
  } else {
    P.rect(a0, top - 0.02, a1, top, shade(base, 1.18));
    if (r() < 0.55) { const pw = (a1 - a0) * (0.2 + r() * 0.2); P.rect(c - pw, top, c + pw, top + 0.2 + r() * 0.35, shade(base, 0.85)); }
    if (r() < 0.3) P.rect(c - 0.02, top, c + 0.02, top + 0.6 + r() * 1.0, "#5a5f64");
  }
}

/** Lower buildings we look down on: parapets, roofs, water tanks, plant, antennas. */
function paintNear(g: Ctx, z0: number) {
  const P = pen(g, LAYERS.near, z0, 37), { r } = P;
  for (const row of [
    { k: 0.3, lo: -1.15, hi: -0.45, fh: 0.48, w0: 1.2, w1: 3.2 },
    { k: 0.15, lo: -2.2, hi: -1.3, fh: 0.64, w0: 1.8, w1: 4.5 },
    { k: 0.04, lo: -3.7, hi: -2.5, fh: 0.82, w0: 2.6, w1: 6.5 },
  ]) for (let a = -30; a < 27;) {
    const w = row.w0 + r() * (row.w1 - row.w0);
    lowRise(P, a, a + w, row.lo + r() * (row.hi - row.lo), row.fh * (0.9 + r() * 0.2), row.k);
    a += w + (r() < 0.35 ? r() * 0.35 : 0);
  }
}

function lowRise(P: Pen, a0: number, a1: number, top: number, fh: number, k: number) {
  const { g, X, Y, r } = P;
  P.haze(k);
  const base = P.pick(["#7b5d4d", "#86685a", "#8e8981", "#9e978b", "#6f6a64", "#a59d90", "#615c57", "#8a7a68"]);
  P.rect(a0, DEEP, a1, top, base);
  const p = fh * (0.55 + r() * 0.25);
  for (let e = top - fh * 0.45; e > DEEP; e -= fh) for (let a = a0 + p * 0.35; a + p * 0.55 < a1; a += p) {
    P.rect(a, e - fh * 0.5, a + p * 0.45, e, P.win());
    P.rect(a - 0.01, e - fh * 0.5 - 0.02, a + p * 0.45 + 0.01, e - fh * 0.5, shade(base, 1.12));   // sill
  }
  const mid = (a0 + a1) / 2, sw = Math.min(0.3 * (a1 - a0), Math.abs(mid) * 0.05);
  if (sw > 0.05) { g.fillStyle = "rgba(20,16,12,0.14)"; const s0 = mid > 0 ? a0 : a1 - sw; g.fillRect(X(s0), Y(top), X(s0 + sw) - X(s0), P.bottom - Y(top)); }
  // the roof, seen from above: it runs back from the parapet towards the horizon
  const back = top * 0.9;
  P.rect(a0, top, a1, back, P.pick(["#5f5d5a", "#7d7a75", "#8f8b85"]));
  P.rect(a0, top - 0.02, a1, top + 0.012, shade(base, 1.22));
  const items = Array.from({ length: Math.max(1, Math.round((a1 - a0) / (fh * 2.2))) }, () => ({ a: a0 + 0.1 + r() * (a1 - a0 - 0.9 * fh), e: back + (top - back) * r(), v: r() }));
  items.sort((u, v) => v.e - u.e);                           // farthest back first
  for (const it of items) {
    const s = fh, a = it.a, e = it.e;
    if (it.v < 0.22 && k < 0.25) {                            // timber water tank on a steel stand
      const tw = 1.25 * s, leg = 0.9 * s, body = 1.3 * s, roof = 0.42 * s;
      for (const f of [0.12, 0.38, 0.62, 0.88]) P.rect(a + tw * f - 0.012, e, a + tw * f + 0.012, e + leg, "#3e3a36");
      g.strokeStyle = P.col("#3e3a36"); g.lineWidth = 1; g.beginPath();
      for (const [f, f2] of [[0.12, 0.38], [0.62, 0.88]]) {
        g.moveTo(X(a + tw * f), Y(e)); g.lineTo(X(a + tw * f2), Y(e + leg));
        g.moveTo(X(a + tw * f2), Y(e)); g.lineTo(X(a + tw * f), Y(e + leg));
      }
      g.stroke();
      P.rect(a - 0.02, e + leg - 0.03, a + tw + 0.02, e + leg, "#45403a");
      const x0 = X(a), x1 = X(a + tw), yT = Y(e + leg + body), yB = Y(e + leg);
      const s2 = g.createLinearGradient(x0, 0, x1, 0);
      stops(s2, [[0, P.col("#4f4134")], [0.35, P.col("#7d6852")], [1, P.col("#4a3d31")]]);
      g.fillStyle = s2; g.fillRect(x0, yT, x1 - x0, yB - yT);
      g.fillStyle = "rgba(30,25,20,0.55)";
      for (let hh = 1; hh <= 4; hh++) g.fillRect(x0, yT + ((yB - yT) * hh) / 5, x1 - x0, 1);
      g.fillStyle = P.col("#4a443e");
      g.beginPath(); g.moveTo(x0 - 1, yT); g.lineTo((x0 + x1) / 2, Y(e + leg + body + roof)); g.lineTo(x1 + 1, yT); g.fill();
    } else if (it.v < 0.42) {                                 // stair bulkhead with its door
      const w = (1.4 + r()) * s;
      P.rect(a, e, a + w, e + 0.95 * s, shade(base, 0.92));
      P.rect(a + 0.2 * s, e, a + 0.45 * s, e + 0.7 * s, "#3b3f43");
      P.rect(a, e + 0.93 * s, a + w, e + 0.97 * s, shade(base, 1.2));
    } else if (it.v < 0.75) {                                 // air handling unit
      const w = (0.8 + r() * 1.2) * s, hh = (0.3 + r() * 0.2) * s;
      P.rect(a, e, a + w, e + hh, "#a2a4a3");
      P.rect(a, e + hh - 0.02, a + w, e + hh, "#6f7271");
      g.fillStyle = P.col("#858887");
      for (let x = a + 0.06; x < a + w - 0.04; x += 0.07) g.fillRect(X(x), Y(e + hh * 0.85), 1, Y(e + hh * 0.1) - Y(e + hh * 0.85));
    } else if (it.v < 0.88) {                                 // antenna mast with cross arms
      const hh = (1.8 + r() * 2.2) * s;
      P.rect(a, e, a + 0.025, e + hh, "#45484b");
      for (let i = 1; i <= 3; i++) P.rect(a - 0.12 * s, e + hh * (0.55 + i * 0.12), a + 0.025 + 0.12 * s, e + hh * (0.55 + i * 0.12) + 0.015, "#45484b");
    } else {                                                   // vent stacks and a dish
      P.rect(a, e, a + 0.08 * s, e + 0.3 * s, "#55585a");
      P.rect(a + 0.2 * s, e, a + 0.26 * s, e + 0.22 * s, "#55585a");
      g.fillStyle = P.col("#c9cbca");
      g.beginPath(); g.ellipse(X(a + 0.6 * s), Y(e + 0.32 * s), X(a + 0.2 * s) - X(a), Y(e) - Y(e + 0.24 * s), -0.4, 0, Math.PI * 2); g.fill();
    }
  }
}

/* ===================================================================== prints */

/** Paint inside one atlas rectangle; its background bleeds 6 px out so mip levels don't pick up neighbours. */
function inTile(g: Ctx, [x, y, w, h]: Rect, bg: string, draw: (w: number, h: number) => void) {
  g.save();
  g.fillStyle = bg;
  g.fillRect(x - 6, y - 6, w + 12, h + 12);
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.translate(x, y);
  draw(w, h);
  g.restore();
}

function rrect(g: Ctx, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Shrink a font until `text` fits `max` px. */
function fit(g: Ctx, text: string, max: number, size: number, font: (px: number) => string) {
  let px = size;
  g.font = font(px);
  while (g.measureText(text).width > max && px > 8) g.font = font((px -= 2));
  return px;
}

function paintPrints(g: Ctx, F: OfficeFonts) {
  g.fillStyle = "#8a8a8a";
  g.fillRect(0, 0, A, A);
  Object.values(SWATCH).forEach((c, i) => { const [x, y] = swatchXY(i); g.fillStyle = c; g.fillRect(x, y, 64, 64); });
  inTile(g, TILE.board, "#f4f5f4", (w, h) => whiteboardText(g, w, h, F));
  inTile(g, TILE.poster, "#10203d", (w, h) => coffeePoster(g, w, h, F));
  inTile(g, TILE.eotm, "#efebe2", (w, h) => employee(g, w, h, F));
  inTile(g, TILE.clock, "#151515", (w, h) => clockFace(g, w, h, F));
  inTile(g, TILE.cork, "#b48552", (w, h) => corkBoard(g, w, h, F));
  inTile(g, TILE.fire, "#c8102e", (w, h) => fireSign(g, w, h, F));
  inTile(g, TILE.order, "#f3f2ec", (w, h) => outOfOrder(g, w, h, F));
  inTile(g, TILE.wire, "#70777c", (w, h) => wiredGlass(g, w, h));
  inTile(g, TILE.exit, "#0b8a3c", (w, h) => {
    g.fillStyle = "#eafff0"; g.font = "bold 104px Arial, Helvetica, sans-serif";     // matches the ceiling sign
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("EXIT", w / 2, h / 2 + 6);
  });
  inTile(g, TILE.stair, "#1d3767", (w, h) => {
    g.fillStyle = "#fff"; g.font = `800 46px ${F.sans}`; g.fillText("STAIR 2", 18, 58);
    g.fillRect(18, 72, w - 36, 2);
    fit(g, "FIRE DOOR · KEEP CLOSED", w - 36, 17, px => `600 ${px}px ${F.sans}`);
    g.fillText("FIRE DOOR · KEEP CLOSED", 18, h - 24);
  });
  inTile(g, TILE.thermo, "#d8cfb6", w => {
    g.fillStyle = "#9fa894"; rrect(g, 14, 10, w - 28, 40, 4); g.fill();
    g.fillStyle = "#2f3529"; g.font = `40px ${F.mono}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("72°F", w / 2, 31);
    g.fillStyle = "#c2b799"; for (let i = 0; i < 3; i++) { rrect(g, 22 + i * 30, 58, 22, 12, 3); g.fill(); }
  });
  inTile(g, TILE.panel, "#3b3d41", w => {
    g.fillStyle = "#8fae9c"; rrect(g, 14, 14, 150, 62, 5); g.fill();
    g.fillStyle = "#1f2a22"; g.font = `22px ${F.mono}`; g.fillText("CALL SERVICE", 22, 40); g.fillText("ERROR E-053", 22, 64);
    g.fillStyle = "#c9c9c5";
    for (let i = 0; i < 12; i++) { rrect(g, 184 + (i % 3) * 24, 14 + Math.floor(i / 3) * 22, 18, 14, 3); g.fill(); }
    g.fillStyle = "#c23b2e"; g.beginPath(); g.arc(w - 30, 36, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#2e9e4f"; g.beginPath(); g.arc(w - 30, 78, 14, 0, Math.PI * 2); g.fill();
  });
  inTile(g, TILE.pull, "#c8102e", (w, h) => {
    g.fillStyle = "#fff"; g.textAlign = "center"; g.font = `800 34px ${F.sans}`; g.fillText("FIRE", w / 2, 44);
    g.fillRect(22, 62, w - 44, 24);
    g.fillStyle = "#c8102e"; g.font = `700 15px ${F.sans}`; g.fillText("PULL", w / 2, 80);
    g.fillStyle = "#fff"; g.font = `700 14px ${F.sans}`; g.fillText("PULL DOWN", w / 2, h - 20);
  });
}

function arrow(g: Ctx, x0: number, y0: number, x1: number, y1: number) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1);
  for (const s of [-1, 1]) { g.moveTo(x1, y1); g.lineTo(x1 - 20 * Math.cos(a + s * 0.5), y1 - 20 * Math.sin(a + s * 0.5)); }
  g.stroke();
}

/** Sprint 48, reassigned. Letters 7-13 cm tall so it reads from the camera, 8 m away. */
function whiteboardText(g: Ctx, w: number, h: number, F: OfficeFonts) {
  const r = rng(48);
  const s = g.createLinearGradient(0, 0, w, h);
  stops(s, [[0, "#f7f8f7"], [0.5, "#eef0ef"], [1, "#f5f6f5"]]);
  g.fillStyle = s; g.fillRect(0, 0, w, h);
  g.lineCap = g.lineJoin = "round";
  for (let i = 0; i < 28; i++) {                                // ghosts of every meeting before
    g.strokeStyle = `rgba(${r() < 0.5 ? "70,90,140" : "90,90,90"},${0.035 + r() * 0.05})`;
    g.lineWidth = 5 + r() * 4;
    const x = r() * w, y = r() * h;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 1; k < 7; k++) g.lineTo(x + k * (14 + r() * 22), y + (r() - 0.5) * 34);
    g.stroke();
  }
  for (let i = 0; i < 5; i++) blob(g, r() * w, r() * h, 120 + r() * 160, 30 + r() * 40, "120,126,132", 0.05);

  const BLUE = "#1d3b8f", BLACK = "#1c1d1f", RED = "#c22a2a";
  const ink = (c: string, px: number) => { g.fillStyle = g.strokeStyle = c; g.font = `${px}px ${F.marker}`; };
  g.save(); g.translate(64, 116); g.rotate(-0.012);
  ink(BLUE, 92); g.fillText("SPRINT 48", 0, 0);
  g.lineWidth = 7; g.beginPath(); g.moveTo(0, 22); g.quadraticCurveTo(200, 30, g.measureText("SPRINT 48").width + 10, 17); g.stroke();
  g.restore();
  ["login page", "password reset", "unit tests", "code review", "fix printer"].forEach((t, i) => {
    g.save(); g.translate(78, 226 + i * 92); g.rotate((r() - 0.5) * 0.025);
    ink(BLACK, 56);
    g.lineWidth = 6; g.beginPath(); g.moveTo(0, -18); g.lineTo(20, -18); g.stroke();
    g.fillText(t, 40, 0);
    const tw = g.measureText(t).width;
    ink(RED, 50); g.lineWidth = 6;
    if (i < 4) {
      g.beginPath(); g.moveTo(30, -17 + (r() - 0.5) * 8); g.lineTo(52 + tw, -22 + (r() - 0.5) * 8); g.stroke();
      arrow(g, 70 + tw, -16, 124 + tw, -18);
      g.fillText("ADAM", 138 + tw, 0);
    } else {
      arrow(g, 70 + tw, -16, 124 + tw, -18);
      g.fillText("?", 138 + tw, 0);
    }
    g.restore();
  });

  // an architecture sketch somebody half erased, under a sign telling them not to
  ink(BLUE, 46); g.lineWidth = 6;
  const boxAt = (x: number, y: number, bw: number, bh: number, label: string) => {
    g.save(); g.translate(x, y); g.rotate((r() - 0.5) * 0.03);
    g.strokeRect(0, 0, bw, bh); g.textAlign = "center"; g.fillText(label, bw / 2, bh / 2 + 16);
    g.restore();
  };
  boxAt(880, 210, 160, 88, "UI");
  boxAt(1070, 340, 170, 88, "API");
  boxAt(880, 480, 160, 88, "DB");
  arrow(g, 1040, 262, 1066, 352);
  arrow(g, 1080, 430, 1044, 500);
  ink(BLACK, 34); g.fillText("cache?", 1110, 470);
  g.save(); g.translate(1080, 400); g.rotate(-0.55);
  for (let i = 0; i < 10; i++) {
    g.fillStyle = `rgba(243,244,243,${0.8 + r() * 0.15})`;
    g.fillRect(-190 + r() * 24, -70 + i * 14 - r() * 6, 360 + r() * 50, 26);
  }
  g.restore();
  ink(RED, 40); g.save(); g.translate(960, 96); g.rotate(0.02);
  g.fillText("DO NOT ERASE", 0, 0); g.lineWidth = 5; g.strokeRect(-14, -46, g.measureText("DO NOT ERASE").width + 28, 62);
  g.restore();
}

function coffeePoster(g: Ctx, w: number, h: number, F: OfficeFonts) {
  const bg = g.createLinearGradient(0, 0, 0, h);
  stops(bg, [[0, "#14284c"], [1, "#0c1a33"]]);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  drawLogo(g, 66, 68, 58);
  g.fillStyle = "#fff"; g.textBaseline = "middle"; g.font = `700 20px ${F.sans}`; g.fillText("ARTIFICIALSLOP", 104, 70);
  g.textBaseline = "alphabetic";
  const px = fit(g, "coffee break.", w - 88, 62, p => `800 ${p}px ${F.sans}`);
  const lh = px * 1.14, y0 = 330;
  g.fillStyle = "#5fb3ff"; g.fillText("ADAM", 44, y0);
  g.fillStyle = "#fff"; g.fillText(" never", 44 + g.measureText("ADAM").width, y0);
  g.fillText("takes a", 44, y0 + lh);
  g.fillText("coffee break.", 44, y0 + 2 * lh);
  g.fillStyle = "#5fb3ff"; g.fillRect(44, 566, 56, 4);
  g.fillStyle = "#9cc8ff"; g.font = `500 22px ${F.sans}`;
  g.fillText("24 hours a day.", 44, 610); g.fillText("365 days a year.", 44, 640);
  g.fillStyle = "#6f86ad"; g.font = `700 15px ${F.sans}`; g.fillText("ARTIFICIALSLOP CORPORATION", 44, h - 34);
}

function employee(g: Ctx, w: number, h: number, F: OfficeFonts) {
  const r = rng(5);
  g.fillStyle = "#efebe2"; g.fillRect(0, 0, w, h);
  g.strokeStyle = "#b49a5c"; g.lineWidth = 3; g.strokeRect(14, 14, w - 28, h - 28);
  g.fillStyle = "#10203d"; g.fillRect(14, 14, w - 28, 74);
  g.textAlign = "center"; g.fillStyle = "#fff";
  fit(g, "EMPLOYEE OF THE MONTH", w - 60, 26, p => `700 ${p}px ${F.sans}`);
  g.fillText("EMPLOYEE OF THE MONTH", w / 2, 60);
  // the portrait: a server rack under office light
  const px = 85, py = 112, pw = 240, ph = 230;
  g.fillStyle = "#fff"; g.fillRect(px - 8, py - 8, pw + 16, ph + 16);
  const bg = g.createLinearGradient(0, py, 0, py + ph);
  stops(bg, [[0, "#5a616b"], [0.75, "#3b4048"], [1, "#2a2d32"]]);
  g.fillStyle = bg; g.fillRect(px, py, pw, ph);
  const rx = px + 62, ry = py + 18, rw = 116, rh = 200;
  g.fillStyle = "#141518"; g.fillRect(rx, ry, rw, rh + 12);
  for (let u = 0; u < 18; u++) {
    g.fillStyle = u % 3 ? "#25272b" : "#2f3136"; g.fillRect(rx + 8, ry + 8 + u * 10.8, rw - 16, 8);
    for (let k = 0; k < 3; k++) if (r() < 0.75) { g.fillStyle = r() < 0.75 ? "#5cff8a" : "#ffb440"; g.fillRect(rx + 14 + k * 7, ry + 11 + u * 10.8, 3, 2); }
  }
  g.fillStyle = "rgba(255,255,255,0.07)"; g.fillRect(rx, ry, 9, rh + 12);
  g.fillStyle = "#10203d"; g.font = `800 52px ${F.sans}`; g.fillText("ADAM", w / 2, 412);
  g.fillStyle = "#5b5e66";
  fit(g, "Engineering · Support · Sales · HR", w - 60, 16, p => `500 ${p}px ${F.sans}`);
  g.fillText("Engineering · Support · Sales · HR", w / 2, 446);
  drawLogo(g, w / 2, 478, 26);
}

function clockFace(g: Ctx, w: number, h: number, F: OfficeFonts) {
  const c = w / 2, R = w / 2 - 2;
  const dial = g.createRadialGradient(c, c * 0.9, 20, c, c, R);
  stops(dial, [[0, "#fbfbf8"], [1, "#e7e6e0"]]);
  g.fillStyle = dial; g.beginPath(); g.arc(c, h / 2, R, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#151515";
  for (let i = 0; i < 60; i++) {
    const a = (i * Math.PI) / 30, big = i % 5 === 0, r0 = R - (big ? 42 : 20), r1 = R - 9;
    g.lineWidth = big ? 9 : 3;
    g.beginPath(); g.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0); g.lineTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1); g.stroke();
  }
  g.fillStyle = "#151515"; g.font = `500 54px ${F.sans}`; g.textAlign = "center"; g.textBaseline = "middle";
  for (let n = 1; n <= 12; n++) { const a = (n * Math.PI) / 6; g.fillText(String(n), c + Math.sin(a) * (R - 84), c - Math.cos(a) * (R - 84) + 2); }
  drawLogo(g, c, c - 92, 34);
  g.font = `600 15px ${F.sans}`; g.fillText("QUARTZ", c, c + 100);
}

function corkBoard(g: Ctx, w: number, h: number, F: OfficeFonts) {
  const r = rng(61);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(90,55,25,${0.15 + r() * 0.25})` : `rgba(230,190,140,${0.1 + r() * 0.2})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
  g.fillStyle = "rgba(40,25,10,0.6)";
  for (let i = 0; i < 70; i++) g.fillRect(r() * w, r() * h, 2, 2);          // old pin holes
  const sheet = (x: number, y: number, sw: number, sh: number, rot: number, paper: string, pin: string, draw: () => void) => {
    g.save(); g.translate(x + sw / 2, y + sh / 2); g.rotate(rot);
    g.shadowColor = "rgba(40,25,10,0.45)"; g.shadowBlur = 8; g.shadowOffsetX = 3; g.shadowOffsetY = 4;
    g.fillStyle = paper; g.fillRect(-sw / 2, -sh / 2, sw, sh);
    g.shadowColor = "transparent";
    g.translate(-sw / 2, -sh / 2);
    g.fillStyle = "#222"; g.textAlign = "left"; g.textBaseline = "alphabetic";
    draw();
    g.fillStyle = pin; g.beginPath(); g.arc(sw / 2, 13, 7, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,255,255,0.5)"; g.beginPath(); g.arc(sw / 2 - 2, 11, 2.5, 0, Math.PI * 2); g.fill();
    g.restore();
  };
  const lines = (x: number, y: number, n: number, len: number, step = 16) => {
    g.fillStyle = "rgba(60,60,60,0.35)";
    for (let i = 0; i < n; i++) g.fillRect(x, y + i * step, len * (0.6 + r() * 0.4), 3);
  };
  sheet(34, 34, 200, 270, -0.035, "#f3dc5a", "#d23b2b", () => {
    g.font = `40px ${F.marker}`; g.fillText("FAREWELL", 18, 76); g.fillText("DRINKS", 18, 122);
    g.fillStyle = "#1d2a6b"; g.font = `28px ${F.hand}`; g.fillText("Dev team", 22, 178);
    g.font = `22px ${F.hand}`; g.fillText("Fri 5 pm, kitchen", 22, 214); g.fillText("bring your own mug", 22, 244);
  });
  sheet(266, 26, 190, 250, 0.02, "#f6f5f0", "#2b5fc4", () => {
    g.font = `700 22px ${F.sans}`; g.fillText("MEMO", 16, 50);
    g.fillRect(16, 60, 158, 2);
    g.font = `500 14px ${F.sans}`;
    ["Please return badges", "and laptops to IT", "by Friday.", "", "Thank you for", "your service.", "", "– HR"].forEach((t, i) => g.fillText(t, 16, 88 + i * 19));
  });
  sheet(486, 52, 150, 290, 0.045, "#fbfaf6", "#2e9a4a", () => {
    g.fillStyle = "#b8202a"; g.fillRect(0, 26, 150, 44);
    g.fillStyle = "#fff"; g.font = `700 17px ${F.sans}`; g.fillText("GOLDEN DRAGON", 10, 54);
    lines(12, 90, 11, 120, 17);
    g.fillStyle = "#b8202a"; g.font = `700 13px ${F.sans}`; g.fillText("WE DELIVER", 12, 284);
  });
  sheet(248, 300, 230, 180, -0.015, "#f6f5f0", "#e0b020", () => {
    g.font = `700 17px ${F.sans}`; g.fillText("ADAM TRAINING", 14, 44);
    g.font = `500 12px ${F.sans}`; g.fillText("mandatory · sign up below", 14, 62);
    g.strokeStyle = "rgba(60,60,60,0.5)"; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) g.strokeRect(14, 74 + i * 16, 200, 16);
    g.fillStyle = "#1d2a6b"; g.font = `15px ${F.hand}`;
    ["K. Patel", "D. Morales", "J. Okafor", "S. Lindqvist"].forEach((t, i) => g.fillText(t, 20, 87 + i * 16));
    g.strokeStyle = "#1d2a6b"; g.lineWidth = 2;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(18, 83 + i * 16); g.lineTo(120, 81 + i * 16); g.stroke(); }
  });
  sheet(44, 352, 170, 110, 0.06, "#bfe3f2", "#d23b2b", () => {
    g.fillStyle = "#1d2a6b"; g.font = `22px ${F.hand}`; g.fillText("LOST: blue mug", 14, 50); g.fillText("desk 14, ask Kev", 14, 84);
  });
}

function fireSign(g: Ctx, w: number, h: number, F: OfficeFonts) {
  g.strokeStyle = "#fff"; g.lineWidth = 6; rrect(g, 12, 12, w - 24, h - 24, 14); g.stroke();
  g.fillStyle = "#fff";
  rrect(g, 104, 96, 58, 150, 24); g.fill();                    // cylinder
  g.fillRect(118, 74, 30, 26);                                 // valve
  g.beginPath(); g.moveTo(112, 76); g.lineTo(162, 66); g.lineTo(164, 74); g.lineTo(114, 84); g.fill();   // lever
  g.strokeStyle = "#fff"; g.lineWidth = 8; g.lineCap = "round";
  g.beginPath(); g.moveTo(148, 88); g.bezierCurveTo(190, 96, 192, 150, 184, 210); g.stroke();             // hose
  g.beginPath(); g.moveTo(60, 246); g.bezierCurveTo(36, 214, 58, 196, 52, 166); g.bezierCurveTo(74, 186, 84, 206, 82, 222);
  g.bezierCurveTo(90, 210, 92, 198, 88, 184); g.bezierCurveTo(108, 206, 104, 236, 88, 246); g.closePath(); g.fill();   // flame
  g.textAlign = "center";
  fit(g, "FIRE", w - 40, 56, p => `800 ${p}px ${F.sans}`); g.fillText("FIRE", w / 2, 306);
  fit(g, "EXTINGUISHER", w - 40, 28, p => `700 ${p}px ${F.sans}`); g.fillText("EXTINGUISHER", w / 2, 344);
}

function outOfOrder(g: Ctx, w: number, h: number, F: OfficeFonts) {
  const s = g.createLinearGradient(0, 0, 0, h);
  stops(s, [[0, "#f6f5ef"], [1, "#e9e7df"]]);
  g.fillStyle = s; g.fillRect(0, 0, w, h);
  g.fillStyle = "#151515"; g.textAlign = "center";
  fit(g, "OUT OF ORDER", w - 40, 80, p => `${p}px ${F.marker}`);
  g.fillText("OUT OF ORDER", w / 2, 112);
  g.fillStyle = "#1d2a6b"; g.font = `34px ${F.hand}`; g.fillText("ask ADAM", w / 2 + 80, 178);
  g.fillStyle = "rgba(225,214,176,0.6)";                     // tape holding it to the lid
  for (const [x, a] of [[34, -0.5], [w - 34, 0.5]] as const) { g.save(); g.translate(x, h - 10); g.rotate(a); g.fillRect(-34, -11, 68, 22); g.restore(); }
}

function wiredGlass(g: Ctx, w: number, h: number) {
  const s = g.createLinearGradient(0, 0, 0, h);
  stops(s, [[0, "#8b9296"], [0.6, "#6e757a"], [1, "#5b6166"]]);
  g.fillStyle = s; g.fillRect(0, 0, w, h);
  blob(g, 90, 110, 80, 60, "255,250,235", 0.35);              // the landing light beyond
  g.strokeStyle = "#3f4448"; g.lineWidth = 7;
  g.beginPath(); g.moveTo(-10, 330); g.lineTo(w + 10, 250); g.stroke();   // stair handrail
  g.strokeStyle = "rgba(30,33,36,0.55)"; g.lineWidth = 1.6;
  g.beginPath();
  for (let k = -h; k < w + h; k += 22) { g.moveTo(k, 0); g.lineTo(k + h, h); g.moveTo(k, h); g.lineTo(k + h, 0); }
  g.stroke();
}
