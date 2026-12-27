import * as THREE from "three";
import type { OfficeStage } from "@/lib/office/engine";
import { curvedScreen, SCREEN_SIZE } from "@/lib/office/props/crt";
import { type DoorName, hinge, LEAF } from "@/lib/office/props/walls";
import { LIGHTS, ROOM } from "@/lib/office/world";
import { box, Builder, V } from "@/lib/three/builder";
import { glow } from "@/lib/three/kit";
import { paint } from "@/lib/three/paint";
import { drawLogo } from "@/lib/three/prints";
import { rng } from "@/lib/three/rng";

/*
 * Everything in the office the prologue moves or changes, apart from the people: what is on the monitors,
 * the ceiling lights, ADAM's banner, the doors to the stairwell and to room 1.
 */

/** What a monitor shows. `write` is the one that types (one at a time, for close-ups). */
export type Picture = "code" | "sheet" | "mail" | "adam" | "logo" | "off" | "write";
const W = 512, H = 384;

const CODE = `def total(invoices):
    s = 0
    for inv in invoices:
        s += inv.amount
    return s

def late(invoices, today):
    out = []
    for inv in invoices:
        if inv.due < today:
            out.append(inv)
    return out

def report(name):
    rows = load(name)
    print("invoices:", len(rows))
    print("total:", total(rows))
    for inv in late(rows, now()):
        print("late:", inv.client)

for month in MONTHS:
    report(month + ".csv")
`.split("\n");

const code = (mono: string) => paint(W, H * 2, (g, w, h) => {
  g.fillStyle = "#0b0b0a"; g.fillRect(0, 0, w, h);
  g.font = `31px ${mono}`; g.textBaseline = "top";
  const step = h / 24;
  for (let i = 0; i < 24; i++) { g.fillStyle = /^\s*(def|for|if|return)/.test(CODE[i] ?? "") ? "#ffd27a" : "#e09a35"; g.fillText(CODE[i] ?? "", 22, i * step + 2); }
});
const sheet = (sans: string) => paint(W, H, (g, w, h) => {
  const r = rng(12);
  g.fillStyle = "#c9c7bf"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#f6f5f0"; g.fillRect(8, 48, w - 16, h - 56);
  g.fillStyle = "#4a6a52"; g.fillRect(8, 8, w - 16, 32);
  g.fillStyle = "#fff"; g.font = `700 18px ${sans}`; g.textBaseline = "middle"; g.fillText("invoices", 20, 25);
  g.font = `500 15px ${sans}`;
  for (let row = 0; row < 12; row++) for (let c = 0; c < 5; c++) {
    const x = 8 + c * 99, y = 48 + row * 27;
    g.strokeStyle = "#cfcdc6"; g.strokeRect(x, y, 99, 27);
    g.fillStyle = row ? "#33352f" : "#1f4f30";
    g.fillText(row ? (c ? String(Math.floor(r() * 9000 + 100)) : `client ${row}`) : ["name", "jan", "feb", "mar", "total"][c], x + 9, y + 15);
  }
});
const mail = (sans: string) => paint(W, H, (g, w, h) => {
  const r = rng(5);
  g.fillStyle = "#b9bcc4"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#fbfbf9"; g.fillRect(8, 40, 150, h - 48); g.fillRect(166, 40, w - 174, h - 48);
  g.fillStyle = "#6b4a7d"; g.fillRect(8, 8, w - 16, 26);
  g.fillStyle = "rgba(40,42,50,0.55)";
  for (let i = 0; i < 10; i++) { g.fillRect(18, 54 + i * 32, 60 + r() * 60, 6); g.fillRect(18, 65 + i * 32, 80 + r() * 40, 4); }
  for (let i = 0; i < 13; i++) g.fillRect(180, 86 + i * 20, 180 + r() * 120, 5);
  g.fillStyle = "#20222a"; g.font = `700 20px ${sans}`; g.fillText("Lunch on Friday?", 180, 68);
});
const adam = (sans: string) => paint(W, H, (g, w, h) => {
  g.fillStyle = "#0f2c66"; g.fillRect(0, 0, w, h);
  drawLogo(g, w / 2, 128, 128);
  g.fillStyle = "#fff"; g.textAlign = "center";
  g.font = `800 64px ${sans}`; g.fillText("ADAM", w / 2, 268);
  g.fillStyle = "#9cc8ff"; g.font = `500 26px ${sans}`; g.fillText("here to help", w / 2, 314);
});
/** what a monitor shows once nobody works at it any more */
const logo = (sans: string) => paint(W, H, (g, w, h) => {
  g.fillStyle = "#0f2c66"; g.fillRect(0, 0, w, h);
  drawLogo(g, w / 2, 160, 190);
  g.fillStyle = "#fff"; g.textAlign = "center";
  g.font = `800 44px ${sans}`; g.fillText("ARTIFICIALSLOP", w / 2, 316);
});

