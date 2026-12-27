import * as THREE from "three";
import { box, Builder, cyl } from "@/lib/three/builder";
import { glow } from "@/lib/three/kit";
import { paint } from "@/lib/three/paint";
import { rng } from "@/lib/three/rng";
import { CABIN, CABIN_HIGH, CABIN_LOW, ENTRY, WALL } from "./map";
import type { Elevator } from "./types";

/*
 * The elevator: two cabins with the same geometry and materials, so that a ride (ride.ts) can swap one for the
 * other while you stand in it. Nothing here is lit by the scene: its lights come from fixed sides of the world and
 * the upper cabin is turned round, so lit walls would give the swap away. Light and shine are painted on instead.
 *
 * A cabin's frame: the middle of its floor, its doors towards +z.
 */

const { w: W, d: D, h: H } = CABIN;
const { w: DW, h: DH } = ENTRY[3];
const FRONT = D / 2;                          // the front wall, on the inside
const DOOR_Z = FRONT + 0.07;                  // the middle of the doors, in the doorway
const PANEL = DW / 2 + 0.01;                  // one door panel; the extra tucks into the wall when shut
const SLIDE = DW / 2 + 0.005;                 // and this far takes all of it out of sight
const PANEL_H = 1.04, PANEL_Y = 1.62;         // the lit panels on the walls
const DISPLAY_AMBER = "#ffb02e";

/** the light that goes by in the gap between the doors while riding (ride.ts) */
export const PASSING_LIGHT = "passing light";
const door = (side: number) => `door ${side}`;

/* ---------- painted surfaces ---------- */

