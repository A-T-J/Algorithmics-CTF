import * as THREE from "three";
import { type Builder, cyl, lathe } from "@/lib/three/builder";
import { rng } from "@/lib/three/paint";
import type { Materials } from "../materials";

/**
 * A 2000s task chair, the kind in every cube farm: upholstered seat and back on black plastic
 * shells, a synchro-tilt mechanism, a gas lift in a telescoping shroud, a polished five-star base
 * on twin-wheel casters, T-arms.
 *
 * Frame: origin on the floor under the gas lift, the sitter faces -z, the backrest is toward +z.
 * Seat cushion x in [-0.245, 0.245], z in [-0.235, 0.235], top at CHAIR_SEAT_Y. Everything above
 * the gas lift rises by `lift`; the backrest and its spine tilt by `recline` about PIVOT, inside
 * the mechanism where the real tilt axle is. The base turns freely under the seat, so its angle
 * and each caster's swivel come from `seed`.
 *
 * Soft parts are ring stacks (`stack`): one outline, inset and pushed to a depth ring by ring, so
 * edges can be rolled, seams pulled in, and the result bent (`warp`) like foam on a shell.
 */
export type Detail = "hero" | "bg";

const D90 = Math.PI / 2;
/* seat */
const SEAT_Y0 = 0.389;                      // underside of the seat cushion
const SEAT_T = 0.075;                       // cushion thickness at the edge
const SEAT_CROWN = 0.006;                   // unsat foam domes up in the middle
const FALL = 0.022, FALL_Z = -0.105;        // waterfall front: drops 22 mm over the front 13 cm
/* back, in its own frame: cushion centre, z = 0 on the cushion's back face, +z away from the sitter */
const BACK_T = 0.06, BACK_CROWN = 0.008;
const LUMBAR = 0.012, LUMBAR_Y = -0.19;     // lumbar roll, ~0.25 m above the seat
const BEND = 0.6;                           // the back wraps round the sitter on this radius
const BACK_AT = new THREE.Vector3(0, 0.91, 0.27);   // origin of the back frame, upright
const PIVOT = new THREE.Vector3(0, 0.345, 0.12);    // tilt axle inside the mechanism
const RECLINE = 0.12;
/* arms and base */
const ARM_X = 0.3, ARM_Z = 0.04, PAD_Y = 0.64;     // upright centre; underside of the armpad
const TIP = 0.31;                           // caster stems, radius from the column

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/* ---------- the back's placement, and the anchors a sitter is posed against ---------- */

/** Rotation about the tilt axle. */
function tilt(rec: number) {
  return new THREE.Matrix4().makeTranslation(PIVOT.x, PIVOT.y, PIVOT.z)
    .multiply(new THREE.Matrix4().makeRotationX(rec))
    .multiply(new THREE.Matrix4().makeTranslation(-PIVOT.x, -PIVOT.y, -PIVOT.z));
}
/** Back frame -> chair frame (before lift). */
function backMatrix(rec: number) {
  return tilt(rec).multiply(new THREE.Matrix4().makeTranslation(BACK_AT.x, BACK_AT.y, BACK_AT.z));
}
/** How far the back cushion's face stands proud of its flat stack: pillow crown plus lumbar roll. */
function puff(x: number, y: number) {
  return BACK_CROWN * Math.max(0, 1 - (x / 0.235) ** 2) * Math.max(0, 1 - (y / 0.265) ** 2)
    + LUMBAR * Math.exp(-(((y - LUMBAR_Y) / 0.1) ** 2)) * Math.max(0, 1 - (x / 0.26) ** 2);
}
/** z of the back cushion's face on the centre line, at chair height y. */
function frontZ(y: number, rec: number) {
  const m = backMatrix(rec), v = new THREE.Vector3();
  let lo = -0.26, hi = 0.26;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    v.set(0, mid, -BACK_T - puff(0, mid)).applyMatrix4(m);
    if (v.y < y) lo = mid; else hi = mid;
  }
  return v.z;
}

/** Seat top surface height at the default gas-lift height. The developer sits on this. */
export const CHAIR_SEAT_Y = SEAT_Y0 + SEAT_T + SEAT_CROWN;          // 0.470
/** Front face of the back cushion at seat height + 0.3 m, in the chair frame (z). */
export const CHAIR_BACK_Z = frontZ(CHAIR_SEAT_Y + 0.3, RECLINE);    // ~0.245

