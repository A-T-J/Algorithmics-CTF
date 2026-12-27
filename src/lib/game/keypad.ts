import * as THREE from "three";
import { loadOfficeFonts, officeFonts } from "@/lib/office/fonts";
import { glow, std } from "@/lib/three/kit";
import { paint } from "@/lib/three/paint";
import { drawLogo } from "@/lib/three/prints";
import { KEYPAD, STATIONS } from "./map";
import type { Keypad } from "./types";

/*
 * The access terminal on each lock, made to be looked at from 45 cm: a dark anodised body with a diamond-cut edge, a
 * display, a status light, a QWERTY block of keys that really go down, and a speaker. Metres; the origin is the middle of
 * its back, on the wall, +z out into the room.
 */

/** the body; `face` is how far its front stands off the wall, `ring` the flat silver line inside the chamfer */
const BODY = { w: 0.22, h: 0.32, face: 0.035, r: 0.016, chamfer: 0.0025, ring: 0.0012 };
/** the keys: size, gaps between columns and rows, and more before the bottom row; `middle` is where AlgoBot types */
const KEY = { w: 0.0145, h: 0.017, gap: 0.003, row: 0.0035, extra: 0.003, middle: STATIONS[0].key.y - KEYPAD.y, r: 0.0025, bevel: 0.0011, rise: 0.004, travel: 0.0025 };
const STEP_X = KEY.w + KEY.gap, STEP_Y = KEY.h + KEY.row;
/** the keys' block; the display and the light are exactly as wide, so their edges line up */
const WIDE = 10 * STEP_X - KEY.gap, TALL = 4 * STEP_Y + KEY.h + KEY.extra;

/** from the top down: the display (and the glass around it), the light, the dark well the keys stand in, speaker, maker */
const SCREEN = { w: WIDE - 0.006, h: (WIDE - 0.006) * 0.375, border: 0.003, top: BODY.h / 2 - 0.026 };
const GLASS = { h: SCREEN.h + 2 * SCREEN.border, y: SCREEN.top - SCREEN.border - SCREEN.h / 2 };
const LIGHT = { y: 0.057, h: 0.0036 };
const WELL = { pad: 0.009, r: 0.008, rise: 0.0006 };
const SPEAKER = { y: -0.115, step: 0.005 }, MAKER = { y: -0.136, w: 0.064, h: 0.018 };
const SCREW = { x: BODY.w / 2 - 0.011, y: BODY.h / 2 - 0.011 };

const ROWS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"], GLYPHS = ROWS.join("");
/** what shift gives on the digit keys, in the same order */
const SHIFTED = "!@#$%^&*()";
const SPACE = GLYPHS.length, ENTER = SPACE + 1;

/** how long a key takes to go down and to come back, in seconds */
const DOWN = 0.04, UP = 0.09;
/** the light bar, brighter than white so it blooms; `rest` is locked between two blinks */
const LAMP = {
  locked: new THREE.Color(2.4, 0.09, 0.06), rest: new THREE.Color(0.3, 0.015, 0.01),
  busy: new THREE.Color(2.2, 1, 0.05), open: new THREE.Color(0.1, 2, 0.55),
};

/** Which key a character is typed with, or -1. */
function keyFor(ch: string) {
  const c = ch.charAt(0);
  if (!c) return -1;
  if (c === " ") return SPACE;
  if (c === "\n") return ENTER;
  const i = GLYPHS.indexOf(c.toUpperCase()), shifted = SHIFTED.indexOf(c);
  if (i >= 0) return i;
  // any other sign: a key of its own that never changes, so the same text always looks the same when typed
  return shifted >= 0 ? shifted : (Math.imul(c.charCodeAt(0), 2654435761) >>> 16) % GLYPHS.length;
}

/* ---------- geometry ---------- */

/** The points of an outline, counter-clockwise, and the way its edge faces at each. `inset` moves the edge inwards. */
type Outline = (inset: number) => [x: number, y: number, nx: number, ny: number][];
type Uv = (x: number, y: number) => [number, number];
const noUv: Uv = () => [0, 0];

