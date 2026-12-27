import * as THREE from "three";
import { box, type Builder, cyl, lathe, V } from "@/lib/three/builder";
import { std } from "@/lib/three/kit";
import { paint, paintSheet } from "@/lib/three/paint";
import { rng } from "@/lib/three/rng";
import { drawLogo } from "@/lib/three/prints";
import type { Materials } from "../materials";
import type { OfficeFonts } from "../textures";

/*
 * Desk clutter: what people leave on and around a desk.
 *
 *   heroDesk     his own desk: the mug, a dead plant, a 1990s desk phone, a clipped printout, a pen cup,
 *                two binders, three sheets pinned to the partitions.
 *   emptiedDesk  someone else's desk after they were let go: packed moving boxes (closed and taped, or
 *                open with the flaps up), one under the desk, maybe a mug or a photo left behind.
 *   namePlate    a steel channel with a paper insert on the free end of a side panel.
 *
 * Frame (all three): the cubicle frame of props/cubicle.ts. Origin on the floor, desk front edge at
 * z = 0, the sitter at +z facing -z, metres, y up. Worktop x in [-0.8, 0.8], z in [-0.75, 0], top 0.74.
 * Fabric faces sit 5 mm behind the steel panel frames: back z = -0.7775, sides x = +-0.8075. The free
 * end of a side panel (its trim strip) faces +z at z = 0.672. Each prop is built in its own small frame
 * (origin where it touches the desk), placed with b.at.
 *
 * Textures: two 2048² atlases, so all the paper is one material and all the marker is another.
 *   PRINT (opaque)      laser-printed sheets, binder spine labels, the phone's keys and LCD, and name plate
 *                       inserts (painted into free slots when namePlate() first asks for a name).
 *   INK (transparent)   marker on cardboard (slots painted on first use), box maker's print, coffee rings.
 * Bevels: `cbox` is a 45° chamfered box (44 triangles; RoundedBoxGeometry costs ~300).
 */

const TOP = 0.74;                              // desk top
const BACK = -0.7775, SIDE = 0.8075;           // fabric faces of the back and side panels
const END_Z = 0.672;                           // face of the trim strip on a side panel's free end
const MUG_AT = V(-0.28, TOP, -0.24);           // his mug, left of the keyboard where the camera can read it (world = his cubicle frame)
const TAU = Math.PI * 2;
const UP = V(0, 1, 0);

type Pt = [number, number];
type Px = [number, number, number, number];    // x, y, w, h in atlas pixels
type G = CanvasRenderingContext2D;
type Mat = THREE.Material;

/* =====================================================================
   Atlases
   ===================================================================== */

const AT = 2048;
interface Cell { u0: number; v0: number; u1: number; v1: number }
/** Pixel rect -> uv rect. Canvas textures are flipped, so canvas y runs down while v runs up. */
const cell = ([x, y, w, h]: Px): Cell => ({ u0: x / AT, v0: 1 - (y + h) / AT, u1: (x + w) / AT, v1: 1 - y / AT });

// PRINT layout. A4 is 592 x 837 px (2.8 px/mm); type is set larger than a real memo so it reads on screen.
const PR = {
  memo: [0, 0, 592, 837], cheat: [596, 0, 592, 837], org: [1192, 0, 837, 592],
  spineA: [1192, 600, 580, 100], spineB: [1192, 704, 580, 100],     // stored lying down; mapped turned 90°
  code: [0, 845, 592, 837], lcd: [600, 845, 240, 72], keySide: [848, 845, 24, 24],
} satisfies Record<string, Px>;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#", "HOLD", "RLS", "MSG", "FWD"];
const KEY_SUB = ["", "ABC", "DEF", "GHI", "JKL", "MNO", "PRS", "TUV", "WXY", "", "OPER", ""];
const keyPx = (i: number): Px => [600 + (i % 4) * 52, 925 + Math.floor(i / 4) * 44, 48, 40];
const PLATES = 30, platePx = (i: number): Px => [1000 + (i % 3) * 344, 845 + Math.floor(i / 3) * 118, 340, 114];
// INK layout
const MARKS = 44, markPx = (i: number): Px => [(i % 4) * 512, Math.floor(i / 4) * 170, 512, 170];
const IN = { ring: [0, 1876, 168, 168], cert: [176, 1876, 168, 168], arrows: [352, 1876, 336, 168] } satisfies Record<string, Px>;

const PAPER = "#f4f3ee", TONER = "#1c1c1f", NAVY = "#1b2a4a", BIRO = "#22307a";
const COURIER = `"Courier New", Courier, monospace`;

/** Draw into one atlas cell, translated and clipped so nothing spills into a neighbour. */
function inCell(g: G, [x, y, w, h]: Px, fn: (g: G, w: number, h: number) => void) {
  g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); fn(g, w, h); g.restore();
}
function text(g: G, s: string, x: number, y: number, font: string, color = TONER, align: CanvasTextAlign = "left", maxW?: number) {
  g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = "alphabetic";
  if (maxW) g.fillText(s, x, y, maxW); else g.fillText(s, x, y);
}
/** A ballpoint stroke: thin, slightly uneven pressure. */
function biro(g: G, path: (g: G) => void, w = 2.2) {
  g.save(); g.strokeStyle = BIRO; g.lineWidth = w; g.lineCap = g.lineJoin = "round"; g.globalAlpha = 0.9;
  g.beginPath(); path(g); g.stroke(); g.restore();
}

function drawMemo(g: G, w: number, h: number, f: OfficeFonts) {
  g.fillStyle = PAPER; g.fillRect(0, 0, w, h);
  drawLogo(g, 74, 74, 60);
  text(g, "ARTIFICIALSLOP CORPORATION", 118, 70, `700 24px ${f.sans}`, NAVY);
  text(g, "Human Resources Department", 118, 96, `400 17px ${f.sans}`, "#5a5f6a");
  g.fillStyle = NAVY; g.fillRect(44, 124, w - 88, 3);
  text(g, "MEMO", 44, 200, `800 58px ${f.sans}`);
  [["TO:", "All Development Staff"], ["FROM:", "Human Resources"], ["DATE:", "Monday"], ["RE:", "Transition to ADAM"]].forEach(([k, v], i) => {
    text(g, k, 44, 252 + i * 32, `700 19px ${f.sans}`);
    text(g, v, 132, 252 + i * 32, `400 19px ${f.sans}`);
  });
  g.fillStyle = "#9a9a9a"; g.fillRect(44, 384, w - 88, 1.5);
  const body = `400 22px ${f.sans}`, big = `700 32px ${f.sans}`;
  text(g, "Effective immediately, all software", 44, 436, body);
  text(g, "development will be performed by ADAM.", 44, 466, body);
  text(g, "Your last day is Friday.", 44, 540, big);
  text(g, "Please return your badge to reception", 44, 610, body);
  text(g, "on your way out.", 44, 640, body);
  text(g, "Thank you for your contribution", 44, 710, body);
  text(g, "to ADAM's training data.", 44, 740, body);
  text(g, "Artificialslop Corporation  ·  Internal", 44, h - 34, `400 13px ${f.sans}`, "#8a8a8a");
  // he circled the day in biro
  g.font = big;
  const x0 = 44 + g.measureText("Your last day is ").width, fw = g.measureText("Friday").width;
  biro(g, g => g.ellipse(x0 + fw / 2, 529, fw / 2 + 16, 27, -0.05, -0.4, TAU + 0.15));
}