/** The monitor that writes by itself, letter by letter. */
function createTypewriter(sans: string, mono: string) {
  const texture = paint(640, 480, () => {}), g = (texture.image as HTMLCanvasElement).getContext("2d")!;
  let lines: string[] = [], n = 0, shown = -1, cps = 14, blue = true;
  function draw() {
    let left = Math.floor(n);
    if (left === shown) return;
    shown = left;
    g.fillStyle = blue ? "#0f2c66" : "#0b0b0a"; g.fillRect(0, 0, 640, 480);
    g.textBaseline = "top"; g.textAlign = "left";
    if (blue) drawLogo(g, 76, 74, 76);
    g.fillStyle = blue ? "#fff" : "#e09a35";
    g.font = blue ? `800 48px ${sans}` : `36px ${mono}`;
    const x0 = blue ? 44 : 26, y0 = blue ? 146 : 14, lh = blue ? 60 : 37, from = Math.max(0, blue ? 0 : lines.length - 100);
    // code runs off the bottom: keep the line being written in sight
    let at = 0, rest = left;
    while (at < lines.length - 1 && rest > lines[at].length) rest -= lines[at++].length;
    const top = blue ? from : Math.max(0, at - 11);
    lines.forEach((l, i) => {
      const part = l.slice(0, Math.max(0, left));
      left -= l.length;
      if (i < top) return;
      const y = y0 + (i - top) * lh;
      g.fillText(part, x0, y);
      if (i === at) g.fillRect(x0 + g.measureText(part).width + 4, y + 4, blue ? 22 : 16, lh - (blue ? 14 : 8));
    });
    texture.needsUpdate = true;
  }

  /* a broken picture: strips of it slide sideways, the colours come apart, and in between it is already the other text */
  const FRAME = 0.045;
  let broken: { from: string[]; to: string[]; t: number; dur: number; next: number } | null = null;
  const all = () => lines.join("").length, some = (a: number, b: number) => a + Math.random() * (b - a);
  function tear(b: NonNullable<typeof broken>) {
    lines = Math.random() < b.t / b.dur ? b.to : b.from;
    n = all(); shown = -1;
    draw();
    const c = texture.image as HTMLCanvasElement;
    g.globalCompositeOperation = "lighter";
    for (const [dx, colour] of [[-some(5, 14), "#ff1f4b"], [some(5, 14), "#12d9ff"]] as const) { g.fillStyle = colour; lines.forEach((l, i) => g.fillText(l, 44 + dx, 146 + i * 60)); }
    g.globalCompositeOperation = "source-over";
    for (let i = 0; i < 9; i++) { const y = some(0, 450), h = some(8, 52); g.drawImage(c, 0, y, 640, h, some(-110, 110), y, 640, h); }
    for (let i = 0; i < 4; i++) { g.fillStyle = ["#12d9ff", "#ff1f4b", "#fff"][i % 3]; g.fillRect(some(0, 560), some(0, 470), some(30, 220), some(3, 12)); }
    if (Math.random() < 0.2) { g.fillStyle = "rgba(0,0,0,0.7)"; g.fillRect(0, 0, 640, 480); }
  }

  return {
    texture,
    /** the text on it breaks up for `seconds` and comes back as `to` (blue pictures only) */
    glitch(to: string[], seconds: number) { broken = { from: lines, to, t: 0, dur: seconds, next: 0 }; },
    /** `typed`: this many letters are there already */
    write(text: string[], o: { cps?: number; blue?: boolean; typed?: number } = {}) { broken = null; lines = text; n = o.typed ?? 0; shown = -1; cps = o.cps ?? 14; blue = o.blue ?? true; draw(); },
    update(dt: number) {
      if (broken) {
        const b = broken;
        b.t += dt;
        if (b.t >= b.dur) { broken = null; lines = b.to; n = all(); shown = -1; draw(); }
        else if (b.t >= b.next) { b.next = b.t + FRAME; tear(b); }
        return;
      }
      if (!lines.length) return;
      n = Math.min(all(), n + dt * cps);
      draw();
    },
  };
}

const stairwell = () => paint(128, 256, (g, w, h) => {
  const d = g.createLinearGradient(0, 0, 0, h);
  d.addColorStop(0, "#0c0e11"); d.addColorStop(0.75, "#181b20"); d.addColorStop(1, "#24272c");
  g.fillStyle = d; g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(150,160,170,0.16)"; g.lineWidth = 3;            // a handrail going down
  g.beginPath(); g.moveTo(w * 0.2, h * 0.5); g.lineTo(w, h * 0.72); g.stroke();
});