/* ---------- geometry helpers ---------- */

type P2 = [number, number];
interface Outline { p: P2[]; n: P2[] }
/** A ring of a stack: inset from the outline, depth, scale toward the centre (0 = a single point). */
type Ring = [d: number, z: number, l?: number];

/**
 * A convex outline wrapped round corner circles [cx, cy, r] given CCW: `arc` segments per corner,
 * straight runs cut every `step` m. Each sample keeps its outward normal, so p - d*n is the exact
 * outline inset by d (for d up to the smallest corner radius).
 */
function outline(cs: [number, number, number][], arc: number, step: number): Outline {
  const k = cs.length, p: P2[] = [], n: P2[] = [];
  const run = cs.map(([x0, y0, r0], i): P2 => {        // outward normal of the tangent i -> i+1
    const [x1, y1, r1] = cs[(i + 1) % k], dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
    const s = (r0 - r1) / L, c = Math.sqrt(1 - s * s);
    return [(dy / L) * c + (dx / L) * s, (-dx / L) * c + (dy / L) * s];
  });
  cs.forEach(([cx, cy, r], i) => {
    const a0 = Math.atan2(run[(i + k - 1) % k][1], run[(i + k - 1) % k][0]);
    let a1 = Math.atan2(run[i][1], run[i][0]);
    if (a1 < a0) a1 += Math.PI * 2;
    for (let j = 0; j <= arc; j++) {
      const a = lerp(a0, a1, j / arc), c = Math.cos(a), s = Math.sin(a);
      p.push([cx + r * c, cy + r * s]); n.push([c, s]);
    }
    const [nx, ny] = run[i], [x1, y1, r1] = cs[(i + 1) % k];
    const sx = cx + r * nx, sy = cy + r * ny, ex = x1 + r1 * nx, ey = y1 + r1 * ny;
    const m = Math.max(1, Math.round(Math.hypot(ex - sx, ey - sy) / step));
    for (let j = 1; j < m; j++) { p.push([lerp(sx, ex, j / m), lerp(sy, ey, j / m)]); n.push([nx, ny]); }
  });
  return { p, n };
}
/** Rounded rectangle centred on the origin; the top and bottom may differ in width and radius. */
function rrect(w: number, h: number, r: number, arc: number, step: number, wTop = w, rTop = r) {
  const b = [w / 2 - r, -h / 2 + r, r] as [number, number, number], t = [wTop / 2 - rTop, h / 2 - rTop, rTop] as [number, number, number];
  return outline([b, t, [-t[0], t[1], rTop], [-b[0], b[1], r]], arc, step);
}
/** Rings round a rolled edge: centre (d, z), radius r, angle b0 -> b1 (0 = facing outward, +-90° = facing +-z); the start ring is left out. */
const roll = (d: number, z: number, r: number, b0: number, b1: number, n: number) =>
  Array.from({ length: n }, (_, j): Ring => {
    const b = lerp(b0, b1, (j + 1) / n);
    return [d - r * Math.cos(b), z + r * Math.sin(b)];
  });

/** Box-projected uvs, 1 uv = 0.5 m (the scale chairFabric's repeat was set for). Offset so v stays above the steel AO ramp. */
function boxUV(g: THREE.BufferGeometry) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    b.cross(c);
    const ax = Math.abs(b.x), ay = Math.abs(b.y), az = Math.abs(b.z);
    for (let j = i; j < i + 3; j++) {
      const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
      const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
      uv[j * 2] = u * 2 + 2; uv[j * 2 + 1] = v * 2 + 2;
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}
/** Shared vertices give smooth normals; then unshare them for the box uvs. */
function solid(pos: number[], idx: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return boxUV(g.toNonIndexed());
}
/** Built-in geometry with box uvs instead of its own (steel parts, so the AO ramp doesn't land on them). */
const steelUV = (g: THREE.BufferGeometry) => boxUV(g.index ? g.toNonIndexed() : g);

/**
 * Surface through rings of an outline lying in x-y, depth along z. Normals face out when the
 * rings run from the -z side to the +z side; a ring with l = 0 closes that end with a fan.
 */
