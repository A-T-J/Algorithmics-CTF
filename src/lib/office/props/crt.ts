import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { box, Builder, cyl, lathe, V } from "@/lib/three/builder";
import { std } from "@/lib/three/kit";
import { paint } from "@/lib/three/paint";
import type { Materials } from "../materials";

/*
 * A 15" beige CRT monitor on a tilt-swivel foot, the kind every office bought in 1997.
 *
 * Frame: origin on the desk top, centred under the monitor; y up; the screen faces +z. Metres.
 *   picture       0.29 x 0.22 centred on SCREEN_LOCAL (0, 0.27, 0.142); the engine's live screen goes there
 *   glass         the dark tube face, convex, z 0.138 (+1 cm bulge); 1.2 cm of it shows around the picture
 *   bezel         front face z = 0.16; outline x ±0.195, y 0.05 .. 0.43, plan corners r 2.4 cm, front edge
 *                 rounded r 1.2 cm. Opening 0.340 x 0.270 at the face, narrowing down a 30° chamfer to
 *                 0.314 x 0.244 where it meets the glass. The chin (below the opening) is 8.5 cm: nameplate,
 *                 four control buttons, power LED, power button.
 *   seam          a dark 2 mm groove at z ≈ 0.1 between the bezel and the rear housing
 *   rear housing  short boxy front, then tapers to 0.216 x 0.19 at the back plate (z -0.235)
 *   foot          0.24 x 0.22 oval centred at z = -0.005; a swivel dome rises from it into the flat underside (y 0.052)
 *   cables (hero) power and VGA, from the back plate down to the desk and over its back edge at z = -0.30
 * Bounding box: x ±0.195, y 0 .. 0.43, z -0.2645 (plug) .. 0.1635 (power button), plus the cables.
 *
 * Built from lofts: rounded-rectangle rings swept along a profile, so every edge has a real radius
 * and the shading across it is smooth.
 */

export type Detail = "hero" | "bg";

/** Visible picture: w × h, and its centre in the monitor's frame. The engine puts the live screen mesh here. */
export const SCREEN_SIZE = { w: 0.29, h: 0.22 };
export const SCREEN_LOCAL = new THREE.Vector3(0, 0.27, 0.142);

/** The CRT's convex face as a plane bulged toward +z: 0 at the edges, `bulge` at the centre. */
export function curvedScreen(w: number, h: number, bulge: number) {
  return bulged(w, h, bulge, 16, 12);
}

function bulged(w: number, h: number, bulge: number, sx: number, sy: number) {
  const g = new THREE.PlaneGeometry(w, h, sx, sy);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2), y = p.getY(i) / (h / 2);
    p.setZ(i, bulge * (1 - x * x) * (1 - y * y));
  }
  g.computeVertexNormals();
  return g;
}

/** The maker's nameplate (an invented brand). A kit of its own so the engine can dispose the texture. */
export interface CrtKit { materials: { badge: THREE.Material }; textures: THREE.Texture[] }

export function createCrtKit(): CrtKit {
  const tex = paint(512, 128, (g, w, h) => {
    g.fillStyle = "#2b2c2f";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#57585c";                   // the pressed rim of the metal plate catches the light
    g.lineWidth = 5;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.textBaseline = "middle";
    g.fillStyle = "#dcd8cf";
    g.font = "bold 64px Arial, Helvetica, sans-serif";
    let x = 34;
    for (const ch of "KORTEX") { g.fillText(ch, x, h / 2 + 3); x += g.measureText(ch).width + 9; }   // wide tracking, a 90s logotype
    g.fillStyle = "#9c9a94";
    g.font = "bold 26px Arial, Helvetica, sans-serif";
    g.textAlign = "right";
    g.fillText("KX-1540", w - 34, h / 2 + 3);
  });
  return { materials: { badge: std({ map: tex, roughness: 0.4, metalness: 0.2 }) }, textures: [tex] };
}

