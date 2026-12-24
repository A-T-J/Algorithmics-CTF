import { rng } from "@/lib/three/rng";

/*
 * The city outside the office windows: three layers of buildings in one picture (walls.ts hangs them
 * behind the glass). Plain 2D painting, no three.js and no page, so city.worker.ts can do it on another
 * thread: painted on the page it would freeze it for half a second.
 */

type Ctx = CanvasRenderingContext2D;

/** the picture is A x A */
export const A = 2048;

/** The shot the view is painted for (engine.ts SHOT.pos): the horizon sits at its eye height. */
const EYE = { x: -1.3, y: 1.74, z: 2.75 };
const HAZE = "#dde2e4";
export interface Layer { dz: number; cx: number; w: number; yb: number; yt: number; y0: number; rows: number }
/** Behind the glass: dz metres back, cx/w/yb/yt in world metres, y0/rows its strip in the atlas. */
export const LAYERS: Record<"far" | "mid" | "near", Layer> = {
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
export const stops = (g: CanvasGradient, list: [number, string][]) => list.forEach(([o, c]) => g.addColorStop(o, c));

/** Soft elliptical blob (a radial gradient, so it works without canvas filters). */
export function blob(g: Ctx, x: number, y: number, rx: number, ry: number, rgb: string, a: number) {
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

/** The view, painted: A x A RGBA pixels, bottom row first (as WebGL wants them). Takes ~0.4 s. */
export function paintCity(z0: number): Uint8Array<ArrayBuffer> {
  const c: OffscreenCanvas | HTMLCanvasElement = typeof OffscreenCanvas === "undefined" ? document.createElement("canvas") : new OffscreenCanvas(A, A);
  c.width = c.height = A;
  const g = c.getContext("2d", { willReadFrequently: true }) as Ctx;   // read back below: painted on the CPU, no GPU readback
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
      const i = (y * A + x) * 4, o = ((A - 1 - y) * A + x) * 4, alpha = src[i + 3];
      // most of the picture is solid or empty: the same result as the blend below, without the maths
      if (alpha === 255) { out[o] = src[i]; out[o + 1] = src[i + 1]; out[o + 2] = src[i + 2]; out[o + 3] = 255; continue; }
      if (alpha === 0) { out[o] = bg[0]; out[o + 1] = bg[1]; out[o + 2] = bg[2]; out[o + 3] = 0; continue; }
      const a = alpha / 255;
      for (let k = 0; k < 3; k++) out[o + k] = Math.round(src[i + k] * a + bg[k] * (1 - a));
      out[o + 3] = alpha;
    }
  }
  return out;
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