function stack(o: Outline, rings: Ring[]) {
  const N = o.p.length, pos: number[] = [], idx: number[] = [], base: number[] = [];
  for (const [d, z, l = 1] of rings) {
    base.push(pos.length / 3);
    if (l === 0) pos.push(0, 0, z);
    else for (let i = 0; i < N; i++) pos.push((o.p[i][0] - d * o.n[i][0]) * l, (o.p[i][1] - d * o.n[i][1]) * l, z);
  }
  const at = (k: number, i: number) => (rings[k][2] === 0 ? base[k] : base[k] + (i % N));
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < N; i++) {
    const a = at(k, i), b = at(k, i + 1), c = at(k + 1, i + 1), d = at(k + 1, i);
    if (rings[k][2] !== 0) idx.push(a, b, c);
    if (rings[k + 1][2] !== 0) idx.push(a, c, d);
  }
  return solid(pos, idx);
}
/** Same, built in plan (outline in x-z, front = +y of the outline -> -z) and standing on y = 0. */
const flat = (o: Outline, rings: Ring[]) => stack(o, rings).rotateX(-D90);

/** Tube along a path of [z, y] points; ring i is prof(i), pairs of [x, offset along the path normal], CCW. Open ends. */
function sweep(path: P2[], prof: (i: number) => P2[]) {
  const pos: number[] = [], idx: number[] = [];
  let M = 0;
  path.forEach(([z, y], i) => {
    const [z0, y0] = path[Math.max(0, i - 1)], [z1, y1] = path[Math.min(path.length - 1, i + 1)];
    const L = Math.hypot(z1 - z0, y1 - y0), tz = (z1 - z0) / L, ty = (y1 - y0) / L;
    const ring = prof(i);
    M = ring.length;
    for (const [x, u] of ring) pos.push(x, y + u * tz, z - u * ty);
  });
  for (let k = 0; k + 1 < path.length; k++) for (let i = 0; i < M; i++) {
    const a = k * M + i, b = k * M + ((i + 1) % M);
    idx.push(a, b, b + M, a, b + M, a + M);
  }
  return solid(pos, idx);
}
/** Rounded-rectangle section, n points CCW: half width w, half heights up/down; e < 1 squares it off. */
function section(w: number, up: number, down: number, n: number, eUp = 0.5, eDown = eUp): P2[] {
  return Array.from({ length: n }, (_, j): P2 => {
    const a = (j / n) * Math.PI * 2 - D90, c = Math.cos(a), s = Math.sin(a), e = s > 0 ? eUp : eDown;
    return [w * Math.sign(c) * Math.abs(c) ** e, (s > 0 ? up : down) * Math.sign(s) * Math.abs(s) ** e];
  });
}

/** Deform positions with f (it may mutate its argument) and carry the normals through its Jacobian. */
function warp(g: THREE.BufferGeometry, f: (v: THREE.Vector3) => THREE.Vector3) {
  const p = g.attributes.position, nm = g.attributes.normal, e = 1e-4;
  const o = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    o.fromBufferAttribute(p, i);
    a.copy(o).setX(o.x + e); b.copy(o).setY(o.y + e); c.copy(o).setZ(o.z + e);
    f(o); f(a).sub(o); f(b).sub(o); f(c).sub(o);
    // inverse transpose of J = [a b c], up to scale: nx (b x c) + ny (c x a) + nz (a x b)
    n.fromBufferAttribute(nm, i);
    const { x, y, z } = n;
    n.crossVectors(b, c).multiplyScalar(x).add(t.crossVectors(c, a).multiplyScalar(y)).add(t.crossVectors(a, b).multiplyScalar(z)).normalize();
    p.setXYZ(i, o.x, o.y, o.z);
    nm.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}
/** The back wraps round a vertical axis BEND in front of it, so it cups the sitter. */
const bend = (v: THREE.Vector3) => {
  const a = v.x / BEND, r = BEND + v.z;
  return v.set(r * Math.sin(a), v.y, r * Math.cos(a) - BEND);
};

/* ---------- parts ---------- */