function drawOrg(g: G, w: number, h: number, f: OfficeFonts) {
  g.fillStyle = PAPER; g.fillRect(0, 0, w, h);
  text(g, "ORGANIZATION CHART", 40, 56, `800 30px ${f.sans}`, NAVY);
  text(g, "Artificialslop Corporation  ·  effective Monday", 40, 82, `400 16px ${f.sans}`, "#5a5f6a");
  drawLogo(g, w - 56, 52, 44);
  const L1 = { x: w / 2, y: 150, w: 210, h: 62 };
  const L2 = ["Chief Technology Officer", "Chief Financial Officer", "Head of People", "Head of Sales"]
    .map((role, k) => ({ role, x: (w * (2 * k + 1)) / 8, y: 272, w: 176, h: 54 }));
  const L3 = ["Engineering", "Quality Assurance", "IT Support", "Payroll", "Legal", "Marketing"]
    .map((role, k) => ({ role, x: (w * (2 * k + 1)) / 12, y: 394, w: 122, h: 50, up: [0, 0, 0, 1, 2, 3][k] }));
  g.strokeStyle = NAVY; g.lineWidth = 2;
  const link = (x0: number, y0: number, x1: number, y1: number) => {
    const ym = (y0 + y1) / 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0, ym); g.lineTo(x1, ym); g.lineTo(x1, y1); g.stroke();
  };
  for (const n of L2) link(L1.x, L1.y + L1.h / 2, n.x, n.y - n.h / 2);
  for (const n of L3) link(L2[n.up].x, L2[n.up].y + L2[n.up].h / 2, n.x, n.y - n.h / 2);
  const node = (x: number, y: number, bw: number, bh: number, role: string) => {
    const big = bh > 56;
    g.fillStyle = "#fff"; g.fillRect(x - bw / 2, y - bh / 2, bw, bh); g.strokeRect(x - bw / 2, y - bh / 2, bw, bh);
    text(g, "ADAM", x, y - 1, `800 ${big ? 24 : 18}px ${f.sans}`, NAVY, "center");
    text(g, role, x, y + (big ? 20 : 15), `400 ${big ? 15 : 12}px ${f.sans}`, "#333", "center", bw - 10);
  };
  node(L1.x, L1.y, L1.w, L1.h, "Chief Executive Officer");
  for (const n of [...L2, ...L3]) node(n.x, n.y, n.w, n.h, n.role);
  // added by hand: a dotted line to Engineering, and himself
  const ex = L3[0].x, ey = L3[0].y + L3[0].h / 2;
  biro(g, g => { g.setLineDash([5, 6]); g.moveTo(ex, ey + 2); g.lineTo(ex + 2, 492); });
  biro(g, g => { g.moveTo(ex - 38, 494); g.lineTo(ex + 40, 492); g.lineTo(ex + 41, 535); g.lineTo(ex - 39, 537); g.closePath(); });
  text(g, "me", ex + 1, 524, `26px ${f.hand}`, BIRO, "center");
  text(g, "(until Fri.)", ex + 52, 524, `22px ${f.hand}`, BIRO);
}

function drawCheat(g: G, w: number, h: number, f: OfficeFonts) {
  g.fillStyle = PAPER; g.fillRect(0, 0, w, h);
  g.fillStyle = "#2d3e63"; g.fillRect(0, 0, w, 76);
  text(g, "PYTHON 2.0", 26, 36, `800 25px ${f.sans}`, "#fff");
  text(g, "QUICK REFERENCE CARD", 26, 63, `500 17px ${f.sans}`, "#c9d3e8");
  const col = (x: number, blocks: [string, string[]][]) => {
    let y = 112;
    for (const [title, lines] of blocks) {
      text(g, title, x, y, `700 15px ${f.sans}`, "#2d3e63"); y += 24;
      for (const l of lines) { text(g, l, x + 4, y, `500 16px ${COURIER}`, TONER, "left", 268); y += 21; }
      y += 16;
    }
  };
  col(26, [
    ["OUTPUT / INPUT", [`print "Hello, world"`, `name = raw_input("Name: ")`]],
    ["VARIABLES", ["x = 5", "price = 9.99", `s = "text"`, "ok = True"]],
    ["IF / ELSE", ["if x > 3:", `    print "big"`, "elif x == 3:", `    print "three"`, "else:", `    print "small"`]],
    ["LOOPS", ["for i in range(5):", "    print i", "while x > 0:", "    x = x - 1"]],
  ]);
  col(306, [
    ["FUNCTIONS", ["def add(a, b):", "    return a + b", "n = add(2, 3)"]],
    ["LISTS", ["nums = [3, 1, 2]", "nums.append(4)", "nums.sort()", "len(nums)   # 4"]],
    ["STRINGS", ["s.upper()", `s.split(",")`, "s[0:3]", `"a" + "b"`]],
    ["DICTIONARIES", [`d = {"id": 7}`, `d["id"]`, "d.keys()"]],
    ["FILES", [`f = open("log.txt")`, "for line in f:", "    print line"]],
  ]);
  coffeeStain(g, 432, 724, 64, 0.22);          // it has been under a mug
}

function drawListing(g: G, w: number, h: number, f: OfficeFonts) {
  g.fillStyle = PAPER; g.fillRect(0, 0, w, h);
  text(g, "billing.py", 30, 40, `700 15px ${COURIER}`);
  text(g, "Page 3 of 41", w - 30, 40, `400 15px ${COURIER}`, TONER, "right");
  g.fillStyle = TONER; g.fillRect(30, 50, w - 60, 1);
  const code = [
    "def monthly_total(invoices):", "    total = 0", "    for inv in invoices:", `        if inv.status == "PAID":`,
    "            total = total + inv.amount", "    # TODO: refunds (ask Priya)", "    return total", "",
    "def late_fee(days):", "    # do not touch. it works.", "    if days > 30:", "        return 25 + (days - 30) * 0.5",
    "    return 0", "", "def send_reminders(customers):", "    for c in customers:", "        if c.balance > 0:",
    `            msg = "Dear " + c.name + ","`, `            msg = msg + "\\nyou owe $" + str(c.balance)`,
    "            mail(c.email, msg)", `            log("reminder: " + c.email)`, "", "def close_month():",
    `    invoices = load("invoices.dat")`, "    t = monthly_total(invoices)", "    if t < 0:",
    `        print "ERROR: negative total"`, "        return", `    save("total.dat", t)`, `    print "month closed:", t`,
    "", "def main():", "    close_month()", `    send_reminders(load("customers.dat"))`, "",
    `if __name__ == "__main__":`, "    main()",
  ];
  code.forEach((l, i) => {
    text(g, String(101 + i), 30, 80 + i * 19, `400 15px ${COURIER}`, "#8a8a8a");
    text(g, l, 68, 80 + i * 19, `400 15px ${COURIER}`, TONER, "left", w - 90);
  });
  // a biro underline under the TODO, and a note beside it
  g.font = `400 15px ${COURIER}`;
  const y = 80 + 5 * 19 + 4, x0 = 68 + g.measureText("    ").width, x1 = 68 + g.measureText(code[5]).width;
  biro(g, g => { g.moveTo(x0, y); g.quadraticCurveTo((x0 + x1) / 2, y + 2, x1 + 4, y - 1); });
  g.save(); g.translate(x1 + 16, y - 4); g.rotate(-0.05);
  text(g, "(Priya's gone)", 0, 0, `22px ${f.hand}`, BIRO);
  g.restore();
}

function drawSpineA(g: G, w: number, h: number, f: OfficeFonts) {
  g.fillStyle = "#f6f5f0"; g.fillRect(0, 0, w, h);
  g.strokeStyle = NAVY; g.lineWidth = 3; g.strokeRect(8, 8, w - 16, h - 16);
  text(g, "PROJECT FALCON", w / 2, 52, `800 34px ${f.sans}`, NAVY, "center", w - 50);
  text(g, "SPECIFICATION   v1 – v14", w / 2, 80, `500 18px ${f.sans}`, "#333", "center", w - 50);
}
function drawSpineB(g: G, w: number, h: number, f: OfficeFonts) {
  g.fillStyle = PAPER; g.fillRect(0, 0, w, h);
  text(g, "CODE REVIEWS '99", w / 2, 66, `48px ${f.marker}`, TONER, "center", w - 40);
}