/** vertical brushing with one soft sheen */
const brushed = () => paint(256, 256, (g, w, h) => {
  const r = rng(12);
  g.fillStyle = "#a9aeb6"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 420; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${0.04 + r() * 0.1})` : `rgba(40,44,52,${0.03 + r() * 0.08})`;
    g.fillRect(Math.floor(r() * w), 0, 1, h);
  }
  const sheen = g.createLinearGradient(0, 0, w, 0);
  sheen.addColorStop(0.1, "rgba(255,255,255,0)");
  sheen.addColorStop(0.38, "rgba(255,255,255,0.3)");
  sheen.addColorStop(0.7, "rgba(255,255,255,0)");
  g.fillStyle = sheen; g.fillRect(0, 0, w, h);
});

/** round the handrail: bright on top, dark underneath */
const tube = () => paint(128, 4, (g, w, h) => {
  const around = g.createLinearGradient(0, 0, w, 0);
  for (const [at, color] of [[0, "#9aa0a9"], [0.25, "#f4f6f8"], [0.4, "#b7bcc4"], [0.75, "#4a4f58"], [1, "#9aa0a9"]] as const) around.addColorStop(at, color);
  g.fillStyle = around; g.fillRect(0, 0, w, h);
});

const lamp = () => paint(128, 256, (g, w, h) => {
  const soft = g.createRadialGradient(w / 2, h * 0.42, 10, w / 2, h * 0.42, h * 0.68);
  soft.addColorStop(0, "#fffaf0");
  soft.addColorStop(0.6, "#f8ecd6");
  soft.addColorStop(1, "#e6d8bd");
  g.fillStyle = soft; g.fillRect(0, 0, w, h);
});

/** dark stone, with the ceiling light on it */
const stone = () => paint(256, 256, (g, w, h) => {
  const r = rng(7);
  g.fillStyle = "#262a31"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1600; i++) {
    g.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.25)";
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
  const shine = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.6);
  shine.addColorStop(0, "rgba(255,238,205,0.14)");
  shine.addColorStop(1, "rgba(255,238,205,0)");
  g.fillStyle = shine; g.fillRect(0, 0, w, h);
});

/** the faces of the buttons 1-12, four to a row; 12 is where you are going: lit */
const numbers = () => paint(512, 384, g => {
  g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "bold 60px Arial, sans-serif";
  for (let n = 1; n <= 12; n++) {
    const x = ((n - 1) % 4) * 128, y = Math.floor((n - 1) / 4) * 128, lit = n === 12;
    g.fillStyle = lit ? "#fff0cc" : "#6b717b"; g.fillRect(x, y, 128, 128);
    g.fillStyle = lit ? DISPLAY_AMBER : "#d3d7dd";
    g.beginPath(); g.arc(x + 64, y + 64, 52, 0, Math.PI * 2); g.fill();
    g.fillStyle = lit ? "#2e1c00" : "#1c222c";
    g.fillText(String(n), x + 64, y + 68);
  }
});

const streak = () => paint(32, 128, g => {
  g.translate(16, 64); g.scale(1, 4);
  const soft = g.createRadialGradient(0, 0, 0, 0, 0, 16);
  soft.addColorStop(0, "rgba(255,240,210,1)");
  soft.addColorStop(1, "rgba(255,240,210,0)");
  g.fillStyle = soft; g.fillRect(-16, -16, 32, 32);
});

function showFloor(screen: THREE.CanvasTexture, text: string) {
  const c = screen.image as HTMLCanvasElement, g = c.getContext("2d")!;
  g.fillStyle = "#0b0d11"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = DISPLAY_AMBER;
  g.font = "bold 58px Arial, sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, c.width / 2, c.height / 2 + 3);
  screen.needsUpdate = true;
}

function cabinMaterials() {
  const textures = { steel: brushed(), tube: tube(), lamp: lamp(), stone: stone(), numbers: numbers(), streak: streak(), screen: paint(256, 80, () => {}) };
  const warm = (v: number, map: THREE.Texture, green = 0.94, blue = 0.82) => {
    const m = glow(v, map);
    m.color.multiply(new THREE.Color(1, green, blue));
    return m;
  };
  const M = {
    steel:  glow(1.1, textures.steel),                     // the doors
    dim:    warm(0.9, textures.steel, 0.97, 0.93),         // walls and ceiling, in the panels' light
    bright: glow(1.35, textures.steel),                    // frames and trim
    rail:   glow(1.1, textures.tube),
    light:  warm(1.38, textures.lamp),
    floor:  glow(1.8, textures.stone),
    dark:   new THREE.MeshBasicMaterial({ color: 0x14171c }),
    button: glow(1, textures.numbers),
    lit:    warm(1.5, textures.numbers),
    screen: glow(1.35, textures.screen),
    streak: new THREE.MeshBasicMaterial({ map: textures.streak, color: new THREE.Color(1.6, 1.5, 1.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
  return { M, textures };
}
type Materials = ReturnType<typeof cabinMaterials>["M"];

/* ---------- the cabin ---------- */

/** A back or side wall in its own frame (x along it, z out of it into the cabin). `rail`: the handrail's middle. */
function wall(b: Builder, M: Materials, len: number, rail: number) {
  b.put(new THREE.PlaneGeometry(len, H), M.dim, 0, H / 2, 0);
  b.put(box(len, 0.1, 0.012), M.dark, 0, 0.05, 0.006);
  const long = len - 0.35;
  b.put(cyl(0.022, 0.022, long, 12), M.rail, rail, 0.95, 0.07, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]) b.put(cyl(0.011, 0.011, 0.066, 8), M.bright, rail + s * (long / 2 - 0.08), 0.95, 0.033, 0, Math.PI / 2);
  const gap = 0.07, pw = (len - 3 * gap) / 2;
  for (const s of [-1, 1]) {
    const x = s * (pw + gap) / 2;
    b.put(new THREE.PlaneGeometry(pw, PANEL_H), M.light, x, PANEL_Y, 0.004);
    for (const e of [-1, 1]) {
      b.put(box(pw + 0.025, 0.025, 0.016), M.bright, x, PANEL_Y + e * PANEL_H / 2, 0.008);
      b.put(box(0.025, PANEL_H - 0.025, 0.016), M.bright, x + e * pw / 2, PANEL_Y, 0.008);
    }
  }
}

/** The wall with the doorway in it, and the little depth between it and the doors. */
function front(b: Builder, M: Materials) {
  const jamb = (W - DW) / 2;
  for (const s of [-1, 1]) {
    b.put(new THREE.PlaneGeometry(jamb, H), M.dim, s * (W - jamb) / 2, H / 2, FRONT, Math.PI);
    b.put(new THREE.PlaneGeometry(0.05, DH), M.dim, s * DW / 2, DH / 2, FRONT + 0.025, -s * Math.PI / 2);
    b.put(box(0.025, DH, 0.012), M.bright, s * (DW / 2 + 0.0125), DH / 2, FRONT - 0.006);
  }
  b.put(new THREE.PlaneGeometry(DW, H - DH), M.dim, 0, (H + DH) / 2, FRONT, Math.PI);
  b.put(new THREE.PlaneGeometry(DW, 0.05), M.dim, 0, DH, FRONT + 0.025, 0, Math.PI / 2);
  b.put(box(DW + 0.05, 0.025, 0.012), M.bright, 0, DH + 0.0125, FRONT - 0.006);
}

/** a button face's own square of the numbers sheet */
function face(n: number, r: number) {
  const g = new THREE.CircleGeometry(r, 16), uv = g.attributes.uv;
  const col = (n - 1) % 4, row = Math.floor((n - 1) / 4);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (col + uv.getX(i)) / 4, 1 - (row + 1 - uv.getY(i)) / 3);
  return g;
}

/** Beside the door: 12 on top and lit, 1 at the bottom, the rest in pairs, the lower number on your left. */
function buttons(b: Builder, M: Materials) {
  const x = -(DW / 2 + 0.0875), z = FRONT - 0.012;       // on the jamb, clear of the doorway's trim
  b.put(box(0.11, 0.46, 0.012), M.bright, x, 1.3, FRONT - 0.006);
  const button = (n: number, dx: number, y: number, r: number) => {
    b.put(new THREE.CylinderGeometry(r, r, 0.01, 16, 1, true), M.dim, x + dx, y, z - 0.005, 0, Math.PI / 2);
    b.put(face(n, r), n === 12 ? M.lit : M.button, x + dx, y, z - 0.01, Math.PI);
  };
  button(12, 0, 1.46, 0.027);
  for (let n = 2; n < 12; n++) button(n, n % 2 ? -0.027 : 0.027, 1.2 + Math.floor((n - 2) / 2) * 0.047, 0.018);
  button(1, 0, 1.135, 0.027);
}

/** A floor display: its dark box and the shared screen, facing -z (`ry` PI) or +z (0). */
function display(b: Builder, M: Materials, y: number, z: number, deep: number, ry: number, size: number) {
  const out = ry ? -1 : 1;
  b.put(box(size + 0.06, size * 0.3125 + 0.035, deep), M.dark, 0, y, z + out * deep / 2);
  b.put(new THREE.PlaneGeometry(size, size * 0.3125), M.screen, 0, y, z + out * (deep + 0.0015), ry);
}

function buildCabin(M: Materials) {
  const cabin = new THREE.Group(), b = new Builder();
  b.at(0, 0, -D / 2, 0, () => wall(b, M, W, 0));
  b.at(-W / 2, 0, 0, Math.PI / 2, () => wall(b, M, D, 0.075));       // the side rails stop short of the buttons
  b.at(W / 2, 0, 0, -Math.PI / 2, () => wall(b, M, D, -0.075));
  front(b, M);
  buttons(b, M);
  display(b, M, DH + 0.1, FRONT, 0.012, Math.PI, 0.36);              // over the doors, inside
  display(b, M, 2.4, FRONT + WALL, 0.056, 0, 0.4);                   // and on the room's wall, proud of what clads it

  // the floor, and the sill across the doorway with the doors' track in it
  b.put(new THREE.PlaneGeometry(W, D), M.floor, 0, 0, 0, 0, -Math.PI / 2);
  b.put(box(DW, 0.026, WALL), M.dim, 0, -0.007, FRONT + WALL / 2);
  b.put(box(DW, 0.002, 0.012), M.dark, 0, 0.006, DOOR_Z);
  b.bake(cabin);

  // The ceiling counts as moving so that the collision grid skips it: the camera could not be in here under it.
  const ceiling = new THREE.Group();
  ceiling.userData.moves = true;
  b.put(new THREE.PlaneGeometry(W, D), M.dim, 0, H, 0, 0, Math.PI / 2);
  b.put(new THREE.PlaneGeometry(0.9, 0.9), M.light, 0, H - 0.004, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]) {
    b.put(box(0.95, 0.012, 0.025), M.bright, 0, H - 0.006, s * 0.45);
    b.put(box(0.025, 0.012, 0.875), M.bright, s * 0.4625, H - 0.006, 0);
  }
  b.bake(ceiling);
  cabin.add(ceiling);

  for (const s of [-1, 1]) {
    const panel = new THREE.Group();
    panel.name = door(s);
    panel.userData.moves = true;
    b.put(box(PANEL, DH + 0.004, 0.04), M.steel, 0, 0.006 + (DH + 0.004) / 2, 0);
    b.put(box(0.004, DH, 0.042), M.dark, -s * (PANEL / 2 - 0.002), 0.008 + DH / 2, 0);   // the seam where they meet
    b.bake(panel);
    panel.position.z = DOOR_Z;
    cabin.add(panel);
  }

  const light = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.5), M.streak);
  light.name = PASSING_LIGHT;
  light.userData.moves = true;
  light.rotation.y = Math.PI;
  light.position.set(0, DH / 2, DOOR_Z - 0.022);
  light.visible = false;
  cabin.add(light);

  cabin.traverse(o => { o.castShadow = o.receiveShadow = false; });
  return cabin;
}

export function createElevator(): Elevator {
  const { M, textures } = cabinMaterials();
  const low = buildCabin(M), high = low.clone();                     // a clone shares geometry and materials
  low.position.set(CABIN_LOW.x, 0, CABIN_LOW.z);
  high.position.set(CABIN_HIGH.x, 0, CABIN_HIGH.z);
  high.rotation.y = Math.PI;

  const panels = (cabin: THREE.Group) => [-1, 1].map(s => ({ s, panel: cabin.getObjectByName(door(s))! }));
  const doors = { low: panels(low), high: panels(high) };
  const setDoors = (which: "low" | "high", open: number) => {
    const k = Math.min(1, Math.max(0, open));
    for (const { s, panel } of doors[which]) panel.position.x = s * (PANEL / 2 + SLIDE * k);
  };
  let shown = "";
  const floor = (text: string) => {
    if (text === shown) return;
    shown = text;
    showFloor(textures.screen, text);
  };
  setDoors("low", 0);
  setDoors("high", 1);
  floor("1");

  return {
    low, high,
    materials: Object.values(M),
    textures: Object.values(textures),
    setDoors,
    floor,
    dispose() {
      low.traverse(o => (o as THREE.Mesh).geometry?.dispose());      // the upper cabin's are the same ones
      for (const m of Object.values(M)) m.dispose();
      for (const t of Object.values(textures)) t.dispose();
    },
  };
}
