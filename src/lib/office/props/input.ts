import * as THREE from "three";
import { type Builder, V } from "@/lib/three/builder";
import { paint, rng } from "@/lib/three/paint";
import { drawLogo } from "@/lib/three/prints";
import type { Materials } from "@/lib/office/materials";

/*
 * His keyboard, mouse and mouse pad: a 1990s 104-key beige board and a two-button ball mouse.
 *
 * Frames (metres, y up, the typist sits toward +z):
 *  - keyboard: origin on the desk top under the centre of the case. The case is a wedge on feet,
 *    2.2 cm tall at the front edge and 3.6 cm at the back; the keys sit in a recessed well.
 *  - mouse:    origin on the desk top at the centre of the pad. The mouse lies a little right of and
 *    nearer the user than the pad centre, nose toward -z; `ry` turns it about its own centre.
 *
 * Nothing here is a plain box: shapes are rounded outlines lofted into skins, so every visible edge
 * has a radius. One keycap mesh is made per size and row and cloned; the Builder merges per material,
 * so 104 keycaps cost triangles, not draw calls.
 */

export type Detail = "hero" | "bg";

/* ---------- lofting: rounded outlines joined into skins ---------- */

/** A horizontal rounded rectangle at height y, centred on (0, cz). hx = hz = 0 is a single point. */
interface Ring { hx: number; hz: number; r: number; y: number; cz?: number }

/** k points per corner, counter-clockwise seen from above (+x first, then -z), so skins face outward. */
function outline({ hx, hz, r, cz = 0 }: Ring, k: number) {
  const rr = k > 1 ? Math.min(r, hx, hz) : 0, pts: number[][] = [];
  for (let q = 0; q < 4; q++) {
    const sx = q === 0 || q === 3 ? 1 : -1, sz = q < 2 ? -1 : 1;
    for (let i = 0; i < k; i++) {
      const a = ((q + (k > 1 ? i / (k - 1) : 0.5)) * Math.PI) / 2;
      pts.push([sx * (hx - rr) + rr * Math.cos(a), cz + sz * (hz - rr) - rr * Math.sin(a)]);
    }
  }
  return pts;
}

/** A ring shrunk to its centre line (or point): closes a skin flat. */
const mid = (R: Ring): Ring => ({ hx: Math.max(R.hx - R.hz, 0), hz: Math.max(R.hz - R.hx, 0), r: 0, y: R.y, cz: R.cz });

/**
 * Join rings into skins. Rings in one strip share vertices (smooth shading); separate strips meet at a
 * crease. Draw each strip like a profile, from the outside in (up the wall, over the top, to the centre),
 * and the normals face out. UVs are a plan projection over the bounds, so a print maps across the top.
 * `warp` bends the positions before normals are computed.
 */
function loft(strips: Ring[][], k: number, warp?: (p: THREE.Vector3) => void) {
  const pos: number[] = [], idx: number[] = [];
  for (const strip of strips) {
    let prev: number[] = [];
    for (const R of strip) {
      const pts = R.hx < 1e-7 && R.hz < 1e-7 ? [[0, R.cz ?? 0]] : outline(R, k);
      const cur = pts.map(([x, z]) => pos.push(x, R.y, z) / 3 - 1);
      const n = Math.max(prev.length, cur.length);
      const A = (i: number) => prev[prev.length === 1 ? 0 : i % n], B = (i: number) => cur[cur.length === 1 ? 0 : i % n];
      if (prev.length) for (let i = 0; i < n; i++) {
        if (prev.length > 1) idx.push(A(i), A(i + 1), B(i + 1));
        if (cur.length > 1) idx.push(A(i), B(i + 1), B(i));
      }
      prev = cur;
    }
  }
  const g = new THREE.BufferGeometry(), P = new THREE.Float32BufferAttribute(pos, 3);
  g.setAttribute("position", P);
  g.setIndex(idx);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!, uv: number[] = [];
  for (let i = 0; i < P.count; i++) uv.push((P.getX(i) - min.x) / (max.x - min.x || 1), (max.z - P.getZ(i)) / (max.z - min.z || 1));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  if (warp) {
    const v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) { warp(v.fromBufferAttribute(P, i)); P.setXYZ(i, v.x, v.y, v.z); }
  }
  g.computeVertexNormals();
  return g;
}