/** Fabric cushion on a thin black pan that shows below its rolled edge. */
function seat(b: Builder, M: Materials, hero: boolean) {
  const ol = outline([[0.145, -0.145, 0.09], [0.175, 0.165, 0.07], [-0.175, 0.165, 0.07], [-0.145, -0.145, 0.09]], hero ? 4 : 2, hero ? 0.06 : 0.2);
  const T = SEAT_T, rb = 0.012, rt = 0.03, face = hero ? rt + 0.016 : rt;
  const cushion = flat(ol, [
    [rb, 0, 0], [rb, 0],                                     // underside, on the pan
    ...roll(rb, rb, rb, -D90, 0, hero ? 2 : 1),              // soft bottom edge
    [0, T - rt],                                             // side
    ...roll(rt, T - rt, rt, 0, D90, hero ? 3 : 2),           // the well-rounded top edge
    ...(hero ? [[rt + 0.007, T - 0.0035], [face, T]] as Ring[] : []),   // seam: top panel sewn down into the edge roll
    ...(hero ? [0.72, 0.45, 0.2] : [0.5]).map((l): Ring => [face, T, l]),
    [face, T, 0],
  ]);
  const pan = flat(ol, hero ? [[0.008, 0, 0], [0.008, 0], [0.004, 0.004], [0.004, 0.011], [0.007, 0.014], [0.007, 0.014, 0]]
    : [[0.008, 0, 0], [0.008, 0], [0.004, 0.014], [0.004, 0.014, 0]]);
  for (const [g, y0, crown] of [[cushion, SEAT_Y0, SEAT_CROWN], [pan, SEAT_Y0 - 0.011, 0]] as const) {
    g.translate(0, y0, 0);
    warp(g, v => {
      const w = clamp01((v.y - SEAT_Y0) / T), s = clamp01((FALL_Z - v.z) / (FALL_Z + 0.235));
      v.y += crown * w * Math.max(0, 1 - (v.x / 0.245) ** 2) * Math.max(0, 1 - (v.z / 0.235) ** 2) - FALL * s * s;
      return v;
    });
  }
  b.put(cushion, M.chairFabric);
  b.put(pan, M.black);
}

/** Steel mounting plate and synchro housing under the pan; tension knob in front, paddles at the sides. */
function mechanism(b: Builder, M: Materials, hero: boolean) {
  if (hero) b.put(flat(rrect(0.25, 0.29, 0.01, 1, 1), [[0.003, 0, 0], [0.003, 0], [0, 0.003], [0.003, 0.006], [0.003, 0.006, 0]]), M.steel, 0, 0.372, 0.01);
  const H = 0.052, s = hero ? 2 : 1;
  const housing = flat(rrect(0.19, 0.25, 0.015, s, hero ? 0.1 : 1), [
    [0.01, 0, 0], [0.01, 0], ...roll(0.01, 0.01, 0.01, -D90, 0, s), [0, H - 0.012], ...roll(0.012, H - 0.012, 0.012, 0, D90, s), [0.012, H, 0],
  ]);
  // deep over the column, its underside rising toward the front where the knob comes out
  warp(housing, v => { const f = clamp01((-0.03 - v.z) / 0.095); v.y += 0.016 * f * f * (1 - v.y / H); return v; });
  b.put(housing, M.steel, 0, 0.32, 0.015);
  if (!hero) return;
  // tension knob on its threaded rod, set back under the waterfall edge
  b.put(steelUV(new THREE.CylinderGeometry(0.006, 0.006, 0.063, 8, 1, true)), M.steel, 0, 0.345, -0.1365, 0, D90);
  const knob = new THREE.CylinderGeometry(0.022, 0.022, 0.032, 24, 1), kp = knob.attributes.position;
  for (let i = 0; i < kp.count; i++) {                     // 12 grip flutes
    const x = kp.getX(i), z = kp.getZ(i), k = 1 - 0.07 * (0.5 + 0.5 * Math.cos(12 * Math.atan2(x, z)));
    kp.setX(i, x * k); kp.setZ(i, z * k);
  }
  knob.computeVertexNormals();
  b.put(knob, M.black, 0, 0.345, -0.18, 0, D90);
  // seat-height paddle on the right, tilt lock on the left
  for (const [sx, z] of [[1, -0.06], [-1, 0.1]]) {
    b.put(steelUV(new THREE.CylinderGeometry(0.004, 0.004, 0.11, 6, 1, true)), M.steel, sx * 0.15, 0.343, z, 0, 0, D90);
    const paddle = flat(rrect(0.055, 0.03, 0.008, 2, 0.06), [[0.004, 0, 0], [0.004, 0], [0, 0.004], [0, 0.008], [0.004, 0.012], [0.004, 0.012, 0]]);
    b.put(paddle, M.black, sx * 0.228, 0.337, z, 0, 0, sx * 0.12);
  }
}