const rounded = (w: number, h: number, r: number, x = 0, y = 0, seg = 4): Outline => inset => {
  const rr = Math.max(r - inset, 0.0001), cx = w / 2 - inset - rr, cy = h / 2 - inset - rr;
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([sx, sy], quarter) => Array.from({ length: seg + 1 }, (_, i) => {
    const a = (quarter + i / seg) * Math.PI / 2, nx = Math.cos(a), ny = Math.sin(a);
    return [x + sx * cx + nx * rr, y + sy * cy + ny * rr, nx, ny] as [number, number, number, number];
  }));
};
const disc = (r: number, x: number, y: number, n = 12): Outline => inset => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2, nx = Math.cos(a), ny = Math.sin(a);
  return [x + nx * (r - inset), y + ny * (r - inset), nx, ny];
});

/** Builds one geometry from outlines. Each band is smooth around the corners and has a crisp edge against the next. */
function mould() {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, map: Uv) => {
    position.push(x, y, z);
    normal.push(nx, ny, nz);
    uv.push(...map(x, y));
    return position.length / 3 - 1;
  };
  /** a flat front */
  const face = (outline: ReturnType<Outline>, z: number, map = noUv) => {
    const mean = (k: 0 | 1) => outline.reduce((sum, p) => sum + p[k], 0) / outline.length;
    const middle = vertex(mean(0), mean(1), z, 0, 0, 1, map);
    const ring = outline.map(([x, y]) => vertex(x, y, z, 0, 0, 1, map));
    ring.forEach((v, i) => index.push(middle, v, ring[(i + 1) % ring.length]));
  };
  /** bands through the steps [inset, z], from the back to the front; `front` closes it (with a texture, if it is one) */
  const solid = (outline: Outline, steps: [number, number][], front: boolean | Uv = true, sides = noUv) => {
    for (let s = 1; s < steps.length; s++) {
      const [i0, z0] = steps[s - 1], [i1, z1] = steps[s];
      const length = Math.hypot(i1 - i0, z1 - z0), out = (z1 - z0) / length, ahead = (i1 - i0) / length;
      const ring = (i: number, z: number) => outline(i).map(([x, y, nx, ny]) => vertex(x, y, z, nx * out, ny * out, ahead, sides));
      const a = ring(i0, z0), b = ring(i1, z1);
      a.forEach((v, i) => { const j = (i + 1) % a.length; index.push(v, a[j], b[j], v, b[j], b[i]); });
    }
    const [inset, z] = steps[steps.length - 1];
    if (front) face(outline(inset), z, front === true ? noUv : front);
  };
  const build = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    return g;
  };
  return { face, solid, build, count: () => position.length / 3 };
}

/** Everything that never moves, the same on every keypad: one geometry per material. */
function caseGeometry() {
  const F = BODY.face, body = mould(), silver = mould(), black = mould(), light = mould();
  const outline = rounded(BODY.w, BODY.h, BODY.r, 0, 0, 6);

  body.solid(outline, [[0.005, 0], [0.005, 0.006]], false);                   // a shadow gap against the wall
  body.solid(outline, [[0, 0.006], [0, F - BODY.chamfer]], false);
  body.face(outline(BODY.chamfer + BODY.ring), F);
  silver.solid(outline, [[0, F - BODY.chamfer], [BODY.chamfer, F], [BODY.chamfer + BODY.ring, F]], false);

  black.solid(rounded(WIDE, GLASS.h, 0.005, 0, GLASS.y), [[0, F], [0.0008, F + 0.0008]]);
  black.solid(rounded(WIDE + 2 * WELL.pad, TALL + 2 * WELL.pad, WELL.r, 0, KEY.middle), [[0, F], [WELL.rise, F + WELL.rise]]);
  black.solid(rounded(WIDE + 0.003, LIGHT.h + 0.003, 0.0033, 0, LIGHT.y, 3), [[0, F], [0.0005, F + 0.0005]]);
  light.solid(rounded(WIDE, LIGHT.h, LIGHT.h / 2, 0, LIGHT.y, 3), [[0, F + 0.0005], [0.0007, F + 0.0013]]);

  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const x = sx * SCREW.x, y = sy * SCREW.y;
    black.face(disc(0.0042, x, y)(0), F + 0.0002);
    silver.solid(disc(0.0031, x, y), [[0, F], [0, F + 0.0007], [0.0006, F + 0.0012]]);
    black.face(disc(0.0014, x, y, 6)(0), F + 0.0016);
  }
  for (let r = -1; r <= 1; r++) for (let c = -4; c <= 4; c++)
    black.face(disc(0.0011, c * SPEAKER.step, SPEAKER.y + r * SPEAKER.step, 6)(0), F + 0.0004);

  const screen = new THREE.PlaneGeometry(SCREEN.w, SCREEN.h).translate(0, GLASS.y, F + 0.0012);
  return { body: body.build(), silver: silver.build(), black: black.build(), light: light.build(), screen };
}