/** A curve that cannot sink: points below `floor(x, z)` are lifted onto it. Cables lie on things. */
class Resting extends THREE.Curve<THREE.Vector3> {
  private path: THREE.Curve<THREE.Vector3>;
  private floor: (x: number, z: number) => number;
  constructor(path: THREE.Curve<THREE.Vector3>, floor: (x: number, z: number) => number) {
    super();
    this.path = path;
    this.floor = floor;
  }
  override getPoint(t: number, out = new THREE.Vector3()) {
    this.path.getPoint(t, out);
    out.y = Math.max(out.y, this.floor(out.x, out.z));
    return out;
  }
}

/** A round cable along `pts`, resting on `floor`. Sunk by 15 %, so its flat underside facet touches. */
function cable(pts: THREE.Vector3[], r: number, floor: (x: number, z: number) => number, seg: number, sides: number) {
  const path = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  return new THREE.TubeGeometry(new Resting(path, (x, z) => floor(x, z) + r * 0.85), seg, r, sides);
}

/** Open-ended cone along -z (thick end toward +z): rubber strain reliefs where cables leave a case. */
function boot(r0: number, r1: number, len: number, sides: number) {
  return new THREE.CylinderGeometry(r0, r1, len, sides, 1, true).rotateX(Math.PI / 2);
}

/* =====================================================================
   Keyboard
   ===================================================================== */

const PITCH = 0.019;
const CASE = { hx: 0.23, hz: 0.085, r: 0.014, t: 0.023 };   // half extents, plan corner radius, thickness it is drawn at
const UNDER = { front: 0.003, back: 0.009 };                // underside: on rubber pads in front, fold-out feet behind
const OVER = { front: 0.022, back: 0.036 };                 // top of the case at its front and back edges
const X0 = -11.25 * PITCH, Z0 = -0.053;                     // left edge of Esc, back edge of the function row
const WELL = (() => {
  const back = Z0 - 0.0025, front = Z0 + 6.5 * PITCH + 0.0025;
  return { hx: -X0 + 0.0025, hz: (front - back) / 2, cz: (front + back) / 2, back, depth: 0.005 };
})();

const towardBack = (z: number) => (CASE.hz - z) / (2 * CASE.hz);       // 0 at the front edge, 1 at the back
const under = (z: number) => UNDER.front + (UNDER.back - UNDER.front) * towardBack(z);
const over = (z: number) => OVER.front + (OVER.back - OVER.front) * towardBack(z);
/** The case is drawn flat and CASE.t thick; this wedges it onto its feet so the top climbs toward the back. */
const wedge = (p: THREE.Vector3) => { p.y = under(p.z) + (p.y / CASE.t) * (over(p.z) - under(p.z)); };
/** Height of the key well's floor (the plate the keys stand on), and its slope toward the typist. */
const plateY = (z: number) => under(z) + (1 - WELL.depth / CASE.t) * (over(z) - under(z));
const TILT = Math.atan((plateY(-CASE.hz) - plateY(CASE.hz)) / (2 * CASE.hz));

/** Sculpted rows, like a Model M: keycap height and top angle per row (+ turns the top toward the typist). */
const ROWS = [
  { h: 0.0092, tilt: 0.1 },     // function row
  { h: 0.0096, tilt: 0.13 },    // numbers
  { h: 0.0088, tilt: 0.06 },    // QWERTY
  { h: 0.0084, tilt: 0 },       // home row
  { h: 0.0088, tilt: -0.07 },   // shift row
  { h: 0.0088, tilt: -0.07 },   // space row
];
const DISH = 0.0005;   // the shallow dip in each keycap top
const SINK = 0.0004;   // keycaps stand a hair into the plate, so no light leaks under a skirt