function drawPhoneParts(g: G, f: OfficeFonts) {
  inCell(g, PR.lcd, (g, w, h) => {
    const lit = g.createLinearGradient(0, 0, 0, h);
    lit.addColorStop(0, "#9da88d"); lit.addColorStop(1, "#b2bba1");
    g.fillStyle = lit; g.fillRect(0, 0, w, h);
    text(g, "FWD ALL > ADAM", 12, 31, `30px ${f.mono}`, "#20261d", "left", w - 24);
    text(g, "FRI  4:52P", 12, 62, `30px ${f.mono}`, "#20261d", "left", w - 24);
  });
  inCell(g, PR.keySide, (g, w, h) => { g.fillStyle = "#bdbdb8"; g.fillRect(0, 0, w, h); });
  KEYS.forEach((k, i) => inCell(g, keyPx(i), (g, w, h) => {
    g.fillStyle = "#d3d3ce"; g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255,255,255,0.55)"; g.fillRect(0, 0, w, 2);       // light catches the top edge,
    g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(0, h - 2, w, 2);           // the near edge is in shade
    if (k.length > 1) { text(g, k, w / 2, 25, `700 12px ${f.sans}`, "#2a2a2a", "center", w - 4); return; }
    text(g, k, w / 2, 24, `700 22px ${f.sans}`, "#2a2a2a", "center");
    if (KEY_SUB[i]) text(g, KEY_SUB[i], w / 2, 36, `600 9px ${f.sans}`, "#555", "center");
  }));
}

function drawPlate(g: G, w: number, h: number, name: string, role: string, f: OfficeFonts) {
  g.fillStyle = PAPER; g.fillRect(0, 0, w, h);
  text(g, name, w / 2, 54, `600 32px ${f.sans}`, "#151515", "center", w - 28);
  text(g, role, w / 2, 84, `400 20px ${f.sans}`, "#555", "center", w - 28);
}

function drawMarker(g: G, w: number, h: number, s: string, f: OfficeFonts) {
  g.clearRect(0, 0, w, h);
  const lines = s.split("\n");
  let size = lines.length > 1 ? 66 : 84;
  g.font = `${size}px ${f.marker}`;
  const widest = Math.max(...lines.map(l => g.measureText(l).width), 1);
  size = Math.min(size, (size * (w - 44)) / widest);
  g.font = `${size}px ${f.marker}`; g.fillStyle = "rgba(20,20,24,0.93)"; g.textAlign = "center"; g.textBaseline = "middle";
  g.save(); g.translate(w / 2, h / 2); g.rotate(-0.025);
  lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * size * 1.02));
  g.restore();
}

/** The ring a wet mug leaves: a broken dark rim, a faint fill. */
function coffeeStain(g: G, cx: number, cy: number, R: number, k: number) {
  const r = rng(Math.round(cx * 7 + cy));
  g.save(); g.lineCap = "round";
  g.fillStyle = `rgba(110,68,30,${0.18 * k})`; g.beginPath(); g.arc(cx, cy, R - 2, 0, TAU); g.fill();
  for (let i = 0; i < 36; i++) {
    const a = r() * TAU;
    g.strokeStyle = `rgba(92,52,20,${(0.35 + r() * 0.65) * k})`; g.lineWidth = 1.5 + r() * 3.5;
    g.beginPath(); g.arc(cx, cy, R - r() * 3, a, a + 0.3 + r() * 1.3); g.stroke();
  }
  g.restore();
}

function drawBoxPrint(g: G, f: OfficeFonts) {
  const ink = "rgba(48,34,22,0.82)";
  inCell(g, IN.ring, (g, w, h) => coffeeStain(g, w / 2, h / 2, w * 0.42, 1.6));
  inCell(g, IN.cert, (g, w, h) => {      // the box maker's certificate stamped on every corrugated box
    g.strokeStyle = ink; g.lineWidth = 3; g.beginPath(); g.arc(w / 2, h / 2, 78, 0, TAU); g.stroke();
    g.lineWidth = 1.5; g.beginPath(); g.arc(w / 2, h / 2, 70, 0, TAU); g.stroke();
    ["BOX MAKER'S", "CERTIFICATE", "", "BURSTING TEST", "200 LBS / SQ IN", "SIZE LIMIT 75 IN"].forEach((s, i) =>
      text(g, s, w / 2, 48 + i * 17, `700 ${i < 2 ? 14 : 11}px ${f.sans}`, ink, "center", 120));
  });
  inCell(g, IN.arrows, (g, w) => {
    g.fillStyle = ink;
    for (const x of [w * 0.32, w * 0.68]) {
      g.fillRect(x - 7, 50, 14, 58);
      g.beginPath(); g.moveTo(x - 26, 54); g.lineTo(x, 14); g.lineTo(x + 26, 54); g.closePath(); g.fill();
    }
    text(g, "THIS SIDE UP", w / 2, 146, `800 28px ${f.sans}`, ink, "center", w - 20);
  });
}

/** Name plates and box labels get painted into the next free slot the first time they are asked for. */
function labelSlots(print: THREE.CanvasTexture, ink: THREE.CanvasTexture, f: OfficeFonts) {
  const ctx = (t: THREE.CanvasTexture) => (t.image as unknown as HTMLCanvasElement).getContext("2d")!;
  const pg = ctx(print), ig = ctx(ink);
  const plates = new Map<string, Cell>(), marks = new Map<string, Cell>();
  const slot = (map: Map<string, Cell>, max: number, key: string, at: (i: number) => Px, g: G, tex: THREE.Texture,
    draw: (g: G, w: number, h: number) => void): Cell => {
    const hit = map.get(key);
    if (hit) return hit;
    if (map.size >= max) return map.values().next().value!;     // atlas full: reuse a label rather than fail
    const px = at(map.size), c = cell(px);
    inCell(g, px, draw);
    tex.needsUpdate = true;
    map.set(key, c);
    return c;
  };
  return {
    /** printed insert: name over role */
    plate: (name: string, role: string) => slot(plates, PLATES, `${name}\n${role}`, platePx, pg, print, (g, w, h) => drawPlate(g, w, h, name, role, f)),
    /** another name on the insert that was painted for `was` */
    replate(was: readonly [name: string, role: string], now: readonly [name: string, role: string]) {
      const i = [...plates.keys()].indexOf(was.join("\n"));
      if (i < 0) return;
      inCell(pg, platePx(i), (g, w, h) => drawPlate(g, w, h, ...now, f));
      print.needsUpdate = true;
    },
    /** felt-tip on cardboard; "\n" breaks the line */
    marker: (s: string) => slot(marks, MARKS, s, markPx, ig, ink, (g, w, h) => drawMarker(g, w, h, s, f)),
  };
}


export function* createClutterKit(fonts: OfficeFonts) {
  const print = yield* paintSheet(AT, AT, function* (g) {
    g.fillStyle = PAPER; g.fillRect(0, 0, AT, AT);
    inCell(g, PR.memo, (g, w, h) => drawMemo(g, w, h, fonts));
    yield;
    inCell(g, PR.cheat, (g, w, h) => drawCheat(g, w, h, fonts));
    yield;
    inCell(g, PR.org, (g, w, h) => drawOrg(g, w, h, fonts));
    yield;
    inCell(g, PR.code, (g, w, h) => drawListing(g, w, h, fonts));
    yield;
    inCell(g, PR.spineA, (g, w, h) => drawSpineA(g, w, h, fonts));
    yield;
    inCell(g, PR.spineB, (g, w, h) => drawSpineB(g, w, h, fonts));
    yield;
    drawPhoneParts(g, fonts);
  });
  yield;
  const ink = paint(AT, AT, g => drawBoxPrint(g, fonts));
  const materials = {
    print: std({ map: print, roughness: 0.85 }),                   // paper, labels, plate inserts
    printGloss: std({ map: print, roughness: 0.4 }),               // the phone's keycaps and LCD
    // decals: blended so thin strokes fade with distance instead of vanishing; alphaTest keeps the
    // shadow pass from casting the whole quad
    ink: std({ map: ink, roughness: 0.75, transparent: true, alphaTest: 0.02, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    vinyl: std({ color: 0x2b3550, roughness: 0.5 }),               // navy ring binder
    pin: std({ color: 0xb3261e, roughness: 0.35 }),                // red push pins, a red pen cap
    penBlue: std({ color: 0x1f3d99, roughness: 0.4 }),             // ballpoint cap
    frost: std({ color: 0xd5dadd, roughness: 0.3 }),               // clear pen barrel
  };
  return { materials, textures: [print, ink] as THREE.Texture[], labels: labelSlots(print, ink, fonts) };
}
type Kit = ReturnType<typeof createClutterKit> extends Generator<unknown, infer K> ? K : never;
export type ClutterKit = Kit;
type KM = Kit["materials"];

/* =====================================================================
   Geometry helpers
   ===================================================================== */

function geom(pos: number[], uv: number[], nor: number[] | null, idx?: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  if (idx) g.setIndex(idx);
  if (nor) g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals();
  return g;
}

/** Squeeze a geometry's 0..1 uvs into one atlas cell. `rot`: the cell holds the art turned 90° (spine labels read top to bottom). */
function toCell(g: THREE.BufferGeometry, c: Cell, rot = false) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    let s = uv.getX(i), t = uv.getY(i);
    if (rot) [s, t] = [1 - t, s];
    uv.setXY(i, c.u0 + s * (c.u1 - c.u0), c.v0 + t * (c.v1 - c.v0));
  }
  return g;
}
/** One uv for the whole piece: keeps the steel AO map in its bright middle, the mug print on its blank edge. */
function flatUV(g: THREE.BufferGeometry, u = 0.5, v = 0.6) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  return g;
}
const sheet = (w: number, h: number, c: Cell, rot = false) => toCell(new THREE.PlaneGeometry(w, h), c, rot);