/* ---------- the keys' texture: one cell per key, and the maker's name ---------- */

const SHEET = 512, PER_MM = 4;
interface Cell { x: number; y: number; w: number; h: number }
const keyCell = (column: number, row: number, width: number): Cell =>
  ({ x: column * 64 + 2, y: row * 72 + 2, w: Math.round(width * 1000 * PER_MM), h: Math.round(KEY.h * 1000 * PER_MM) });
const MAKER_CELL: Cell = { x: 4 * 64, y: 4 * 72, w: MAKER.w * 1000 * PER_MM, h: MAKER.h * 1000 * PER_MM };

/** A flat spot seen from the front, showing `cell` of the sheet. */
const onSheet = (cell: Cell, x: number, y: number, w: number, h: number): Uv => (px, py) =>
  [(cell.x + ((px - x) / w + 0.5) * cell.w) / SHEET, 1 - (cell.y + (0.5 - (py - y) / h) * cell.h) / SHEET];

/** Every key, where it is and where its legend is on the sheet. The order is GLYPHS, then space, then enter. */
function layout() {
  const top = KEY.middle + TALL / 2 - KEY.h / 2;
  const glyphs = ROWS.flatMap((row, r) => [...row].map((_, c) => ({ x: (c - (row.length - 1) / 2) * STEP_X, y: top - r * STEP_Y, w: KEY.w })));
  const bottom = top - 4 * STEP_Y - KEY.extra, space = 6 * STEP_X - KEY.gap, enter = 4 * STEP_X - KEY.gap;
  return [
    ...glyphs.map((k, i) => ({ ...k, cell: keyCell(i % 8, Math.floor(i / 8), k.w) })),
    { x: -WIDE / 2 + space / 2, y: bottom, w: space, cell: keyCell(0, 5, space) },
    { x: WIDE / 2 - enter / 2, y: bottom, w: enter, cell: keyCell(0, 6, enter) },
  ];
}

function drawSheet(g: CanvasRenderingContext2D, keys: ReturnType<typeof layout>, sans: string) {
  const font = (weight: number, px: number) => { g.font = `${weight} ${px}px ${sans}, Arial, sans-serif`; };
  const write = (text: string, cell: Cell, baseline: number) => g.fillText(text, cell.x + cell.w / 2, cell.y + baseline);
  g.clearRect(0, 0, SHEET, SHEET);
  g.fillStyle = "#d6dae0";
  g.fillRect(0, 0, SHEET, SHEET);
  g.textAlign = "center";
  g.textBaseline = "alphabetic";

  keys.forEach(({ cell }, i) => {
    g.fillStyle = "#14181f";
    if (i < ROWS[0].length) {                                  // a digit, with its shift sign over it
      font(700, 36); write(GLYPHS[i], cell, 58);
      g.fillStyle = "#4b5360"; font(600, 22); write(SHIFTED[i], cell, 24);
    } else if (i < SPACE) {
      font(700, 40); write(GLYPHS[i], cell, 48);
    } else if (i === SPACE) {
      g.fillStyle = "#4b5360"; font(600, 26); write("SPACE", cell, 43);
    } else {
      g.fillStyle = "#a6d9bd"; g.fillRect(cell.x - 2, cell.y - 2, cell.w + 4, cell.h + 4);      // the one key that sends
      g.fillStyle = "#0b2618"; font(800, 32); write("ENTER", cell, 45);
    }
  });

  // only the letters of the name stay: the rest of its cell is cut out (the material's alphaTest)
  const { x, y, w, h } = MAKER_CELL, name = "ARTIFICIALSLOP", logo = 30, space = 7;
  g.clearRect(x, y - 2, w, h + 2);
  font(700, 21);
  const left = x + (w - logo - space - g.measureText(name).width) / 2;
  drawLogo(g, left + logo / 2, y + h / 2, logo);
  g.textAlign = "left";
  g.fillStyle = "#aab2bf";
  g.fillText(name, left + logo + space, y + h / 2 + 8);
}