interface Key { row: number; x: number; w: number; d: number; dark: boolean }

/** The US 104-key layout in pitches: x from the left edge of Esc, rows from the function row (0) to space (5). */
const KEYS: Key[] = [];
{
  const add = (row: number, x: number, w = 1, dark = false, d = 1) => { KEYS.push({ row, x, w, d, dark }); };
  const run = (row: number, x: number, n: number, dark = false) => { for (let i = 0; i < n; i++) add(row, x + i, 1, dark); };
  add(0, 0, 1, true);                                                          // Esc
  for (let i = 0; i < 12; i++) add(0, 2 + i + Math.floor(i / 4) * 0.5, 1, true); // F1-F12, groups of four
  run(0, 15.25, 3, true);                                                      // Print Screen, Scroll Lock, Pause
  run(1, 0, 13); add(1, 13, 2, true);                                          // ` 1 ... = Backspace
  add(2, 0, 1.5, true); run(2, 1.5, 12); add(2, 13.5, 1.5, true);              // Tab Q ... ] \
  add(3, 0, 1.75, true); run(3, 1.75, 11); add(3, 12.75, 2.25, true);          // Caps A ... ' Enter
  add(4, 0, 2.25, true); run(4, 2.25, 10); add(4, 12.25, 2.75, true);          // Shift Z ... / Shift
  for (const x of [0, 1.25, 2.5, 10, 11.25, 12.5, 13.75]) add(5, x, 1.25, true); // Ctrl Win Alt, Alt Win Menu Ctrl
  add(5, 3.75, 6.25, true);                                                    // space bar
  run(1, 15.25, 3, true); run(2, 15.25, 3, true);                              // Insert Home PgUp, Delete End PgDn
  add(4, 16.25, 1, true); run(5, 15.25, 3, true);                              // inverted-T arrows
  run(1, 18.5, 4, true);                                                       // Num Lock / * -
  for (const row of [2, 3, 4]) run(row, 18.5, 3);                              // 7-9, 4-6, 1-3
  add(2, 21.5, 1, true, 2); add(4, 21.5, 1, true, 2);                          // tall + and Enter
  add(5, 18.5, 2); add(5, 20.5);                                               // wide 0, and .
}

const rowZ = (row: number) => Z0 + (row + (row > 0 ? 0.5 : 0)) * PITCH;      // back edge of a row; half a pitch after the F row
const keyCentre = (q: Key) => [X0 + (q.x + q.w / 2) * PITCH, rowZ(q.row) + (q.d * PITCH) / 2];
const profile = (q: Key) => q.d === 1 ? ROWS[q.row]
  : { h: (ROWS[q.row].h + ROWS[q.row + 1].h) / 2, tilt: (ROWS[q.row].tilt + ROWS[q.row + 1].tilt) / 2 };

/** Centre of a keycap's top (the bottom of its dish), in the keyboard frame. */
function keyTop(q: Key) {
  const [x, z] = keyCentre(q), H = profile(q).h - DISH;
  return V(x, plateY(z) - SINK + H * Math.cos(TILT), z + H * Math.sin(TILT));
}
const homeKey = (x: number) => KEYS.find(q => q.row === 3 && q.x === x)!;

/** Where the typist's fingertips rest (home row F and J key tops), in the keyboard frame — the engine poses his hands here. */
export const HOME_KEYS: { left: THREE.Vector3; right: THREE.Vector3 } = { left: keyTop(homeKey(4.75)), right: keyTop(homeKey(7.75)) };

/**
 * A sculpted keycap, w x d at the skirt: the sides draft in 2 mm, a 0.8 mm round turns onto the top
 * (18 mm skirt, about 13 mm top on a 1u key), the top dips by `dish` and leans by the row's `tilt`.
 * The lean is a shear, so the skirt stays flat on the plate. Origin at the centre of the skirt bottom.
 */