/** Convex polygons -> flat-shaded triangles, each turned to face away from the origin. */
function polys(faces: THREE.Vector3[][]) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const n = new THREE.Vector3(), e = new THREE.Vector3(), c = new THREE.Vector3();
  for (let f of faces) {
    c.set(0, 0, 0); for (const p of f) c.add(p);
    n.subVectors(f[1], f[0]).cross(e.subVectors(f[2], f[0])).normalize();
    if (n.dot(c) < 0) { f = [...f].reverse(); n.negate(); }
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let i = 1; i < f.length - 1; i++) for (const p of [f[0], f[i], f[i + 1]]) {
      pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z);
      if (ax >= ay && ax >= az) uv.push(p.z, p.y); else if (ay >= az) uv.push(p.x, p.z); else uv.push(p.x, p.y);
    }
  }
  return geom(pos, uv, nor);
}

/** w x h x d box with a 45° chamfer `c` on every edge: 6 faces, 12 edge strips, 8 corner triangles = 44 triangles. */
function cbox(w: number, h: number, d: number, c: number) {
  const a = w / 2, b = h / 2, e = d / 2, S = [-1, 1];
  const X = (i: number, j: number, k: number) => V(i * a, j * (b - c), k * (e - c));
  const Y = (i: number, j: number, k: number) => V(i * (a - c), j * b, k * (e - c));
  const Z = (i: number, j: number, k: number) => V(i * (a - c), j * (b - c), k * e);
  const f: THREE.Vector3[][] = [];
  for (const s of S) {
    f.push([X(s, -1, -1), X(s, 1, -1), X(s, 1, 1), X(s, -1, 1)], [Y(-1, s, -1), Y(1, s, -1), Y(1, s, 1), Y(-1, s, 1)], [Z(-1, -1, s), Z(1, -1, s), Z(1, 1, s), Z(-1, 1, s)]);
    for (const t of S) {
      f.push([X(s, t, -1), X(s, t, 1), Y(s, t, 1), Y(s, t, -1)], [X(s, -1, t), X(s, 1, t), Z(s, 1, t), Z(s, -1, t)], [Y(-1, s, t), Y(1, s, t), Z(1, s, t), Z(-1, s, t)]);
      for (const u of S) f.push([X(s, t, u), Y(s, t, u), Z(s, t, u)]);
    }
  }
  return polys(f);
}

/** Two triangles through four corners given in order around the edge, turned to face `face`. */
function quad(p: THREE.Vector3[], face: THREE.Vector3) {
  const [a, , c] = p;
  let [, b, , d] = p;
  const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  if (n.dot(face) < 0) { [b, d] = [d, b]; n.negate(); }
  return geom([a, b, c, a, c, d].flatMap(v => [v.x, v.y, v.z]), [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], Array.from({ length: 6 }, () => [n.x, n.y, n.z]).flat());
}

const shape = (pts: Pt[]) => {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
};
/** A side profile extruded `depth` along z, centred. With `bevel`, the outline grows by it, so pass the outline inset. */
function extrude(pts: Pt[], depth: number, bevel = 0, segs = 2) {
  const d = depth - 2 * bevel;
  return new THREE.ExtrudeGeometry(shape(pts), { depth: d, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: segs, curveSegments: 1, steps: 1 })
    .translate(0, 0, -d / 2);
}

const tube = (pts: THREE.Vector3[], seg: number, r: number, rad = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "centripetal"), seg, r, rad);

/** A tube with an elliptical section (a along `side`, b across) along a curve: mug handles. */
function sweep(pts: THREE.Vector3[], a: number, b: number, seg: number, rad: number, side: THREE.Vector3) {
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], B = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const c = curve.getPointAt(i / seg), T = curve.getTangentAt(i / seg);
    B.copy(side).addScaledVector(T, -side.dot(T)).normalize();
    N.crossVectors(B, T);                                   // (T, N, B) right-handed, so the winding below faces out
    for (let j = 0; j <= rad; j++) {
      const th = (j / rad) * TAU, ca = a * Math.cos(th), sb = b * Math.sin(th);
      pos.push(c.x + B.x * ca + N.x * sb, c.y + B.y * ca + N.y * sb, c.z + B.z * ca + N.z * sb);
      uv.push(i / seg, j / rad);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) {
    const p = i * (rad + 1) + j, q = p + rad + 1;
    idx.push(p, q, p + 1, q, q + 1, p + 1);
  }
  return geom(pos, uv, null, idx);
}

/** A leaf blade along a curve: pointed at both ends, widest a third of the way, edges lifted by `fold` (a V along the midrib). */
function blade(pts: THREE.Vector3[], width: number, fold: number, seg = 7) {
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], S = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, c = curve.getPointAt(t), T = curve.getTangentAt(t);
    S.crossVectors(T, UP); if (S.lengthSq() < 1e-8) S.set(1, 0, 0); S.normalize();
    N.crossVectors(S, T);
    const w = width * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 0.8);
    for (const k of [-1, 0, 1]) {
      const lift = k ? fold * w : 0;
      pos.push(c.x + S.x * k * w + N.x * lift, c.y + S.y * k * w + N.y * lift, c.z + S.z * k * w + N.z * lift);
      uv.push((k + 1) / 2, t);
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 3, b = a + 3;
    idx.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
  }
  return geom(pos, uv, null, idx);
}