/** the lobby of the restricted wing (lib/game/rooms.ts, room 1): white walls, shiny tiles, the lights on */
const lobby = () => paint(128, 256, (g, w, h) => {
  const x0 = w * 0.3, x1 = w * 0.74, y0 = h * 0.24, y1 = h * 0.66;            // its far wall
  const area = (c: string, ...p: number[]) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.fill(); };
  area("#b9bdc2", 0, 0, w, 0, x1, y0, x0, y0);
  area("#f4f6f8", w * 0.3, 0, w * 0.72, 0, w * 0.6, y0 * 0.8, w * 0.42, y0 * 0.8);      // a ceiling light
  area("#9ea3aa", 0, 0, x0, y0, x0, y1, 0, h);
  area("#aab0b7", w, 0, x1, y0, x1, y1, w, h);
  area("#878d95", 0, h, x0, y1, x1, y1, w, h);
  area("#a9afb6", w * 0.32, h, w * 0.43, y1, w * 0.6, y1, w * 0.72, h);                 // and its reflection on the floor
  area("#c3c7cc", x0, y0, x1, y0, x1, y1, x0, y1);
  area("#10203d", x0 + 6, y0, x1 - 6, y0, x1 - 6, y1, x0 + 6, y1);
  area("#c6d2dc", x0 + 13, y0 + 24, x1 - 13, y0 + 24, x1 - 13, y1, x0 + 13, y1);        // the glass doors
  g.fillStyle = "#4b5665"; g.fillRect((x0 + x1) / 2 - 1, y0 + 24, 2, y1 - y0 - 24);
});

export function createSet(stage: OfficeStage) {
  const { scene, staffed, fonts, materials: M, lights } = stage;

  /* ---------- monitors ---------- */
  const maps = { code: code(fonts.mono), sheet: sheet(fonts.sans), mail: mail(fonts.sans), adam: adam(fonts.sans), logo: logo(fonts.sans) };
  const typewriter = createTypewriter(fonts.sans, fonts.mono), black = new THREE.MeshBasicMaterial({ color: 0x050607 });
  maps.code.wrapT = THREE.RepeatWrapping;
  const glass = curvedScreen(SCREEN_SIZE.w, SCREEN_SIZE.h, 0.01);
  const flat = { sheet: glow(0.85, maps.sheet), mail: glow(0.85, maps.mail), adam: glow(1.35, maps.adam), logo: glow(1.35, maps.logo), off: black, write: glow(1.3, typewriter.texture) };
  const scrolls: { map: THREE.Texture; next: number; r: () => number }[] = [];
  const monitors = staffed.desks.map((d, i) => {
    const map = maps.code.clone(), r = rng(i * 31 + 7);              // the same picture, each at its own line
    map.repeat.y = 0.5;
    map.offset.y = Math.floor(r() * 24) / 24;
    scrolls.push({ map, next: r() * 2, r });
    const mesh = new THREE.Mesh(glass, black as THREE.Material);
    mesh.position.copy(d.screen);
    scene.add(mesh);
    return { mesh, code: glow(1.05, map) };
  });
  const show = (i: number, p: Picture) => { monitors[i].mesh.material = p === "code" ? monitors[i].code : flat[p]; };
  // each picture is on some monitor while the office gets ready, so all of them are on the GPU before the film
  const all: Picture[] = ["code", "sheet", "mail", "adam", "logo", "write", "off"];
  monitors.forEach((_, i) => show(i, all[i % all.length]));

  /* ---------- ceiling lights: a dark sheet over each lit panel, and less light in the room ---------- */
  const lampGeo = new THREE.PlaneGeometry(0.552, 1.152), dark = new THREE.MeshBasicMaterial({ color: 0x15171a });
  const lamps = LIGHTS.xs.flatMap(x => LIGHTS.zs.map(z => {
    const mesh = new THREE.Mesh(lampGeo, dark);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, ROOM.h - 0.016, z);                       // between the lit face and the louvre's blades
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  }));
  const full = { ceiling: lights.ceiling.intensity, sky: lights.sky.intensity, floor: M.carpet.lightMapIntensity, ceil: M.ceil.lightMapIntensity };
  let level = 1, goal = 1;
  function lit() {
    lights.ceiling.intensity = full.ceiling * (0.12 + 0.88 * level);
    lights.sky.intensity = full.sky * (0.4 + 0.6 * level);
    M.carpet.lightMapIntensity = full.floor * (0.1 + 0.9 * level);
    M.ceil.lightMapIntensity = full.ceil * (0.07 + 0.93 * level);
  }
  const count = () => lamps.filter(l => !l.visible).length / lamps.length;

  /* ---------- the doors: narrower and narrower is what a door swinging away from you looks like ---------- */
  const opening = new THREE.PlaneGeometry(LEAF.w, LEAF.h).translate(-LEAF.w / 2, LEAF.h / 2 + 0.005, 0);
  const doorway = (name: DoorName, beyond: THREE.Texture) => {
    const hole = new THREE.Mesh(opening, new THREE.MeshBasicMaterial({ map: beyond })), { z, ry } = hinge(name);
    hole.position.set(ROOM.x1 - 0.003, 0, z);
    hole.rotation.y = ry;
    scene.add(hole);
    return { hole, beyond, leaf: staffed.doors[name], open: 0, goal: 0 };
  };
  const doors = { exit: doorway("exit", stairwell()), room1: doorway("room1", lobby()) }, doorways = Object.values(doors);

  /* ---------- the banner ---------- */
  let drop = -1;                                    // seconds since it was let go; -1: rolled up
  const UNROLL = 0.55;
  function hang() {
    const t = drop < 0 ? 0 : Math.min(1, drop / UNROLL);
    staffed.banner.visible = t > 0;
    staffed.banner.scale.y = Math.max(0.02, t * t);
    staffed.banner.rotation.x = drop > UNROLL ? Math.sin((drop - UNROLL) * 7) * 0.13 * Math.exp(-(drop - UNROLL) * 1.6) : 0;
  }
  hang();

  return {
    show, typewriter,
    showAll(p: (i: number) => Picture) { monitors.forEach((_, i) => show(i, p(i))); },
    /** the ceiling light closest to (x, z) that is still on goes out */
    lampOff(x: number, z: number) {
      const l = lamps.filter(l => !l.visible).sort((a, b) => Math.hypot(a.position.x - x, a.position.z - z) - Math.hypot(b.position.x - x, b.position.z - z))[0];
      if (l) l.visible = true;
      goal = count();
    },
    /** only the lights this keeps are on; the room follows at once */
    lampsOn(keep: (x: number, z: number) => boolean) {
      for (const l of lamps) l.visible = !keep(l.position.x, l.position.z);
      goal = level = count();
      lit();
    },
    door(name: DoorName, open: boolean, now = false) { const d = doors[name]; d.goal = open ? 1 : 0; if (now) d.open = d.goal; },
    /** let ADAM's banner down, or have it hang there already, or not yet */
    banner(how: "up" | "drop" | "down") { drop = how === "up" ? -1 : how === "drop" ? 0 : 99; hang(); },
    news(v: boolean) { staffed.news.visible = v; },

    update(dt: number) {
      typewriter.update(dt);
      for (const s of scrolls) if ((s.next -= dt) < 0) { s.map.offset.y -= 1 / 24; s.next = 0.5 + s.r() * 2.5; }
      if (level !== goal) { level += (goal - level) * (1 - Math.exp(-dt * 9)); if (Math.abs(level - goal) < 0.002) level = goal; lit(); }
      for (const d of doorways) {
        d.open += (d.goal - d.open) * (1 - Math.exp(-dt * 6));
        d.leaf.scale.x = Math.max(0.06, Math.cos(d.open * 1.5));
      }
      if (drop >= 0 && drop < 9) { drop += dt; hang(); }
    },
    dispose() {
      scene.remove(...doorways.map(d => d.hole), ...lamps, ...monitors.map(m => m.mesh));
      for (const o of [glass, lampGeo, dark, black, opening, ...doorways.flatMap(d => [d.hole.material, d.beyond]), typewriter.texture, ...Object.values(maps), ...Object.values(flat),
        ...monitors.flatMap(m => [m.code, m.code.map!])]) o.dispose();
    },
  };
}