/* ---------- dimensions ---------- */
const YC = SCREEN_LOCAL.y;                       // picture centre height
const FACE = 0.16;                               // bezel front face
const GLASS_Z = 0.138;                           // glass plane (its edge); the centre bulges 1 cm forward, always behind the live screen
const OUT = { x: 0.195, y0: 0.05, y1: 0.43, r: 0.024 };   // bezel outline seen from the front
const EDGE = 0.012;                              // radius of the bezel's rounded front edge
const AP = { x: 0.157, y: 0.122, r: 0.007, z: 0.1395 };   // where the chamfer meets the glass: 1.2 cm of black glass around the picture
const SLOPE = 0.58;                              // the chamfer widens 0.58 per unit of depth toward the viewer (30°)
const CH = Math.atan2(1, SLOPE);                 // angle of the chamfer's normal from +z
const FIL = 0.002;                               // fillet between chamfer and front face
const EC = (FACE - AP.z) * SLOPE;                // chamfer offset where it would hit the face if sharp
const FT = FIL * Math.tan(CH / 2);               // fillet tangent length
const LIP = { d: 0.003, r: 0.0025, z: 0.104 };   // the small round at the back of the bezel, into the seam
const FOOT_Z = -0.005;                           // the swivel sits under the front-heavy tube, not under the middle of the box
const DESK_BACK = 0.3;                           // the desk's back edge behind the monitor (desk z -0.75, monitor at -0.45)
const LIFT = 0.0003;                             // decals sit this far off a surface: flush to the eye, no z-fighting
const UV = 0.4;                                  // metres per uv unit, like an rbox of this size, so the grain map keeps its scale

/* Rear housing: between HF and HB its top and sides are planes (the vents sit on them). */
const HF = 0.056, HB = -0.205;
const SX = 0.3038, SY = 0.3075, SR = 0.0326;     // per metre going back: sides draw in, roof drops, corners round off
const X = (z: number) => 0.1873 - SX * (HF - z);
const Y1 = (z: number) => 0.4233 - SY * (HF - z);
const R = (z: number) => 0.0255 + SR * (HF - z);
const Y0B = 0.1533;                              // underside height at HB: it is flat under the swivel, then rises to the neck

/* ---------- lofting ---------- */

/** A rounded rectangle at depth z: half-width x, bottom y0, top y1, corner radius r. */
type Ring = [x: number, y0: number, y1: number, r: number, z: number];
/** A profile normal: its outward (away from the axis) and +z components. */
type Pn = [out: number, z: number];

const outline = (d: number, z: number): Ring => [OUT.x - d, OUT.y0 + d, OUT.y1 - d, OUT.r - d, z];
const opening = (e: number, z: number): Ring => [AP.x + e, YC - AP.y - e, YC + AP.y + e, AP.r + e, z];
const taper = (z: number, y0: number): Ring => [X(z), y0, Y1(z), R(z), z];
const rear = (e: number, r: number, z: number): Ring => [X(HB) - e, Y0B + e, Y1(HB) - e, r, z];

/**
 * Points around a ring and their in-plane outward directions, counter-clockwise seen from +z, from the
 * bottom centre back to it: the uv seam lies on a flat face, where it cannot show.
 */
function ringPts([x, y0, y1, r, z]: Ring, k: number) {
  const p = [V(0, y0, z)], dir = [new THREE.Vector2(0, -1)];
  [[x - r, y0 + r], [x - r, y1 - r], [r - x, y1 - r], [r - x, y0 + r]].forEach(([cx, cy], c) => {
    for (let i = 0; i <= k; i++) {
      const a = (c - 1 + i / k) * Math.PI / 2;
      p.push(V(cx + r * Math.cos(a), cy + r * Math.sin(a), z));
      dir.push(new THREE.Vector2(Math.cos(a), Math.sin(a)));
    }
  });
  p.push(V(0, y0, z));
  dir.push(new THREE.Vector2(0, -1));
  return { p, dir };
}

/**
 * Skin through rings (k segments per corner). With `pn` the normals are exact (valid when the rings share
 * corner centres, i.e. are offsets of each other); without, they are averaged from the faces.
 */