function keycap(w: number, d: number, h: number, tilt: number, dish: number) {
  const hx = w / 2 - 0.0005, hz = d / 2 - 0.0005;
  const at = (s: number, y: number, r: number): Ring => ({ hx: hx - s, hz: hz - s, r, y });
  const top = at(0.0028, h, 0.0016);
  // nearly square tops dip to a point, long ones (Shift, space, Enter) to a line along their length
  const dip = Math.abs(top.hx - top.hz) < 0.003 ? { hx: 0, hz: 0, r: 0, y: h - dish } : { ...mid(top), y: h - dish };
  const t = Math.tan(tilt);
  return loft([[at(0, 0, 0.001), at(0.002, h - 0.0008, 0.0018), top, dip]], 3, p => { p.y -= (p.y / h) * p.z * t; });
}

/** A 104-key beige keyboard. Frame: origin on the desk top at the keyboard's centre; the typist sits toward +z. */
export function keyboard(b: Builder, M: Materials, o: { detail: Detail }) {
  const hero = o.detail === "hero", T = CASE.t, floor = T - WELL.depth;
  const O = (s: number, y: number): Ring => ({ hx: CASE.hx - s, hz: CASE.hz - s, r: CASE.r - s, y });
  const W = (e: number, y: number): Ring => ({ hx: WELL.hx + e, hz: WELL.hz + e, r: 0.004 + e, y, cz: WELL.cz });

  /* the case: underside, wall, the parting line of the two shells, a 4.5 mm round onto the top, a rolled lip into the well */
  const skin = hero
    ? [O(0.0016, 0), O(0.0003, 0.0004), O(0, 0.0014),
      O(0, 0.008), O(0.0007, 0.0085), O(0, 0.009),
      O(0, T - 0.0045), O(0.0006, T - 0.00225), O(0.00225, T - 0.0006), O(0.0045, T),
      W(0.0016, T), W(0.0005, T - 0.0005), W(0, T - 0.0016), W(0, floor)]
    : [O(0.0016, 0), O(0, 0.002), O(0, T - 0.004), O(0.004, T), W(0, T), W(0, floor)];
  b.put(loft([[mid(O(0, 0)), O(0.0016, 0)], skin], hero ? 5 : 2, wedge), M.beige);
  b.put(loft([[W(0, floor), mid(W(0, floor))]], hero ? 5 : 2, wedge), M.charcoal);    // dark barrel plate between the keys

  /* the indicator panel fills the well above the numpad, flush with the bezel, with three LED windows */
  const px0 = X0 + 18.5 * PITCH - 0.0012, px1 = WELL.hx - 0.0004, pz0 = WELL.back + 0.0004, pz1 = rowZ(0) + PITCH + 0.003;
  const pcx = (px0 + px1) / 2, pcz = (pz0 + pz1) / 2;
  const PR = (s: number, y: number): Ring => ({ hx: (px1 - px0) / 2 - s, hz: (pz1 - pz0) / 2 - s, r: 0.002 - s, y, cz: pcz });
  const panel = hero
    ? [PR(0, floor - 0.0005), PR(0, T - 0.0015), PR(0.00035, T - 0.00065), PR(0.0012, T - 0.0003), mid(PR(0.0012, T - 0.0003))]
    : [PR(0, floor - 0.0005), PR(0.001, T - 0.0003), mid(PR(0.001, T - 0.0003))];
  b.put(loft([panel], hero ? 3 : 1, wedge), M.beige, pcx);
  if (hero) [M.ledGreen, M.black, M.black].forEach((mat, i) => {      // Num Lock on, Caps and Scroll Lock off
    const L = (hx: number, hz: number, r: number, y: number): Ring => ({ hx, hz, r, y, cz: pcz + 0.002 });
    const lens = L(0.0022, 0.001, 0.0005, T + 0.0001);
    b.put(loft([[L(0.0024, 0.0012, 0.0006, T - 0.0008), lens, mid(lens)]], 2, wedge), mat, pcx + (i - 1) * PITCH);
  });

  /* keys */
  if (hero) {
    const shapes = new Map<string, THREE.BufferGeometry>();
    for (const q of KEYS) {
      const id = `${q.w}:${q.d}:${q.row}`, [x, z] = keyCentre(q);
      let g = shapes.get(id);
      if (!g) {
        const { h, tilt } = profile(q);
        shapes.set(id, g = keycap(q.w * PITCH, q.d * PITCH, h, tilt, q.w > 6 ? 0 : DISH));   // the space bar is flat
      }
      b.put(g.clone(), q.dark ? M.keyDark : M.key, x, plateY(z) - SINK, z, 0, TILT);
    }
    for (const g of shapes.values()) g.dispose();
  } else {
    // far away: one tapered bar per row or block of keys
    const bar = (x0: number, x1: number, r0: number, r1: number, mat: THREE.Material) => {
      const z0 = rowZ(r0), z1 = rowZ(r1) + PITCH, top: Ring = { hx: ((x1 - x0) * PITCH) / 2 - 0.0028, hz: (z1 - z0) / 2 - 0.0028, r: 0, y: 0.0088 };
      const g = loft([[{ hx: ((x1 - x0) * PITCH) / 2 - 0.0005, hz: (z1 - z0) / 2 - 0.0005, r: 0, y: 0 }, top, mid(top)]], 1);
      b.put(g, mat, X0 + ((x0 + x1) / 2) * PITCH, plateY((z0 + z1) / 2) - SINK, (z0 + z1) / 2, 0, TILT);
    };
    bar(0, 15, 0, 0, M.keyDark); bar(15.25, 18.25, 0, 0, M.keyDark);
    for (let r = 1; r <= 5; r++) bar(0, 15, r, r, M.key);
    bar(15.25, 18.25, 1, 2, M.keyDark); bar(16.25, 17.25, 4, 4, M.keyDark); bar(15.25, 18.25, 5, 5, M.keyDark);
    bar(18.5, 22.5, 1, 5, M.key);
  }

  /* feet: rubber pads under the front, fold-out legs at the back */
  if (hero) for (const s of [-1, 1]) {
    const hf = under(0.073) + 0.0005;
    b.put(new THREE.CylinderGeometry(0.0055, 0.006, hf, 8), M.rubber, s * 0.19, hf / 2, 0.073);
    const leg: Ring = { hx: 0.016, hz: 0.0022, r: 0.001, y: 0 };
    b.put(loft([[mid(leg), leg, { ...leg, y: under(-0.074) + 0.001 }]], 2), M.beige2, s * 0.185, 0, -0.074);
  }

  /* cable: out of a strain relief at the back centre, down onto the desk, back to behind the monitor */
  const exitY = 0.014, bz = -CASE.hz, R = 0.0022;
  b.put(boot(0.0042, 0.003, 0.014, hero ? 10 : 5), M.rubber, 0, exitY, bz - 0.006);
  const run = [V(0, exitY, bz + 0.004), V(0, exitY - 0.0005, bz - 0.013), V(0.001, 0.009, bz - 0.026), V(0.004, 0, bz - 0.05),
    V(0.014, 0, -0.175), V(0.022, 0, -0.225), V(0.012, 0, -0.275), V(-0.006, 0, -0.32)];
  b.put(cable(run, R, () => 0, hero ? 32 : 10, hero ? 6 : 3), M.rubber);
}