/** A coiled cord: a helix of radius R wound along `path`, straight for the last cm at each end where it enters a plug. */
function coil(path: THREE.Vector3[], R: number, r: number, pitch: number) {
  const c = new THREE.CatmullRomCurve3(path, false, "centripetal"), len = c.getLength();
  const n = Math.ceil((len / pitch) * 6), pts: THREE.Vector3[] = [], N = new THREE.Vector3(), B = new THREE.Vector3();
  const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  for (let i = 0; i <= n; i++) {
    const u = i / n, s = u * len, T = c.getTangentAt(u);
    N.crossVectors(T, UP); if (N.lengthSq() < 1e-8) N.set(1, 0, 0); N.normalize();
    B.crossVectors(N, T);                                  // up-ish, so the helix's lowest wrap sits R below the path
    const k = R * ease(s / 0.01) * ease((len - s) / 0.01), th = (s / pitch) * TAU;
    pts.push(c.getPointAt(u).addScaledVector(N, k * Math.cos(th)).addScaledVector(B, k * Math.sin(th)));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, 5);
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler();
/** A cylinder from p0 (radius r0) to p1 (radius r1). */
function rod(b: Builder, mat: Mat, p0: THREE.Vector3, p1: THREE.Vector3, r0: number, r1 = r0, seg = 8) {
  const d = p1.clone().sub(p0), len = d.length(), m = p0.clone().add(p1).multiplyScalar(0.5);
  _e.setFromQuaternion(_q.setFromUnitVectors(UP, d.normalize()), "XYZ");
  b.put(cyl(r1, r0, len, seg), mat, m.x, m.y, m.z, _e.y, _e.x, _e.z);
}

/** A flat decal on the desk (coffee ring), `a` = turn about y. */
function deskDecal(b: Builder, K: KM, c: Cell, size: number, x: number, z: number, a: number) {
  b.put(sheet(size, size, c), K.ink, x, TOP + 0.0004, z, 0, -Math.PI / 2, a);
}
const coffeeRing = (b: Builder, K: KM, x: number, z: number, a: number) => deskDecal(b, K, cell(IN.ring), 0.088, x, z, a);

/* =====================================================================
   Mugs
   ===================================================================== */

// Handle centre line in the mug's x = 0 plane (handle on -z), both ends buried in the 4 mm wall.
const HANDLE = [[0.08, -0.0385], [0.0815, -0.047], [0.0805, -0.06], [0.074, -0.0695], [0.062, -0.0735], [0.048, -0.0725],
  [0.036, -0.067], [0.028, -0.057], [0.025, -0.046], [0.0245, -0.0385]].map(([y, z]) => V(0, y, z));

/**
 * His mug, as its own group (the engine turns it so the print faces the camera). Print centred on +x,
 * handle on -z: M.mug's canvas has the text at u = 0.25. Its v is rewritten from height so the 4:1
 * canvas wraps the 0.256 m circumference without stretching; above and below the band v leaves 0..1
 * and clamps to the canvas's blank edge, which is what the rim, foot, inside and handle use.
 */
function heroMug(M: Materials) {
  const outer: Pt[] = [[0, 0.0035], [0.031, 0.0035], [0.0335, 0], [0.0375, 0], [0.0392, 0.0012], [0.0398, 0.004], [0.0402, 0.012],
    [0.0411, 0.088], [0.0413, 0.0935], [0.0407, 0.0962], [0.0392, 0.0968]];         // foot ring, slight taper, rolled rim
  const inner: Pt[] = [[0.0377, 0.0958], [0.0371, 0.093], [0.0362, 0.07]];          // down to below the coffee
  const body = lathe([...outer, ...inner], 36), P = outer.length + inner.length;
  const band = (TAU * 0.0408) / 4, p = body.attributes.position, uv = body.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setY(i, i % P < outer.length ? 0.5 + (p.getY(i) - 0.05) / band : 1.5);
  const coffee = new THREE.CircleGeometry(0.0366, 36).rotateX(-Math.PI / 2).translate(0, 0.078, 0);
  const g = new THREE.Group();
  for (const [geo, mat] of [[body, M.mug], [flatUV(sweep(HANDLE, 0.0068, 0.0045, 18, 8, V(1, 0, 0)), 0.5, 1.5), M.mug], [coffee, M.coffee]] as const) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/** A plain white mug somebody left (or packed), empty. */
function plainMug(b: Builder, M: Materials, x: number, y: number, z: number, a: number) {
  b.at(x, y, z, a, () => {
    b.put(flatUV(lathe([[0, 0.004], [0.031, 0.004], [0.034, 0], [0.039, 0.002], [0.041, 0.093], [0.0395, 0.096], [0.037, 0.094], [0.036, 0.012], [0, 0.011]], 12), 0.5, 1.5), M.mug);
    b.put(flatUV(sweep(HANDLE, 0.0062, 0.0042, 8, 4, V(1, 0, 0)), 0.5, 1.5), M.mug);
  });
}

/* =====================================================================
   His desk
   ===================================================================== */

/** 4.5" terracotta pot with a rim band, on a saucer; the soil has dried and shrunk off the wall. Frame: on the desk. */
function deadPlant(b: Builder, M: Materials, x: number, z: number, seed: number) {
  const r = rng(seed);
  b.at(x, TOP, z, r() * TAU, () => {
    b.put(lathe([[0, 0], [0.046, 0], [0.0485, 0.002], [0.0555, 0.0145], [0.0548, 0.016], [0.0532, 0.0158], [0.047, 0.0045], [0, 0.0045]], 20), M.pot);
    b.at(0, 0.0045, 0, 0, () => {
      b.put(lathe([[0, 0], [0.037, 0], [0.04, 0.003], [0.0475, 0.07], [0.0535, 0.071], [0.0555, 0.074], [0.0565, 0.094],
        [0.0552, 0.0975], [0.0515, 0.0975], [0.0498, 0.095], [0.0472, 0.068]], 24), M.pot);
      b.put(lathe([[0, 0.081], [0.03, 0.0805], [0.044, 0.079], [0.0462, 0.0755]], 24), M.soil);
      // wilted stems: up, over, and the leaves hang down past the rim (always clear of the pot wall)
      const n = 7, soil = 0.08;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + r() * 0.6, ca = Math.cos(a), sa = Math.sin(a), h = 0.1 + r() * 0.06;
        const P = (rad: number, y: number) => V(ca * rad, y, sa * rad);
        const stem = [P(0.006 + r() * 0.012, soil - 0.004), P(0.012, soil + h * 0.55), P(0.03, soil + h), P(0.05, soil + h * 0.92)];
        b.put(tube(stem, 6, 0.0016, 3), M.dead);
        b.put(blade([stem[3], P(0.068, soil + h * 0.8), P(0.085, soil + h * 0.45), P(0.093 + r() * 0.012, soil + h * 0.1 - r() * 0.025)], 0.013 + r() * 0.004, 0.55), M.dead);
      }
    });
  });
}
/** A dead leaf lying on the desk, curled up at the edges and tip. */
function fallenLeaf(b: Builder, M: Materials, x: number, z: number, a: number) {
  b.at(x, TOP, z, a, () => b.put(blade([V(-0.028, 0.0006, 0), V(-0.008, 0.0005, 0.003), V(0.012, 0.0006, 0.002), V(0.028, 0.004, -0.002)], 0.012, 0.7, 6), M.dead));
}

/** Black pen cup, three ballpoints and a marker leaning against the rim on the side away from the panel. */
function penCup(b: Builder, M: Materials, K: KM, x: number, z: number) {
  b.at(x, TOP, z, 0, () => {
    b.put(lathe([[0, 0], [0.036, 0], [0.0375, 0.002], [0.0375, 0.098], [0.0368, 0.1], [0.0345, 0.098], [0.0345, 0.006], [0, 0.006]], 20), M.charcoal);
    const pens: [number, number, Mat, Mat, number, number][] = [   // azimuth, radius, barrel, cap, length, cap length
      [2.5, 0.0037, K.frost, K.penBlue, 0.146, 0.032], [3.0, 0.0037, K.frost, K.pin, 0.146, 0.032],
      [3.5, 0.0042, M.black, M.black, 0.14, 0.04], [3.95, 0.0062, M.black, M.charcoal, 0.125, 0.045]];
    for (const [az, pr, barrel, cap, len, capLen] of pens) {
      const dir = V(Math.cos(az), 0, Math.sin(az));
      // butt on the floor across the cup, shaft resting on the rim; the tilted butt dips pr·sin(tilt) below its centre
      const p0 = dir.clone().multiplyScalar(-0.018).setY(0.006 + pr * 0.5);
      const rim = dir.clone().multiplyScalar(0.0345 - pr).setY(0.098);
      const d = rim.sub(p0).normalize();
      const p1 = p0.clone().addScaledVector(d, len - capLen), p2 = p0.clone().addScaledVector(d, len);
      rod(b, barrel, p0, p1, pr, pr, 6);
      rod(b, cap, p1, p2, pr * 1.12, pr * 1.05, 8);
    }
  });
}

/** Standing ring binder, spine to +z. Frame: on the desk under the middle of the binder. */
function binder(b: Builder, M: Materials, K: KM, label: Cell, sw: number, cover: Mat) {
  const H = 0.318, D = 0.29;
  for (const s of [-1, 1]) b.put(cbox(0.0028, H, D - 0.004, 0.0009), cover, s * (sw / 2 - 0.0014), H / 2, -0.002);
  b.put(cbox(sw, H, 0.007, 0.0028), cover, 0, H / 2, D / 2 - 0.0035);
  b.put(box(sw - 0.012, 0.297, D - 0.03), M.paper, 0, 0.008 + 0.1485, -0.012);       // the pages hang on the rings, clear of the desk
  b.put(sheet(0.034, 0.197, label, true), K.print, 0, 0.19, D / 2 + 0.0003);
}

// base side profile (x = towards the back, y = up), inset by the 4 mm bevel; handset profile inset by 3 mm
const PHONE_BV = 0.004, PHONE_FRONT: Pt = [-0.093, 0.031], PHONE_REAR: Pt = [0.093, 0.075];
const PHONE_BODY: Pt[] = [[-0.101, PHONE_BV], [0.101, PHONE_BV], [0.101, 0.068], PHONE_REAR, PHONE_FRONT, [-0.101, 0.024]];
const HANDSET: Pt[] = [[-0.102, 0.012], [-0.097, 0.003], [-0.072, 0.003], [-0.064, 0.012], [-0.042, 0.019], [0.042, 0.019], [0.064, 0.012],
  [0.072, 0.003], [0.097, 0.003], [0.102, 0.012], [0.101, 0.031], [0.094, 0.035], [0, 0.033], [-0.094, 0.035], [-0.101, 0.031]];

/**
 * A 1990s office desk phone: wedge base 0.19 x 0.21, handset on the left in its cradle, keypad and
 * function keys on the slope, a two-line LCD, the coiled handset cord lying on the desk round the left
 * side into its jack, the line cord off the back of the desk. Frame: on the desk at the base's centre, front +z.
 */
function deskPhone(b: Builder, M: Materials, K: KM, x: number, z: number, yaw: number) {
  const k = (PHONE_REAR[1] - PHONE_FRONT[1]) / (PHONE_REAR[0] - PHONE_FRONT[0]), A = Math.atan(k), ca = Math.cos(A), sa = Math.sin(A);
  // outer top surface: the inset slope pushed out 4 mm along its normal; phone z runs opposite to profile x
  const ytop = (pz: number) => PHONE_FRONT[1] + PHONE_BV * ca + (-PHONE_FRONT[0] + PHONE_BV * sa - pz) * k;
  const top = (px: number, pz: number, h: number) => V(px, ytop(pz) + h * ca, pz + h * sa);   // h along the slope's normal
  const toDesk = (p: THREE.Vector3) => p.clone().applyAxisAngle(UP, yaw).add(V(x, TOP, z));
  const hp = top(-0.062, 0, 0.009), side = cell(PR.keySide);
  const hm = new THREE.Matrix4().compose(hp, new THREE.Quaternion().setFromEuler(new THREE.Euler(A, Math.PI / 2, 0)), V(1, 1, 1));
  b.at(x, TOP, z, yaw, () => {
    b.put(extrude(PHONE_BODY, 0.19, PHONE_BV), M.charcoal, 0, 0, 0, Math.PI / 2);
    // cradle saddles under the ear and mouth cups, and the handset lying on them
    for (const s of [-1, 1]) { const p = top(-0.062, s * 0.078, 0.004); b.put(cbox(0.05, 0.01, 0.024, 0.002), M.charcoal, p.x, p.y, p.z, 0, A); }
    b.put(extrude(HANDSET, 0.054, 0.003), M.charcoal, hp.x, hp.y, hp.z, Math.PI / 2, A);
    // keys: digit tops from the atlas, sides in plain key grey
    KEYS.forEach((_, i) => {
      const fn = i >= 12, p = top(fn ? 0.075 : 0.002 + (i % 3) * 0.022, -0.002 + (fn ? i - 12 : Math.floor(i / 3)) * 0.02, 0.002);
      const g = box(0.016, 0.006, 0.0125), uv = g.attributes.uv, c = cell(keyPx(i));
      for (let j = 0; j < uv.count; j++) { const q = j >> 2 === 2 ? c : side; uv.setXY(j, q.u0 + uv.getX(j) * (q.u1 - q.u0), q.v0 + uv.getY(j) * (q.v1 - q.v0)); }
      b.put(g, K.printGloss, p.x, p.y, p.z, 0, A);
    });
    const bz = top(0.04, -0.047, 0.0005), lz = top(0.04, -0.047, 0.0021);
    b.put(box(0.084, 0.003, 0.028), M.black, bz.x, bz.y, bz.z, 0, A);
    b.put(sheet(0.074, 0.0222, cell(PR.lcd)), K.printGloss, lz.x, lz.y, lz.z, 0, A - Math.PI / 2);
    // handset cord: strain relief at the mouthpiece, a loose coil on the desk, plug in the left side
    const E = V(-0.103, 0.008, 0).applyMatrix4(hm), D = V(0, -sa, ca);
    rod(b, M.charcoal, E.clone().addScaledVector(D, -0.003), E.clone().addScaledVector(D, 0.012), 0.0033, 0.0021, 8);
    b.put(box(0.008, 0.01, 0.012), M.charcoal, -0.0985, 0.0135, -0.05);
    b.put(coil([E.clone().addScaledVector(D, 0.012), V(-0.066, 0.03, 0.132), V(-0.085, 0.0058, 0.158), V(-0.13, 0.0058, 0.15),
      V(-0.152, 0.0058, 0.09), V(-0.142, 0.0058, 0.01), V(-0.118, 0.0075, -0.04), V(-0.1025, 0.0135, -0.05)], 0.0042, 0.0013, 0.009), M.charcoal);
    b.put(box(0.012, 0.01, 0.008), M.charcoal, 0.03, 0.012, -0.108);                    // line cord plug at the back
  });
  // line cord: across the desk to the back edge, over it and down the gap in front of the back panel
  const s0 = toDesk(V(0.03, 0.012, -0.112)), s1 = toDesk(V(0.03, 0.0022, -0.14)), cx = s1.x;
  b.put(tube([s0, s1, V(cx + 0.004, TOP + 0.0022, -0.66), V(cx + 0.008, TOP + 0.0022, -0.735), V(cx + 0.008, TOP + 0.0012, -0.7505),
    V(cx + 0.008, TOP - 0.008, -0.7605), V(cx + 0.008, TOP - 0.05, -0.761), V(cx + 0.008, TOP - 0.12, -0.761)], 28, 0.0022), M.charcoal);
}

/** A printout, ~40 sheets in four slightly squared-off bunches, a 32 mm binder clip on the top edge. Frame: on the desk. */
function printouts(b: Builder, M: Materials, K: KM, x: number, z: number, yaw: number) {
  b.at(x, TOP, z, yaw, () => {
    const r = rng(41);
    let y = 0.0004, dx = 0, dz = 0, a = 0;                // the clip's lower jaw lifts the stack 0.4 mm
    for (const th of [0.0012, 0.001, 0.0011, 0.0009]) {
      dx = (r() - 0.5) * 0.008; dz = (r() - 0.5) * 0.006; a = (r() - 0.5) * 0.03;
      b.put(box(0.21, th, 0.297), M.paper, dx, y + th / 2, dz, a);
      y += th;
    }
    b.put(sheet(0.21, 0.297, cell(PR.code)), K.print, dx, y + 0.0002, dz, 0, -Math.PI / 2, a);
    // clip section (x = past the paper edge, y = up): jaw tips 11 mm onto the paper, spine 9.5 mm beyond it
    const cz = -0.1485;
    b.put(extrude([[-0.011, 0], [0.0085, 0], [0.0095, 0.001], [0.0095, 0.0105], [0.0085, 0.0115], [-0.011, y + 0.0005]], 0.032), M.black, -0.055, 0, cz, Math.PI / 2);
    // the upper wire handle folded forward, lying on the top sheet; its ends tuck into the jaw
    const w = y + 0.00085, hp: Pt[] = [[-0.0125, 0.012], [-0.0118, 0.022], [-0.0105, 0.036], [-0.0075, 0.0415], [0, 0.043]];
    const loop = [...hp, ...hp.slice(0, -1).reverse().map(([u, v]): Pt => [-u, v])].map(([u, v], i, all) =>
      V(-0.055 + u, i === 0 || i === all.length - 1 ? y + 0.0016 : w, cz + v));
    b.put(tube(loop, 20, 0.00065, 4), M.alu);
  });
}

/** A sheet pinned to a panel, in the panel's frame (local z = out of the fabric). It lifts away from its pins. */
function pinned(b: Builder, K: KM, c: Cell, w: number, h: number, x: number, y: number, rz: number, pins: Pt[], curl: number, seed: number) {
  const g = toCell(new THREE.PlaneGeometry(w, h, 3, 4), c), p = g.attributes.position, r = rng(seed), diag = Math.hypot(w, h);
  for (let i = 0; i < p.count; i++) {
    let d = Infinity;
    for (const [qx, qy] of pins) d = Math.min(d, Math.hypot(p.getX(i) - qx, p.getY(i) - qy));
    p.setZ(i, 0.0008 + curl * (d / diag) ** 2 + r() * 0.0005);
  }
  g.computeVertexNormals();
  b.put(g, K.print, x, y, 0, 0, 0, rz);
  const cs = Math.cos(rz), sn = Math.sin(rz);
  for (const [qx, qy] of pins) {
    const pin = lathe([[0.0052, 0], [0.0052, 0.0014], [0.0024, 0.0019], [0.0023, 0.0068], [0.0041, 0.0118], [0, 0.0126]], 8);
    b.put(pin, K.pin, x + qx * cs - qy * sn, y + qx * sn + qy * cs, 0.001, 0, Math.PI / 2);
  }
}

/**
 * Everything on and around the developer's own desk (hero detail). Cubicle frame. Returns the mug group (the engine turns it toward the camera).
 * The papers about ADAM go into `news`, which may be a builder of its own (in the prologue they come later).
 */
export function heroDesk(b: Builder, M: Materials, kit: Kit, scene: THREE.Object3D, news = b): { mug: THREE.Group } {
  const K = kit.materials;
  // his mug (left of the keyboard); on the right a ring where it usually stands, the plant nobody waters, a pen cup
  const mug = heroMug(M);
  mug.position.copy(MUG_AT);
  scene.add(mug);
  coffeeRing(b, K, 0.6, -0.46, 0.4);
  deadPlant(b, M, 0.68, -0.55, 3);
  fallenLeaf(b, M, 0.612, -0.478, 2.4);
  fallenLeaf(b, M, 0.742, -0.648, 1.5);
  penCup(b, M, K, 0.73, -0.15);
  // left: two binders in the corner, the phone, a clipped printout dropped sideways
  b.at(-0.77, TOP, -0.627, 0, () => binder(b, M, K, cell(PR.spineA), 0.05, K.vinyl));
  b.at(-0.7105, TOP, -0.624, 0.03, () => binder(b, M, K, cell(PR.spineB), 0.065, M.charcoal));
  deskPhone(b, M, K, -0.48, -0.47, 0.3);
  printouts(b, M, K, -0.55, -0.13, Math.PI / 2 + 0.12);
  // pinned up: the HR memo beside the poster, the org chart over the phone, the cheat sheet behind the CRT
  news.at(SIDE, 0, 0, -Math.PI / 2, () =>              // right panel: local x = cubicle z
    pinned(news, K, cell(PR.memo), 0.21, 0.297, -0.625, 1.005, 0.012, [[-0.085, 0.13], [0.085, 0.13]], 0.012, 11));
  news.at(0, 0, BACK, 0, () => pinned(news, K, cell(PR.org), 0.297, 0.21, -0.5, 1.03, -0.01, [[-0.13, 0.086], [0.13, 0.086]], 0.008, 12));
  b.at(0, 0, BACK, 0, () => pinned(b, K, cell(PR.cheat), 0.21, 0.297, 0.52, 1.01, -0.028, [[0, 0.132]], 0.016, 13));
  return { mug };
}

/* =====================================================================
   Emptied desks
   ===================================================================== */

/** The box maker's stamp on one end, THIS SIDE UP on the other (clear of the tape). Box frame. */
function boxPrint(b: Builder, K: KM, L: number, D: number, H: number) {
  b.put(sheet(0.06, 0.06, cell(IN.cert)), K.ink, L / 2 + 0.0006, 0.062, D / 2 - 0.055, Math.PI / 2);
  b.put(sheet(0.1, 0.05, cell(IN.arrows)), K.ink, -L / 2 - 0.0006, H - 0.075, D / 2 - 0.07, -Math.PI / 2);
}
function boxLabel(b: Builder, K: KM, c: Cell, L: number, D: number, H: number, r: () => number) {
  const lw = Math.min(0.3, L * 0.7);
  b.put(sheet(lw, lw / 3, c), K.ink, (r() - 0.5) * (L - lw) * 0.5, H * 0.55, D / 2 + 0.0006, 0, 0, (r() - 0.5) * 0.08);
}

/** Packing tape: across the seam of the bulged top flaps, over both end edges and 65 mm down the ends. */
function tape(b: Builder, M: Materials, L: number, D: number, H: number, beta: number) {
  const tw = 0.024, sb = Math.sin(beta), lift = 0.0004;
  const yS = H + (D / 2) * sb + lift, yE = H + (D / 2 - tw) * sb + lift;         // seam, and tape edge, heights
  const x1 = L / 2 - 0.002, xs = L / 2 + 0.0005, yb = H - 0.009;                // top strip end, end-face plane, under the chamfer
  for (const s of [-1, 1]) {
    b.put(quad([V(-x1, yE, s * tw), V(x1, yE, s * tw), V(x1, yS, 0), V(-x1, yS, 0)], UP), M.tape);
    for (const e of [-1, 1]) {
      b.put(quad([V(e * x1, yE, s * tw), V(e * x1, yS, 0), V(e * xs, yb, 0), V(e * xs, yb, s * tw)], V(e, 1, 0)), M.tape);
      b.put(quad([V(e * xs, yb, s * tw), V(e * xs, yb, 0), V(e * xs, yb - 0.065, 0), V(e * xs, yb - 0.065, s * tw)], V(e, 0, 0)), M.tape);
    }
  }
}

/** Closed, taped moving box, L along x, front (label) +z. Frame: on whatever it stands on. */
function closedBox(b: Builder, M: Materials, K: KM, L: number, D: number, H: number, label: Cell, r: () => number) {
  const t = 0.004, beta = 0.01 + r() * 0.025;          // flaps never sit flat: each rises a little to the seam
  b.put(cbox(L, H - t, D, 0.005), M.card, 0, (H - t) / 2, 0);
  for (const s of [-1, 1]) b.put(box(L - 0.006, t, D / 2 - 0.002), M.card, 0, H - t / 2 + (D / 4) * Math.sin(beta), (s * D) / 4, 0, s * beta);
  tape(b, M, L, D, H, beta);
  boxLabel(b, K, label, L, D, H, r);
  boxPrint(b, K, L, D, H);
}

/**
 * Open moving box with its flaps up. The long flaps flop out (the back one only a little, panels are
 * close), the short ones stay nearly upright. `what`: floor box holds a keyboard and a mug; a desk box
 * holds binders on end, or a stack of papers with a mug on top.
 */
function openBox(b: Builder, M: Materials, K: KM, L: number, D: number, H: number, label: Cell, r: () => number, what: "desk" | "floor") {
  const t = 0.004, fl = D / 2, f0 = 0.0045;
  for (const s of [-1, 1]) {
    b.put(box(L, H, t), M.card, 0, H / 2, s * (D / 2 - t / 2));
    b.put(box(t, H, D - 2 * t), M.card, s * (L / 2 - t / 2), H / 2, 0);
  }
  b.put(quad([V(-L / 2 + t, f0, -D / 2 + t), V(L / 2 - t, f0, -D / 2 + t), V(L / 2 - t, f0, D / 2 - t), V(-L / 2 + t, f0, D / 2 - t)], UP), M.card);
  const front = 0.5 + r() * 0.7, back = 0.15 + r() * 0.2;
  b.put(box(L - 0.004, fl, t), M.card, 0, H + (fl / 2) * Math.cos(front), D / 2 - t / 2 + (fl / 2) * Math.sin(front), 0, front);
  b.put(box(L - 0.004, fl, t), M.card, 0, H + (fl / 2) * Math.cos(back), -(D / 2 - t / 2) - (fl / 2) * Math.sin(back), 0, -back);
  for (const s of [-1, 1]) {
    const a = 0.05 + r() * 0.15;
    b.put(box(t, fl, D - 0.01), M.card, s * (L / 2 - t / 2 + (fl / 2) * Math.sin(a)), H + (fl / 2) * Math.cos(a), 0, 0, 0, -s * a);
  }
  boxLabel(b, K, label, L, D, H, r);
  boxPrint(b, K, L, D, H);
  if (what === "floor") {
    b.put(cbox(0.45, 0.032, 0.165, 0.004), M.beige, 0, f0 + 0.084, -D / 2 + t + 0.05, 0, 1.2);   // leaning on the back wall
    plainMug(b, M, 0.13, f0, 0.09, r() * TAU);
  } else if (r() < 0.55) {
    const covers = [K.vinyl, M.charcoal, M.black];
    let x = -L / 2 + t + 0.004;
    for (let i = 0, n = r() < 0.5 ? 3 : 2; i < n; i++) {
      const sw = 0.05 + r() * 0.025;
      b.put(cbox(sw, 0.3, 0.27, 0.0025), covers[i], x + sw / 2, f0 + 0.15, 0, (r() - 0.5) * 0.04);
      x += sw + 0.003;
    }
  } else {
    b.put(box(0.297, 0.03, 0.21), M.paper, -0.03, f0 + 0.015, 0, 0.04);
    plainMug(b, M, -0.03 + (r() - 0.5) * 0.1, f0 + 0.03, (r() - 0.5) * 0.06, r() * TAU);
  }
}

/** A 5x7 frame left face down: black moulding, hardboard back, the easel leg folded flat. */
function photoFrame(b: Builder, M: Materials, x: number, z: number, a: number) {
  b.at(x, TOP, z, a, () => {
    b.put(cbox(0.13, 0.014, 0.18, 0.002), M.black, 0, 0.007, 0);
    b.put(box(0.112, 0.002, 0.162), M.card, 0, 0.0145, 0);
    b.put(box(0.035, 0.002, 0.12), M.card, 0, 0.0165, 0.01);
  });
}

/**
 * An emptied cubicle: one or two packed boxes on the desk or floor, maybe a stray item. Cubicle frame.
 * `seed` varies it; `name` is the person who used to sit there. Keeps clear of the CRT and keyboard
 * (x in [-0.26, 0.26] at the back, [-0.19, 0.34] at the front), the mouse pad, the pedestal (left, under
 * the desk) and the tower (right, under the desk): desk boxes go back-left or back-right, the floor box
 * into the knee space.
 */
export function emptiedDesk(b: Builder, M: Materials, kit: Kit, o: { seed: number; name: string }) {
  const r = rng(o.seed * 7919 + 101), K = kit.materials, NAME = o.name.toUpperCase();
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length) % a.length];
  const named = kit.labels.marker(pick([`${NAME} — DESK STUFF`, NAME, `${NAME}\nPERSONAL`, `${NAME}\nDO NOT TOSS`]));
  let first = true;
  const label = () => (first ? ((first = false), named) : kit.labels.marker(pick(["DO NOT TOSS", "FRAGILE", "MISC."])));
  const onDesk = r() < 0.8, right = r() < 0.45, deskOpen = onDesk && r() < 0.45;
  const onFloor = !onDesk || r() < 0.55, floorOpen = onFloor && onDesk && !deskOpen && r() < 0.5;
  if (onDesk) {
    const [x, z] = right ? [0.53, -0.51] : [-0.525, -0.42];
    b.at(x + (r() - 0.5) * 0.03, TOP, z + (r() - 0.5) * 0.04, (r() - 0.5) * 0.2, () => {
      if (deskOpen) openBox(b, M, K, 0.4, 0.3, 0.26, label(), r, "desk");
      else closedBox(b, M, K, 0.38 + r() * 0.04, 0.29 + r() * 0.02, 0.24 + r() * 0.06, label(), r);
    });
  }
  if (onFloor) {
    b.at(0.04 + (r() - 0.5) * 0.06, 0, -0.33, (r() - 0.5) * 0.3, () => {
      if (floorOpen) openBox(b, M, K, 0.48, 0.4, 0.34, kit.labels.marker("KEYBOARD + MUG"), r, "floor");
      else closedBox(b, M, K, 0.46, 0.4, 0.3 + r() * 0.06, label(), r);
      b.rect(0, 0, 0.48, 0.4, 0.55, 0.06);
    });
  }
  // something left behind, on the side the boxes did not take
  const [sx, sz] = onDesk && right ? [-0.5, -0.3] : [0.66, -0.16], roll = r();
  if (roll < 0.3 && !floorOpen) {
    plainMug(b, M, sx, TOP, sz, r() * TAU);
    if (r() < 0.5) coffeeRing(b, K, sx + 0.07, sz - 0.05, r() * TAU);
  } else if (roll < 0.5) photoFrame(b, M, sx, sz, r() * TAU);
  else if (roll < 0.7) coffeeRing(b, K, sx, sz, r() * TAU);
}