function loft(rings: Ring[], k: number, pn?: Pn[]) {
  const rows = rings.map(r => ringPts(r, k)), n = rows[0].p.length;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const v = new Array<number>(n).fill(0);
  rows.forEach(({ p, dir }, i) => {
    let u = 0;
    p.forEach((q, j) => {
      if (j) u += q.distanceTo(p[j - 1]);
      if (i) v[j] += q.distanceTo(rows[i - 1].p[j]);
      pos.push(q.x, q.y, q.z);
      uv.push(u / UV, v[j] / UV);
      if (pn) nor.push(dir[j].x * pn[i][0], dir[j].y * pn[i][0], pn[i][1]);
    });
  });
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < n; j++) {
    const a = i * n + j, c = a + n + 1;
    idx.push(a, c, a + 1, a, a + n, c);       // faces the left of the profile: out of the housing, into the opening
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  if (pn) g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  else g.computeVertexNormals();
  return g;
}

/** A flat cap closing a ring, facing -z (the back plate). */
function cap(ring: Ring, k: number) {
  const { p } = ringPts(ring, k), [, y0, y1, , z] = ring, cy = (y0 + y1) / 2;
  const pos = [0, cy, z], nor = [0, 0, -1], uv = [0, cy / UV], idx: number[] = [];
  p.forEach((q, j) => {
    pos.push(q.x, q.y, z);
    nor.push(0, 0, -1);
    uv.push(q.x / UV, q.y / UV);
    if (j) idx.push(0, j + 1, j);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** A vent slot outline: `len` long on x, `w` wide, round ends. */
function slot(len: number, w: number, seg: number) {
  const s = new THREE.Shape(), r = w / 2, a = len / 2 - r;
  s.absarc(a, 0, r, -Math.PI / 2, Math.PI / 2, false);
  s.absarc(-a, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  return new THREE.ShapeGeometry(s, seg);
}

const basis = new THREE.Matrix4();
/** Lay a flat xy-plane piece on a surface at p: its x along `along`, its face along `n`. */
function onSurface(g: THREE.BufferGeometry, p: THREE.Vector3, along: THREE.Vector3, n: THREE.Vector3) {
  const z = n.clone().normalize(), x = along.clone().projectOnPlane(z).normalize(), y = z.clone().cross(x);
  return g.applyMatrix4(basis.makeBasis(x, y, z).setPosition(p.clone().addScaledVector(z, LIFT)));
}

/* ---------- parts ---------- */

/** Front bezel: chamfer up from the glass, fillet, flat face, rounded edge, sides, a round into the seam. */
function bezel(b: Builder, body: THREE.Material, M: Materials, hero: boolean, k: number) {
  const rings: Ring[] = [], pn: Pn[] = [];
  const add = (r: Ring, n: Pn) => { rings.push(r); pn.push(n); };
  add(opening((0.1365 - AP.z) * SLOPE, 0.1365), [-Math.sin(CH), Math.cos(CH)]);   // starts behind the glass, so the two always meet
  for (const s of hero ? [1, 0.5, 0] : [1, 0]) {
    const a = CH * s;
    add(opening(EC + FT - FIL * Math.sin(a), FACE - FIL * (1 - Math.cos(a))), [-Math.sin(a), Math.cos(a)]);
  }
  for (const s of hero ? [0, 1 / 3, 2 / 3, 1] : [0, 0.5, 1]) {
    const a = s * Math.PI / 2;
    add(outline(EDGE * (1 - Math.sin(a)), FACE - EDGE * (1 - Math.cos(a))), [Math.sin(a), Math.cos(a)]);
  }
  for (const s of hero ? [0, 0.5, 1] : [0, 1]) {   // the sides run back with a hair of draft (moulded parts need it)
    const a = s * Math.PI / 2;
    add(outline(LIP.d - LIP.r * Math.cos(a), LIP.z - LIP.r * Math.sin(a)), [Math.cos(a), -Math.sin(a)]);
  }
  b.put(loft(rings, k, pn), body);
  // the parting line between bezel and housing: a dark 2 mm groove all round
  b.put(loft([outline(LIP.d, LIP.z - LIP.r), outline(0.0055, 0.1), outline(0.005, 0.0985)], k), M.charcoal);
}

/** Rear housing over the tube: lip at the seam, boxy front, taper to the neck, rounded back, back plate. */
function housing(b: Builder, body: THREE.Material, M: Materials, hero: boolean, k: number) {
  const front: Ring[] = hero
    ? [outline(0.005, 0.0985), outline(0.0028, 0.0972), outline(0.0018, 0.0945), [0.1928, 0.052, 0.4278, 0.023, 0.075], [0.1912, 0.052, 0.4262, 0.024, 0.066]]
    : [outline(0.005, 0.0985), outline(0.0018, 0.0945), [0.1912, 0.052, 0.4262, 0.024, 0.066]];
  const taperRings = hero
    ? [taper(HF, 0.052), taper(-0.05, 0.052), taper(-0.068, 0.0546), taper(-0.086, 0.064), taper(HB, Y0B)]
    : [taper(HF, 0.052), taper(-0.05, 0.052), taper(-0.086, 0.064), taper(HB, Y0B)];
  const back = hero
    ? [rear(0.004, 0.033, -0.216), rear(0.0105, 0.031, -0.224), rear(0.019, 0.027, -0.2285), rear(0.026, 0.022, -0.23)]
    : [rear(0.0105, 0.031, -0.224), rear(0.026, 0.022, -0.23)];
  const rings = [...front, ...taperRings, ...back];
  b.put(loft(rings, k), body);
  b.put(cap(rings[rings.length - 1], k), body);
  // the connector panel on the back
  b.put(new RoundedBoxGeometry(0.12, 0.085, 0.008, 1, 0.003), M.beige2, 0, 0.248, -0.231);

  // vents: slots through the roof and high on the flanks, where the heat of the tube leaves
  const seg = hero ? 2 : 1, W = 0.0035;
  const rows = hero ? [[-0.025, 0.085, 0.11, 0.011], [-0.125, 0.06, 0.066, 0.011]] : [[-0.03, 0.09, 0.105, 0.015]];
  for (const [z, len, half, pitch] of rows) for (let x = -half; x <= half + 1e-6; x += pitch)
    b.put(onSurface(slot(len, W, seg), V(x, Y1(z), z), V(0, SY, 1), V(0, 1, -SY)), M.rubber);
  const n = hero ? 9 : 5, pitch = hero ? 0.011 : 0.018;
  for (let i = 0; i < n; i++) {
    const z = -i * pitch, y = Y1(z) - R(z) - 0.022;   // they step down with the roof line
    for (const s of [-1, 1]) b.put(onSurface(slot(0.032, W, seg), V(s * X(z), y, z), V(0, 1, 0), V(s, 0, -SX)), M.rubber);
  }
}

/** Oval foot on four rubber pads, and the swivel dome the housing rocks on. */
function foot(b: Builder, M: Materials, hero: boolean) {
  const s = hero ? 28 : 16;
  const rim: [number, number][] = hero
    ? [[0, 0.002], [0.106, 0.002], [0.114, 0.0035], [0.119, 0.0075], [0.12, 0.011], [0.117, 0.0155], [0.108, 0.019], [0.09, 0.0215], [0.066, 0.023]]
    : [[0.117, 0], [0.12, 0.01], [0.11, 0.019], [0.066, 0.023]];   // no underside: it stands on the desk, and its edge stays crisp
  const dome: [number, number][] = hero
    ? [[0.07, 0.02], [0.068, 0.025], [0.062, 0.034], [0.052, 0.044], [0.04, 0.051], [0.02, 0.0545], [0, 0.0555]]
    : [[0.07, 0.02], [0.064, 0.032], [0.045, 0.05], [0, 0.0555]];
  b.at(0, 0, FOOT_Z, 0, () => {
    b.put(lathe(rim, s).scale(1, 1, 0.22 / 0.24), M.beige2);
    b.put(lathe(dome, s), M.beige2);       // its top is inside the flat underside of the housing (y 0.052)
    if (hero) for (const [x, z] of [[0.07, 0.06], [-0.07, 0.06], [0.07, -0.06], [-0.07, -0.06]])
      b.put(cyl(0.008, 0.008, 0.002, 8), M.rubber, x, 0.001, z);
  });
}

/** The chin: nameplate in the middle, controls on the right like every monitor of the time. */
function controls(b: Builder, M: Materials, kit: CrtKit) {
  const y = 0.079;
  b.put(box(0.064, 0.016, 0.0008), kit.materials.badge, 0, 0.116, FACE + 0.0004);
  // each button sits in its hole: the dark rim is the gap around it
  const button = (x: number, w: number, h: number, d: number, proud: number, r: number) => {
    b.put(box(w + 0.0016, h + 0.0016, 0.0006), M.rubber, x, y, FACE + 0.0003);
    b.put(new RoundedBoxGeometry(w, h, d, 1, r), M.beige2, x, y, FACE + proud - d / 2);
  };
  for (const x of [0.05, 0.067, 0.084, 0.101]) button(x, 0.012, 0.0065, 0.006, 0.0025, 0.0018);   // menu, -, +, select
  button(0.152, 0.018, 0.012, 0.008, 0.0035, 0.003);                                            // power
  b.put(cyl(0.0029, 0.0029, 0.0006, 12), M.rubber, 0.128, y, FACE + 0.0003, 0, Math.PI / 2);
  b.put(cyl(0.0019, 0.0019, 0.0024, 10), M.ledGreen, 0.128, y, FACE + 0.0004, 0, Math.PI / 2);
}

/** A cord from the back plate: falls, drifts sideways, lands on the desk and drapes over its back edge. */
function cablePath(x0: number, x1: number, r: number) {
  const L = (t: number) => x0 + (x1 - x0) * t, e = DESK_BACK;
  return [
    V(x0, 0.25, -0.256), V(L(0.05), 0.249, -0.27), V(L(0.15), 0.237, -0.281), V(L(0.3), 0.2, -0.2875),
    V(L(0.55), 0.1, -0.29), V(L(0.75), 0.03, -0.2915), V(L(0.88), 0.006 + r, -0.294), V(L(0.95), r, -0.2975),
    V(x1, r, -e), V(x1, r * 0.7, -e - r * 0.7), V(x1, 0, -e - r), V(x1, -0.04, -e - r),
  ];
}

function cables(b: Builder, M: Materials) {
  // power: an IEC inlet with the plug pushed in
  b.put(box(0.031, 0.024, 0.002), M.rubber, 0.03, 0.25, -0.2355);
  b.put(new RoundedBoxGeometry(0.026, 0.019, 0.028, 1, 0.004), M.rubber, 0.03, 0.25, -0.2505);
  // video: the captive VGA cable leaves through a rubber strain relief
  const boot = lathe([[0.0095, 0], [0.009, 0.006], [0.0062, 0.022], [0.0048, 0.03]], 10);
  b.put(boot.rotateX(-Math.PI / 2), M.rubber, -0.03, 0.25, -0.2345);
  for (const [x0, x1, r] of [[0.03, 0.05, 0.0035], [-0.03, -0.055, 0.004]])
    b.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePath(x0, x1, r), false, "centripetal"), 40, r, 6), M.rubber);
}

/**
 * The monitor. `body` defaults to M.beige (the far ones pass M.beigeOld); `screen`, if given, is lit
 * on the picture (the far ones get a coarser copy of the same bulged surface).
 */
export function crt(b: Builder, M: Materials, kit: CrtKit, o: { detail: Detail; body?: THREE.Material; screen?: THREE.Material | null }) {
  const hero = o.detail === "hero", body = o.body ?? M.beige, k = hero ? 5 : 2;
  bezel(b, body, M, hero, k);
  housing(b, body, M, hero, k);
  b.put(bulged(0.335, 0.265, 0.01, hero ? 12 : 6, hero ? 9 : 4), M.glass, 0, YC, GLASS_Z);
  if (o.screen) {
    const g = hero ? curvedScreen(SCREEN_SIZE.w, SCREEN_SIZE.h, 0.01) : bulged(SCREEN_SIZE.w, SCREEN_SIZE.h, 0.01, 8, 6);
    b.put(g, o.screen, SCREEN_LOCAL.x, SCREEN_LOCAL.y, SCREEN_LOCAL.z);
  }
  foot(b, M, hero);
  if (hero) { controls(b, M, kit); cables(b, M); }
}