/** T-arms: a flat bracket under the plate bends up into the upright; the slimmer post slides in it; soft pad on top. */
function arms(b: Builder, M: Materials, hero: boolean) {
  const big = [0.013, 0.027], small = [0.0105, 0.023];      // half thickness, half depth of the housing / post
  const rings: [number, number, number, number][] = [];       // [out, y, half thickness, half depth]
  for (const a of hero ? [0.06, 0.15] : [0.06]) rings.push([a, 0.368, 0.004, 0.025]);
  for (const f of hero ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1]) {
    const q = f * D90, sm = f * f * (3 - 2 * f);
    rings.push([0.23 + 0.07 * Math.sin(q), 0.438 - 0.07 * Math.cos(q), lerp(0.004, big[0], sm), lerp(0.025, big[1], f)]);
  }
  for (const [y, [t, d]] of (hero ? [[0.48, big], [0.545, big], [0.553, big], [0.5545, small], [0.562, small], [0.655, small]]
    : [[0.655, small]]) as [number, number[]][]) rings.push([ARM_X, y, t, d]);
  const arm = sweep(rings.map(([a, y]): P2 => [a, y]), i => section(rings[i][3], rings[i][2], rings[i][2], hero ? 10 : 6, 0.45));
  const pad = () => flat(rrect(0.075, 0.24, 0.03, hero ? 3 : 2, hero ? 0.06 : 0.2), hero
    ? [[0.006, 0, 0], [0.006, 0], [0, 0.006], [0, 0.018], ...roll(0.012, 0.018, 0.012, 0, D90, 2), [0.012, 0.0313, 0.6], [0.012, 0.032, 0]]
    : [[0.006, 0, 0], [0.006, 0], [0, 0.006], [0, 0.022], [0.009, 0.03], [0.009, 0.032, 0]]);
  for (const s of [1, -1]) {
    b.put(arm.clone(), M.charcoal, 0, 0, ARM_Z, s * D90);
    b.put(pad(), M.rubber, s * ARM_X, PAD_Y, ARM_Z - 0.03);
    if (hero) b.put(new THREE.CylinderGeometry(0.007, 0.007, 0.006, 8), M.black, s * ARM_X, 0.615, ARM_Z - 0.025, 0, D90);   // height button
  }
  arm.dispose();
}