/** A desk somebody still works at (the prologue): a mug and some of what people keep. Cubicle frame; clear of the CRT, keyboard and mouse. */
export function livedInDesk(b: Builder, M: Materials, kit: Kit, o: { seed: number }) {
  const r = rng(o.seed * 6007 + 11), K = kit.materials;
  plainMug(b, M, -0.42 + r() * 0.08, TOP, -0.2 - r() * 0.1, r() * TAU);
  if (r() < 0.6) b.at(-0.76, TOP, -0.62, 0.02, () => binder(b, M, K, cell(PR.spineA), 0.05, K.vinyl));
  if (r() < 0.5) printouts(b, M, K, -0.6, -0.2, Math.PI / 2 + (r() - 0.5) * 0.5);
  if (r() < 0.6) photoFrame(b, M, 0.66, -0.5, (r() - 0.5) * 0.8);
  if (r() < 0.5) penCup(b, M, K, 0.72, -0.2);
}

/** The desk of somebody who never goes home (game/adam.ts): cold coffees, their rings, piles of printouts. Cubicle frame; clear of a CRT left of the middle, the keyboard and the mouse. */
export function overworkedDesk(b: Builder, M: Materials, kit: Kit) {
  const K = kit.materials;
  for (const [x, z, a] of [[0.34, -0.36, 0.4], [0.45, -0.42, 2.2], [0.055, -0.475, 0], [0.68, -0.18, 5.2], [-0.52, -0.2, 1.1]]) plainMug(b, M, x, TOP, z, a);
  for (const [x, z, a] of [[0.56, -0.3, 0], [0.6, -0.08, 2]]) coffeeRing(b, K, x, z, a);
  for (let i = 0; i < 9; i++) b.at(0, i * 0.0052, 0, 0, () => printouts(b, M, K, -0.6 + (i % 3) * 0.008, -0.52 + (i % 2) * 0.01, 0.08 * ((i * 5) % 4) - 0.1));
  for (let i = 0; i < 4; i++) b.at(0, i * 0.0052, 0, 0, () => printouts(b, M, K, 0.63, -0.55 + (i % 2) * 0.012, 0.1 * (i % 3) - 0.15));
}