/** A cardboard box with somebody's things in it. Origin: the middle of its underside. */
export function thingsBox(M: OfficeStage["materials"]) {
  const b = new Builder(), g = new THREE.Group(), w = 0.38, h = 0.24, d = 0.28, t = 0.006;
  b.put(box(w, t, d), M.card, 0, t / 2, 0);
  for (const s of [-1, 1]) { b.put(box(w, h, t), M.card, 0, h / 2, (s * d) / 2); b.put(box(t, h, d), M.card, (s * w) / 2, h / 2, 0); }
  b.put(box(0.05, 0.3, 0.22), M.charcoal, -0.13, 0.17, 0, 0, 0, 0.06);        // a binder
  b.put(box(0.17, 0.2, 0.014), M.black, 0.04, 0.2, -0.05, 0.2, -0.2);         // a framed photo, from behind
  b.put(box(0.3, 0.02, 0.12), M.beige, 0.03, 0.24, 0.07, 0.1, 0.25, 0.1);     // a keyboard
  b.bake(g);
  g.traverse(o => { o.castShadow = o.receiveShadow = false; });
  return g;
}

/** The soft dark spot under somebody's feet. */
export function footBlob() {
  const map = paint(64, 64, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(0,0,0,0.5)"); r.addColorStop(0.5, "rgba(0,0,0,0.25)"); r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.rotation.x = -Math.PI / 2;
  m.position.copy(V(0, 0.002, 0));
  return m;
}