/* =====================================================================
   Mouse and pad
   ===================================================================== */

const MS = { l: 0.0575, w: 0.032, h: 0.036, hump: 0.012 };   // half length, half width, height, palm hump behind the centre
const PAD = { hx: 0.115, hz: 0.095, t: 0.004, r: 0.014 };
const MOUSE_AT = { x: 0.012, z: 0.012 };                     // where the mouse lies on the pad
const CROSS = 2.4;                                           // cross-section exponent: a full crown, steep sides
const pw = (v: number, p: number) => Math.pow(Math.max(v, 0), p);

/** Side profile: highest over the palm, an easy slope down to the nose, a quicker one at the tail. */
function mouseH(z: number) {
  const nose = z < MS.hump, e = nose ? (MS.hump - z) / (MS.l + MS.hump) : (z - MS.hump) / (MS.l - MS.hump), p = nose ? 2.1 : 2.6;
  return MS.h * pw(1 - pw(e, p), 1 / p);
}
/** Plan: a soap bar, a little wider at the tail under the palm. */
const mouseW = (z: number) => MS.w * (1 + (0.07 * z) / MS.l) * pw(1 - pw(Math.abs(z) / MS.l, 3), 1 / 3);
/** Shell height over plan point (x, z); `s` shrinks width and height (the dark inner moulding). */
function mouseY(x: number, z: number, s: number[] = [1, 1]) {
  const w = mouseW(z) * s[0];
  return w > 0 ? mouseH(z) * s[1] * pw(1 - pw(Math.abs(x) / w, CROSS), 1 / CROSS) : 0;
}
/** Exact surface normal (gradient of the implicit shape), so pieces built separately shade as one. */
function mouseN(x: number, y: number, z: number, out: THREE.Vector3) {
  const zc = Math.min(Math.max(z, -MS.l + 3e-4), MS.l - 3e-4), e = 1e-5;
  const G = (x: number, y: number, z: number) => pw(Math.abs(x) / mouseW(z), CROSS) + pw(Math.abs(y) / mouseH(z), CROSS);
  out.set(G(x + e, y, zc) - G(x - e, y, zc), G(x, y + e, zc) - G(x, y - e, zc), G(x, y, zc + e) - G(x, y, zc - e));
  return out.lengthSq() > 1e-18 ? out.normalize() : out.set(x, 0, z).normalize();
}
/** Distance from `pole` to the outline along plan angle a (0 = +x, 90° = toward the nose). */
function reach([px, pz]: number[], a: number, sx: number) {
  const dx = Math.cos(a), dz = -Math.sin(a);
  let lo = 0, hi = 0.15;
  for (let k = 0; k < 32; k++) {
    const m = (lo + hi) / 2, x = px + dx * m, z = pz + dz * m;
    if (Math.abs(z) < MS.l && Math.abs(x) < mouseW(z) * sx) lo = m; else hi = m;
  }
  return lo;
}