/* =====================================================================
   Name plate
   ===================================================================== */

/** Folded steel channel, section in (depth, height): back plate, top and bottom returns, 4 mm front lips holding the insert. */
function channel(W: number, H: number) {
  const s = 0.0008, d = 0.004, lip = 0.004, h = H / 2;
  return flatUV(extrude([[0, -h], [d, -h], [d, -h + lip], [d - s, -h + lip], [d - s, -h + s], [s, -h + s],
    [s, h - s], [d - s, h - s], [d - s, h - lip], [d, h - lip], [d, h], [0, h]], W));
}

/**
 * The name plate at the entrance of a cubicle, on the free end of a side panel facing the aisle (+z).
 * Paired cubicles share that panel, so both their plates hang on the same end: the left cubicle's
 * ("right") above, the right cubicle's ("left") below, each centred on the trim. Cubicle frame.
 */
export function namePlate(b: Builder, M: Materials, kit: Kit, o: { name: string; role: string; side: "left" | "right" }) {
  const W = 0.12, H = 0.042, right = o.side === "right";
  b.at(right ? 0.83 : -0.83, right ? 1.14 : 1.093, END_Z, 0, () => {
    b.put(channel(W, H), M.steel, 0, 0, 0, -Math.PI / 2);
    b.put(sheet(W - 0.002, H - 0.0016, kit.labels.plate(o.name, o.role)), kit.materials.print, 0, 0, 0.0028);
  });
}