/** Curved back: fabric cushion in a black shell with a thin rim, on a steel spine from the mechanism. */
function back(b: Builder, M: Materials, hero: boolean, rec: number) {
  // shell outline; the cushion sits 6.5 mm inside it, so 6 mm of black rim shows round the fabric
  const ol = rrect(0.442, 0.532, 0.076, hero ? 5 : 2, hero ? 0.06 : 0.2, 0.472, 0.096);
  const c0 = 0.0065, rF = 0.025, face = c0 + rF + (hero ? 0.014 : 0);
  const cushion = stack(ol, [
    [face, -BACK_T, 0], ...(hero ? [0.3, 0.55, 0.78] : [0.5]).map((l): Ring => [face, -BACK_T, l]), [face, -BACK_T],
    ...(hero ? [[c0 + rF + 0.007, -BACK_T + 0.0035], [c0 + rF, -BACK_T]] as Ring[] : []),   // seam round the front panel
    ...roll(c0 + rF, -BACK_T + rF, rF, -D90, 0, hero ? 3 : 2),                              // soft front edge
    ...(hero ? [[c0, -0.005], [c0 + 0.005, 0], [c0 + 0.005, 0, 0]] as Ring[] : [[c0, 0], [c0, 0, 0]] as Ring[]),   // crisp back edge, stapled to its board
  ]);
  warp(cushion, v => bend(v.setZ(v.z - clamp01(-v.z / BACK_T) * puff(v.x, v.y))));
  const crown = 0.012;
  const shell = stack(ol, [
    [0.006, 0.002, 0], [0.006, 0.002],                       // front face, hidden behind the cushion
    [0.006, -0.013],                                         // inside of the lip that holds the cushion
    ...(hero ? [[0.0025, -0.013], [0, -0.0105]] as Ring[] : [[0, -0.011]] as Ring[]),   // the rim seen round the fabric
    [0, 0.004],                                              // outer side
    ...roll(0.018, 0.004, 0.018, 0, D90, hero ? 3 : 1),      // back edge
    ...(hero ? [0.8, 0.55, 0.3] : [0.5]).map((l): Ring => [0.018, 0.022 + crown * (1 - l * l), l]),
    [0.018, 0.022 + crown, 0],
  ]);
  // housing on the back of the shell that the spine slides up into (back height adjustment)
  const boss = stack(rrect(0.09, 0.2, 0.025, hero ? 3 : 1, 0.07), [
    [0, 0.014], [0, 0.041], ...roll(0.009, 0.041, 0.009, 0, D90, hero ? 2 : 1), [0.009, 0.0515, 0.5], [0.009, 0.052, 0],
  ]).translate(0, -0.155, 0);
  const m = backMatrix(rec);
  const fit = (g: THREE.BufferGeometry) => warp(g, bend).applyMatrix4(m);
  b.put(cushion.applyMatrix4(m), M.chairFabric);
  b.put(fit(shell), M.black);
  b.put(fit(boss), M.black);
  if (hero) for (const [x, y] of [[-0.024, -0.215], [0.024, -0.215], [-0.024, -0.095], [0.024, -0.095]]) {
    b.put(fit(steelUV(new THREE.CylinderGeometry(0.0045, 0.0045, 0.004, 8).rotateX(D90).translate(x, y, 0.0525))), M.steel);
  }
  // spine: a flat steel bar out of the back of the mechanism, curving up behind the seat into the boss
  const spine = new THREE.CatmullRomCurve3(([[0.07, 0.338], [0.15, 0.341], [0.22, 0.352], [0.265, 0.378], [0.29, 0.42],
    [0.301, 0.48], [0.303, 0.56], [0.303, 0.72]] as P2[]).map(([z, y]) => new THREE.Vector3(0, y, z)));
  const sec = section(0.032, 0.007, 0.007, hero ? 10 : 6, 0.4);
  b.put(sweep(spine.getPoints(hero ? 13 : 4).map((p): P2 => [p.z, p.y]), () => sec).applyMatrix4(tilt(rec)), M.steel);
}

/** Twin-wheel caster, stem on the local origin, wheels trailing toward +z; `top` = underside of the leg tip. */
function caster(b: Builder, M: Materials, hero: boolean, top: number) {
  const R = 0.025;                                           // 50 mm wheels
  // a wheel on an axle along x, turned so a vertex sits exactly on the floor
  const wheel = (w: number, s: number) => {
    const h = w / 2, start = (1.5 * Math.PI) % ((2 * Math.PI) / s);
    return (hero ? new THREE.LatheGeometry(([[0, -h], [R - 0.004, -h], [R, 0], [R - 0.004, h], [0, h]] as P2[]).map(([x, y]) => new THREE.Vector2(x, y)), s, start)
      : new THREE.CylinderGeometry(R, R, w, s, 1, false, start)).rotateZ(D90);
  };
  if (!hero) {                                               // far away: one wheel on a stub
    b.put(new THREE.CylinderGeometry(0.009, 0.009, top - 0.035, 5, 1, true), M.black, 0, (top + 0.035) / 2, 0.005);
    b.put(wheel(0.022, 6), M.rubber, 0, R, 0.015);
    return;
  }
  // the hood is a half drum over both wheels; its crown sits just under the leg, round the swivel bearing
  b.put(new THREE.CylinderGeometry(0.0135, 0.012, top - 0.04, 10, 1, true), M.black, 0, (top + 0.04) / 2, 0);
  const hood = new THREE.LatheGeometry(([[0, -0.027], [0.03, -0.027], [0.033, -0.024], [0.033, 0.024], [0.03, 0.027], [0, 0.027]] as P2[])
    .map(([x, y]) => new THREE.Vector2(x, y)), 6, 0, Math.PI).rotateZ(D90);
  b.put(hood, M.black, 0, R, 0.014);
  for (const s of [-1, 1]) b.put(wheel(0.017, 10), M.rubber, s * 0.0165, R, 0.014);
}