/** All the keys as one geometry, and which of its vertices are whose. */
function keyGeometry(keys: ReturnType<typeof layout>) {
  const m = mould(), F = BODY.face, top = F + WELL.rise + KEY.rise;
  const ranges = keys.map(({ x, y, w, cell }) => {
    const from = m.count();
    const plain: Uv = () => [(cell.x + 5) / SHEET, 1 - (cell.y + 5) / SHEET];      // the sides show the cap's colour only
    m.solid(rounded(w, KEY.h, KEY.r, x, y, 3), [[0, F], [0, top - KEY.bevel], [KEY.bevel, top]], onSheet(cell, x, y, w, KEY.h), plain);
    return { from, to: m.count() };
  });
  const w = MAKER.w / 2, h = MAKER.h / 2;
  const corners: ReturnType<Outline> = [[-w, MAKER.y - h, 0, 0], [w, MAKER.y - h, 0, 0], [w, MAKER.y + h, 0, 0], [-w, MAKER.y + h, 0, 0]];
  m.face(corners, F + 0.0004, onSheet(MAKER_CELL, 0, MAKER.y, MAKER.w, MAKER.h));
  return { geometry: m.build(), ranges };
}

/* ---------- the display ---------- */

const COLUMNS = 16, LINES = 3;

function drawScreen(g: CanvasRenderingContext2D, text: string, right: readonly boolean[], open: boolean, mono: string) {
  const { width: W, height: H } = g.canvas;
  const font = (px: number) => { g.font = `${Math.round(px)}px ${mono}, monospace`; };
  g.fillStyle = "#06130f";
  g.fillRect(0, 0, W, H);
  g.textAlign = "center";
  g.textBaseline = "middle";

  const all = Array.from(text);
  if (!all.length) {
    g.fillStyle = open ? "#46ff98" : "#63c892";
    font(120);
    g.fillText(open ? "OPEN" : "LOCKED", W / 2, H / 2 + 4);
    return;
  }
  const first = Math.max(0, all.length - COLUMNS * LINES), shown = all.slice(first);
  const lines = Math.ceil(shown.length / COLUMNS), columns = lines > 1 ? COLUMNS : Math.max(shown.length, 8);
  const pad = 16, w = Math.min((W - 2 * pad) / columns, 60), h = Math.min(w * 1.7, (H - pad) / lines), gap = Math.max(1.5, w * 0.06);
  const x0 = (W - w * Math.min(shown.length, COLUMNS)) / 2, y0 = (H - h * lines) / 2;
  font(h * 0.96);
  shown.forEach((ch, i) => {
    const x = x0 + (i % COLUMNS) * w, y = y0 + Math.floor(i / COLUMNS) * h, good = right[first + i];
    g.fillStyle = good ? "#3cf78c" : "#0e2b1f";
    g.fillRect(x + gap, y + gap, w - 2 * gap, h - 2 * gap);
    g.fillStyle = good ? "#04140b" : "#6ecb98";
    g.fillText(ch === " " ? "·" : ch, x + w / 2, y + h / 2 + h * 0.04);
  });
  if (first) { g.fillStyle = "#6ecb98"; font(24); g.fillText("…", pad / 2, pad / 2); }      // there is more before this
}

/* ---------- the keypads ---------- */