/** Which edges of a shell piece are parting lines (a0/a1: up to which outline fraction the side edge is one). */
interface Rims { a0?: number; a1?: number; inner?: boolean; outer?: boolean }

/**
 * One moulded piece of the mouse shell: plan angles a0..a1 seen from `pole`, at fractions `rings` of
 * the way out to the outline. Seams are where pieces part, so putting the pole at a seam corner makes
 * every seam a mesh line. Parting edges roll down into the gap, the way moulded edges do.
 */
function shellPiece(pole: number[], a0: number, a1: number, n: number, rings: number[], rims: Rims = {}, s = [1, 1]) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const pt = (a: number, rho: number) => {
    const r = reach(pole, a, s[0]) * rho, x = pole[0] + Math.cos(a) * r, z = pole[1] - Math.sin(a) * r;
    return V(x, mouseY(x, z, s), z);
  };
  const ra0 = rims.a0 ?? -1, ra1 = rims.a1 ?? -1, last = rings.length - 1, nn = V(0, 0, 0), dir = V(0, 0, 0);
  let prev: number[] = [];
  rings.forEach((rho, j) => {
    const cur: number[] = [];
    for (let i = 0; i <= (rho === 0 ? 0 : n); i++) {
      const a = a0 + ((a1 - a0) * i) / n, p = pt(a, rho);
      mouseN(p.x, p.y, p.z, nn);
      dir.set(0, 0, 0);
      if (rho === 0) {
        if (ra0 >= 0) { const m = (a0 + a1) / 2; dir.set(-Math.cos(m), 0, Math.sin(m)); }   // the corner points into both gaps
      } else {
        const side = i === 0 ? rho <= ra0 : i === n ? rho <= ra1 : true;
        if (i === 0 && rho <= ra0) dir.add(pt(a0 - 0.02, rho).sub(p));
        if (i === n && rho <= ra1) dir.add(pt(a1 + 0.02, rho).sub(p));
        if (side && j === last && rims.outer) dir.add(pt(a, rho + 0.01).sub(p));
        if (side && j === 0 && rims.inner) dir.add(pt(a, rho - 0.01).sub(p));
      }
      if (dir.lengthSq() > 0) {
        dir.addScaledVector(nn, -dir.dot(nn)).normalize();
        p.addScaledVector(nn, -0.00035);
        nn.addScaledVector(dir, 1.2).normalize();
      }
      pos.push(p.x, p.y, p.z); nor.push(nn.x, nn.y, nn.z); uv.push(i / n, rho);
      cur.push(pos.length / 3 - 1);
    }
    if (prev.length) for (let i = 0; i < n; i++) {
      const I = (k: number) => prev[prev.length === 1 ? 0 : k];
      idx.push(cur[i], cur[i + 1], I(i + 1));
      if (prev.length > 1) idx.push(cur[i], I(i + 1), I(i));
    }
    prev = cur;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Where the mouse is (top centre of the mouse body) in the mouse frame. The palm hump is 12 mm behind it (+z, before `ry`). */
export const MOUSE_TOP: THREE.Vector3 = V(MOUSE_AT.x, PAD.t + mouseY(0, 0), MOUSE_AT.z);

/** The mouse pad print: company swag, navy cloth, worn pale where the mouse runs. Call once; the engine disposes it. */
export function createInputKit(): { materials: { pad: THREE.Material }; textures: THREE.Texture[] } {
  const map = paint(512, 424, (g, w, h) => {
    const r = rng(23);
    g.fillStyle = "#1b2b4a";
    g.fillRect(0, 0, w, h);
    drawLogo(g, 50, 46, 46);
    g.fillStyle = "#e4e8f0";
    g.font = "bold 19px Arial, sans-serif";
    g.textBaseline = "middle";
    g.fillText("ARTIFICIALSLOP", 82, 47);
    // years of use: the print rubbed through in specks, the cloth paled where the mouse runs, darker under the wrist
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(27,43,74,${0.3 + r() * 0.5})`; g.fillRect(14 + r() * 230, 18 + r() * 58, 1 + r() * 2, 1 + r() * 2); }
    const wear = g.createRadialGradient(w * 0.56, h * 0.5, 8, w * 0.56, h * 0.5, w * 0.34);
    wear.addColorStop(0, "rgba(160,168,182,0.2)");
    wear.addColorStop(1, "rgba(160,168,182,0)");
    g.fillStyle = wear;
    g.fillRect(0, 0, w, h);
    const wrist = g.createRadialGradient(w * 0.55, h * 1.02, 10, w * 0.55, h * 1.02, w * 0.3);
    wrist.addColorStop(0, "rgba(8,10,16,0.22)");
    wrist.addColorStop(1, "rgba(8,10,16,0)");
    g.fillStyle = wrist;
    g.fillRect(0, 0, w, h);
    // the weave: fine light and dark fibres
    for (let i = 0; i < 14000; i++) {
      g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${0.025 + r() * 0.04})` : `rgba(0,0,0,${0.04 + r() * 0.06})`;
      g.fillRect(r() * w, r() * h, 1, 1);
    }
  });
  return { materials: { pad: new THREE.MeshStandardMaterial({ map, roughness: 0.95 }) }, textures: [map] };
}

/** Mouse pad: black foam with a rounded edge, the printed cloth laminated on top. */
function pad(b: Builder, M: Materials, kit: ReturnType<typeof createInputKit>, hero: boolean) {
  const R = (s: number, y: number): Ring => ({ hx: PAD.hx - s, hz: PAD.hz - s, r: PAD.r - s, y });
  const k = hero ? 4 : 2;
  b.put(loft([hero ? [mid(R(0, 0)), R(0.0004, 0), R(0, 0.0005), R(0, 0.0032)] : [R(0, 0), R(0, 0.0032)]], k), M.rubber);
  const cloth = hero ? [R(0, 0.0032), R(0.0002, 0.0038), R(0.0007, PAD.t)] : [R(0, 0.0032), R(0.0005, PAD.t)];
  b.put(loft([[...cloth, mid(cloth[cloth.length - 1])]], k), kit.materials.pad);
}

/** Mouse on its pad. Frame: origin on the desk top at the pad centre. */
export function mouse(b: Builder, M: Materials, kit: ReturnType<typeof createInputKit>, o: { detail: Detail; ry?: number }) {
  const hero = o.detail === "hero", ry = o.ry ?? 0;
  pad(b, M, kit, hero);
  b.at(MOUSE_AT.x, PAD.t, MOUSE_AT.z, ry, () => {
    if (!hero) { b.put(shellPiece([0, 0], 0, 2 * Math.PI, 10, [0, 0.55, 0.88, 1]), M.beige); return; }
    // rings spaced evenly around the cross-section's arc, so the steep sides get as many as the crown
    const D = Array.from({ length: 9 }, (_, j) => j === 0 ? 0 : pw(Math.cos((Math.PI / 2) * (1 - j / 8)), 2 / CROSS));
    const zs = -0.0125, gap = 0.0007, seam = D[5], dS = 0.008;   // buttons: front of zs, inside the side seam at D[5]
    const body = [0, zs + gap / 2], btn = [D[0], D[1], D[2], D[3], D[4], seam - dS];
    b.put(shellPiece(body, Math.PI, 2 * Math.PI, 20, [...D.slice(0, 6), seam + dS, D[6], D[7], 1], { a0: seam, a1: seam }), M.beige);
    b.put(shellPiece(body, 0, Math.PI, 20, [seam + dS, D[6], D[7], 1], { inner: true }), M.beige);
    b.put(shellPiece([gap / 2, zs - gap / 2], 0, Math.PI / 2, 10, btn, { a0: 1, a1: 1, outer: true }), M.beige);
    b.put(shellPiece([-gap / 2, zs - gap / 2], Math.PI / 2, Math.PI, 10, btn, { a0: 1, a1: 1, outer: true }), M.beige);
    b.put(shellPiece([0, zs + 0.003], 0, Math.PI, 8, [0, 0.45, 0.75, 0.92], {}, [0.94, 0.982]), M.charcoal);   // seen through the seams
    const base: THREE.Vector2[] = [];
    for (let i = 0; i <= 12; i++) { const z = MS.l * ((2 * i) / 12 - 1); base.push(new THREE.Vector2(mouseW(z), z)); }
    for (let i = 11; i > 0; i--) base.push(new THREE.Vector2(-base[i].x, base[i].y));
    b.put(new THREE.ShapeGeometry(new THREE.Shape(base)), M.beige2, 0, 0.0002, 0, 0, Math.PI / 2);
    b.put(boot(0.0028, 0.0019, 0.008, 8), M.rubber, 0, 0.0085, -0.0587);
  });
  if (!hero) return;
  // the cord: out of the nose, down onto the pad, curving left over its back edge onto the desk toward the monitor
  const local = (x: number, y: number, z: number) => V(x, y, z).applyAxisAngle(V(0, 1, 0), ry).add(V(MOUSE_AT.x, PAD.t, MOUSE_AT.z));
  const onPad = (x: number, z: number) => Math.abs(x) < PAD.hx && Math.abs(z) < PAD.hz ? PAD.t : 0;
  const pts = [local(0, 0.0085, -0.053), local(0, 0.008, -0.064), local(-0.002, 0.003, -0.076),
    V(-0.014, PAD.t, -0.078), V(-0.04, PAD.t, -0.086), V(-0.054, PAD.t, -0.093), V(-0.064, 0, -0.108),
    V(-0.09, 0, -0.17), V(-0.125, 0, -0.24), V(-0.16, 0, -0.3)];
  b.put(cable(pts, 0.0016, onPad, 28, 5), M.rubber);
}