/** Cast five-star base with the gas lift's shroud; the chrome column rises out of it by `lift`. */
function base(b: Builder, M: Materials, hero: boolean, lift: number, r: () => number) {
  const seg = hero ? 16 : 8;
  b.put(lathe(hero ? [[0.03, 0.072], [0.041, 0.076], [0.047, 0.086], [0.047, 0.126], [0.044, 0.136], [0.0375, 0.14]]
    : [[0.03, 0.072], [0.047, 0.08], [0.047, 0.13], [0.0375, 0.14]], seg), M.alu);
  if (hero) b.put(cyl(0.032, 0.03, 0.008, 12), M.black, 0, 0.068, 0);          // cap over the column's retaining clip
  // telescoping shroud: three nested rings, each closing down onto the next
  if (hero) for (const [R, y0, y1, ri] of [[0.0375, 0.138, 0.19, 0.03], [0.0315, 0.184, 0.226, 0.0245], [0.0255, 0.22, 0.255, 0.0142]]) {
    b.put(lathe([[R, y0], [R, y1 - 0.003], [R - 0.0025, y1], [ri, y1]], 20), M.black);
  } else b.put(lathe([[0.0375, 0.138], [0.0375, 0.2], [0.029, 0.2], [0.029, 0.255], [0.0142, 0.255]], 8), M.black);
  const h = 0.13 + lift;                                     // from inside the shroud up into the mechanism
  b.put(new THREE.CylinderGeometry(0.014, 0.014, h, hero ? 20 : 8, 1, true), M.alu, 0, 0.2 + h / 2, 0);
  // legs: tapered, dropping toward the tips, flared into the hub, round-nosed over the caster stems
  const legs = (hero ? [0.02, 0.05, 0.1, 0.18, 0.26, TIP] : [0.02, TIP]).map(a => {
    const s = clamp01((a - 0.05) / (TIP - 0.05)), f = 1 - clamp01((a - 0.02) / 0.06);
    return { a, top: lerp(0.13, 0.098, s), bot: lerp(0.088, 0.07, s), w: lerp(0.026, 0.018, s) + 0.01 * f * f };
  });
  const tip = legs[legs.length - 1];
  for (const q of hero ? [Math.PI / 4, D90] : [D90]) {
    legs.push({ a: TIP + tip.w * Math.sin(q), bot: tip.bot, top: tip.bot + (tip.top - tip.bot) * (0.75 + 0.25 * Math.cos(q)), w: tip.w * Math.cos(q) });
  }
  const leg = sweep(legs.map(({ a, top, bot }): P2 => [a, (top + bot) / 2]),
    i => section(legs[i].w, (legs[i].top - legs[i].bot) / 2, (legs[i].top - legs[i].bot) / 2, hero ? 10 : 6, 0.75, 0.35));
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    b.put(leg.clone(), M.alu, 0, 0, 0, a);
    b.at(Math.sin(a) * TIP, 0, Math.cos(a) * TIP, r() * Math.PI * 2, () => caster(b, M, hero, tip.bot));
  }
  leg.dispose();
}

/**
 * Hero: the developer's own chair, ~7.7k triangles. Bg: emptied cubicles, ~1.5k triangles, same
 * silhouette; each one left at its last owner's height and tilt (seeded).
 */
export function officeChair(b: Builder, M: Materials, x: number, z: number, ry: number,
  o: { detail: Detail; seed?: number; lift?: number; recline?: number }) {
  const hero = o.detail === "hero", r = rng(o.seed ?? 1);
  const jig = (s: number) => (hero ? 0 : (r() - 0.5) * s);
  const lift = Math.min(0.1, Math.max(-0.05, (o.lift ?? 0) + jig(0.06)));    // the column's stroke
  const rec = (o.recline ?? RECLINE) + jig(0.1);
  b.at(x, 0, z, ry, () => {
    b.at(0, 0, 0, r() * Math.PI * 0.4, () => base(b, M, hero, lift, r));
    b.at(0, lift, 0, 0, () => {
      seat(b, M, hero);
      mechanism(b, M, hero);
      arms(b, M, hero);
      back(b, M, hero, rec);
    });
    b.circle(0, 0, 0.32, 0.3, 0.14);
  });
}