export function createKeypads(count: number): Keypad[] {
  const fonts = officeFonts(), keys = layout();
  const sheet = paint(SHEET, SHEET, g => drawSheet(g, keys, fonts.sans));
  const fixed = caseGeometry(), caps = keyGeometry(keys);
  const M = {
    body: std({ color: 0x353b46, roughness: 0.4, metalness: 0.4 }),
    silver: std({ color: 0xc6ccd5, roughness: 0.35, metalness: 0.4 }),
    black: std({ color: 0x14171d, roughness: 0.4, metalness: 0.2 }),
    // a little of their own light: the lock's wall gets none from the lamps, only from all around
    keys: std({ map: sheet, emissive: 0xffffff, emissiveMap: sheet, emissiveIntensity: 0.22, roughness: 0.55, alphaTest: 0.5 }),
  };
  const redraw: (() => void)[] = [];
  let left = count;

  const all = Array.from({ length: count }, (): Keypad => {
    const group = new THREE.Group();
    group.userData.moves = true;
    const screen = paint(512, 192, () => {});
    const context = (screen.image as HTMLCanvasElement).getContext("2d")!;
    const display = glow(1.3, screen), lamp = new THREE.MeshBasicMaterial({ color: LAMP.locked });
    const geometry = caps.geometry.clone();
    const position = (geometry.getAttribute("position") as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    const at = position.array, rest = caps.geometry.getAttribute("position").array;

    const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    };
    add(fixed.body, M.body);
    add(fixed.silver, M.silver);
    add(fixed.black, M.black);
    add(geometry, M.keys);
    add(fixed.screen, display);
    add(fixed.light, lamp);

    let text = "", right: readonly boolean[] = [], state: "locked" | "busy" | "open" = "locked";
    let drawn = "", lit = true, gone = false;
    const draw = (again = false) => {
      const next = JSON.stringify([text, right.map(Boolean), !text && state === "open"]);
      if (next === drawn && !again) return;
      drawn = next;
      drawScreen(context, text, right, state === "open", fonts.mono);
      screen.needsUpdate = true;
    };
    draw();
    redraw.push(() => draw(true));

    /** the keys on their way: which, and for how long */
    const moving = new Map<number, number>();
    const depth = (t: number) => Math.max(0, t < DOWN ? t / DOWN : 1 - (t - DOWN) / UP);
    const sink = (key: number, d: number) => {
      const { from, to } = caps.ranges[key];
      for (let i = from * 3 + 2; i < to * 3; i += 3) at[i] = rest[i] - d * KEY.travel;
    };

    return {
      group,
      materials: [M.body, M.silver, M.black, M.keys, display, lamp],
      textures: [sheet, screen],
      show(next, marks = []) {
        text = next;
        right = [...marks];
        draw();
      },
      press(ch) {
        const key = keyFor(ch);
        if (key < 0) return;
        const t = moving.get(key);
        moving.set(key, t === undefined ? 0 : depth(t) * DOWN);      // still down: carry on from there, no jump
      },
      light(next) {
        state = next;
        lit = true;
        lamp.color.copy(LAMP[next]);
        draw();
      },
      update(dt, t) {
        if (state === "locked" && (t % 1.6 < 1.1) !== lit) {
          lit = !lit;
          lamp.color.copy(lit ? LAMP.locked : LAMP.rest);
        }
        if (!moving.size) return;
        for (const [key, was] of moving) {
          const now = was + dt;
          sink(key, depth(now));
          if (now < DOWN + UP) moving.set(key, now);
          else moving.delete(key);
        }
        position.needsUpdate = true;
      },
      dispose() {
        if (gone) return;
        gone = true;
        for (const thing of [screen, display, lamp, geometry]) thing.dispose();
        if (--left) return;
        for (const thing of [sheet, ...Object.values(M), ...Object.values(fixed), caps.geometry]) thing.dispose();
      },
    };
  });

  // text is painted into textures: paint again in case the fonts were not in yet
  void loadOfficeFonts(fonts).then(() => {
    drawSheet((sheet.image as HTMLCanvasElement).getContext("2d")!, keys, fonts.sans);
    sheet.needsUpdate = true;
    for (const again of redraw) again();
  });
  return all;
}
