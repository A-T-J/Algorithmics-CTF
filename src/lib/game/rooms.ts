import * as THREE from "three";
import { floorMaps, verticalAO } from "@/lib/three/bake";
import { box, Builder, cyl, lathe, rbox, V } from "@/lib/three/builder";
import { ceilingLights, chair, glow, plant, std, type Kit } from "@/lib/three/kit";
import { paint } from "@/lib/three/paint";
import { adamBanner, sign, synergyPoster, wordmark } from "@/lib/three/prints";
import type { Surfaces } from "@/lib/three/surfaces";

/*
 * The four rooms of Artificialslop's restricted wing, one scene each, so every camera only
 * pays for its own lights. Every room shares a shell: back wall at z0, left wall at x0, and
 * the security camera high in the far right corner.
 */

const R = { x0: -2.6, x1: 3.4, z0: -1, z1: 4, h: 2.7 };
const RW = R.x1 - R.x0, RD = R.z1 - R.z0, CX = (R.x0 + R.x1) / 2, CZ = (R.z0 + R.z1) / 2;
const ON_WALL = R.z0 + 0.002;

export interface Room {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** the one shadow-casting light; its shadow map is redrawn only when something moves */
  light: THREE.SpotLight;
  /** where AlgoBot comes in, and where he stands to work the keypad */
  enter: THREE.Vector3;
  stand: THREE.Vector3;
  /** 0 = locked, 1 = cracked (doors open, lasers off) */
  setOpen(t: number): void;
  tick(t: number, live: boolean): void;
}

type Materials = ReturnType<typeof roomMaterials>["M"];
interface Ctx { b: Builder; M: Materials; K: Kit; scene: THREE.Scene }
interface Spec {
  floor: THREE.MeshStandardMaterial;
  /** x of the keypad on the back wall */
  keypad: number;
  setOpen?(t: number): void;
  tick?(t: number): void;
}

/* =====================================================================
   Materials and printed things, shared by all four rooms
   ===================================================================== */
function rackFace() {
  const units = (fn: (y: number, u: number) => void) => { for (let u = 0; u < 14; u++) fn(8 + u * 17, u); };
  const map = paint(96, 256, g => {
    g.fillStyle = "#14181e"; g.fillRect(0, 0, 96, 256);
    units(y => {
      g.fillStyle = "#262c35"; g.fillRect(6, y, 84, 15);
      g.fillStyle = "#1a1f26"; for (let x = 30; x < 86; x += 4) g.fillRect(x, y + 3, 2, 9);      // vents
    });
  });
  const leds = paint(96, 256, g => {
    g.fillStyle = "#000"; g.fillRect(0, 0, 96, 256);
    units((y, u) => {
      g.fillStyle = u % 5 === 3 ? "#ffb02e" : "#39d98a"; g.fillRect(10, y + 6, 4, 3);
      g.fillStyle = "#4aa8ff"; if (u % 3) g.fillRect(17, y + 6, 4, 3);
    });
  });
  return { map, leds };
}

function roomMaterials(S: Surfaces) {
  const n = (v: number) => new THREE.Vector2(v, v);
  const aoWall = verticalAO(0.4, 0.18);
  const rack = rackFace();
  const P = {
    wordmark: wordmark(), adam: adamBanner(), synergy: synergyPoster(), rack: rack.map, leds: rack.leds,
    restricted: sign(["RESTRICTED AREA", "Authorized staff only"], { accent: "#c62828" }),
    server: sign(["SERVER ROOM 2", "Badge and code required"], { accent: "#1f5fd6" }),
    floor: sign(["12  EXECUTIVE", "Floor display"], { w: 384, h: 112, bg: "#0b1220", fg: "#ffb02e" }),
    core: sign(["ADAM", "Core systems · Do not disturb"], { w: 640, h: 160, bg: "#10203d", fg: "#fff", accent: "#5fb3ff" }),
  };
  const rackMat = () => std({ map: P.rack, emissive: 0xffffff, emissiveMap: P.leds, emissiveIntensity: 1.4, roughness: 0.5, metalness: 0.3 });
  const M = {
    wall:     std({ ...S.get("wall", RW, R.h), normalScale: n(0.5), color: 0xf1f2f4, roughness: 0.9, aoMap: aoWall }),
    ceil:     std({ ...S.get("ceiling", RW / 0.6, RD / 0.6), normalScale: n(0.8), roughness: 1 }),
    tiles:    std({ ...S.get("tiles", RW / 1.2, RD / 1.2), roughness: 0.16 }),
    carpet:   std({ ...S.get("carpet", RW, RD), normalScale: n(0.9), color: 0x5d6878, roughness: 1 }),
    stone:    std({ ...S.get("tiles", 1.5, 2), color: 0x4c535d, roughness: 0.18 }),
    steel:    std({ ...S.get("brushed", 1), normalScale: n(0.4), color: 0xdfe3e8, metalness: 0.9, roughness: 0.32 }),
    navy:     std({ color: 0x10203d, roughness: 0.45 }),
    frosted:  std({ color: 0xe4ebf1, roughness: 0.2, emissive: 0xaebfcf, emissiveIntensity: 0.25 }),
    black:    std({ color: 0x15181d, roughness: 0.4, metalness: 0.2 }),
    keycap:   std({ color: 0xd9dde2, roughness: 0.35, metalness: 0.4 }),
    base:     std({ color: 0x2b2f35, roughness: 0.6 }),
    wood:     std({ color: 0x8a6b4e, roughness: 0.55 }),
    behind:   std({ color: 0x252b33, roughness: 0.8 }),
    poster:   std({ map: P.synergy, roughness: 0.6 }),
    restricted: std({ map: P.restricted, roughness: 0.5 }),
    server:   std({ map: P.server, roughness: 0.5 }),
    rackA:    rackMat(),
    rackB:    rackMat(),
    screen:   glow(1.6),
    cabin:    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.35, 1.1) }),
    logo:     glow(1.5, P.wordmark),
    tv:       glow(1.1, P.adam),
    display:  glow(1.4, P.floor),
    core:     glow(1.3, P.core),
    laser:    new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.3, 0.25) }),
    halo:     new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.1, 0.08), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
  return { M, textures: [aoWall, ...Object.values(P)] };
}

/* =====================================================================
   Pieces every room uses
   ===================================================================== */
function shell({ b, M, K }: Ctx) {
  b.put(new THREE.PlaneGeometry(RW, R.h), M.wall, CX, R.h / 2, R.z0);
  b.put(new THREE.PlaneGeometry(RD, R.h), M.wall, R.x0, R.h / 2, CZ, Math.PI / 2);
  b.put(new THREE.PlaneGeometry(RD, R.h), M.wall, R.x1, R.h / 2, CZ, -Math.PI / 2);
  b.put(new THREE.PlaneGeometry(RW, R.h), M.wall, CX, R.h / 2, R.z1, Math.PI);
  b.put(box(RW, 0.08, 0.015), M.base, CX, 0.04, R.z0 + 0.008);
  b.put(box(0.015, 0.08, RD), M.base, R.x0 + 0.008, 0.04, CZ);
  ceilingLights(b, K, [-1.2, 1.6], [0.2, 2.6], R.h);
}

/** Badge reader and keypad on the back wall. Returns its LED, which blinks while the room is live. */
function keypad({ b, M }: Ctx, x: number, y = 1.3) {
  const led = glow(0.4);
  b.at(x, y, R.z0 + 0.02, 0, () => {
    b.put(rbox(0.16, 0.25, 0.04, 0.012), M.black);
    b.put(new THREE.PlaneGeometry(0.11, 0.035), M.screen, 0, 0.08, 0.021);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) b.put(rbox(0.032, 0.024, 0.012, 0.004), M.keycap, (k - 1) * 0.042, 0.025 - r * 0.034, 0.024);
    b.put(new THREE.SphereGeometry(0.007, 8, 6), led, 0.058, 0.105, 0.02);
    b.put(rbox(0.09, 0.12, 0.03, 0.01), M.black, 0, -0.22, 0);
  });
  return led;
}

/** A door-sized frame on the back wall with something dark behind it. */
function doorFrame({ b, M }: Ctx, x: number, w: number, h: number) {
  b.put(box(w + 0.12, 0.1, 0.08), M.steel, x, h + 0.05, R.z0 + 0.04);
  for (const s of [-1, 1]) b.put(box(0.06, h + 0.1, 0.08), M.steel, x + s * (w / 2 + 0.03), (h + 0.1) / 2, R.z0 + 0.04);
  b.put(new THREE.PlaneGeometry(w, h), M.behind, x, h / 2, ON_WALL + 0.03);
}

function sliding(scene: THREE.Scene, mat: THREE.Material, x: number, w: number, h: number, z: number) {
  return [-1, 1].map(s => {
    const panel = new THREE.Mesh(box(w / 2 - 0.01, h, 0.03), mat);
    panel.position.set(x + (s * w) / 4, h / 2, z);
    panel.castShadow = panel.receiveShadow = true;
    scene.add(panel);
    return (t: number) => { panel.position.x = x + (s * w) / 4 + s * (w / 2 - 0.04) * t; };
  });
}

/* =====================================================================
   1 · The front door: lobby of the restricted wing, sliding glass doors
   ===================================================================== */
function frontDoor(c: Ctx): Spec {
  const { b, M, K, scene } = c;
  const dx = -1.35;
  b.put(box(2.5, R.h, 0.03), M.navy, dx, R.h / 2, R.z0 + 0.015);
  b.put(new THREE.PlaneGeometry(1.7, 0.32), M.logo, dx, 2.38, R.z0 + 0.032);
  doorFrame(c, dx, 1.74, 2.1);
  const doors = sliding(scene, M.frosted, dx, 1.74, 2.08, R.z0 + 0.1);
  b.rect(dx, R.z0 + 0.1, 1.9, 0.12, 0.3, 0.08);

  b.put(new THREE.PlaneGeometry(0.5, 0.156), M.restricted, 0.2, 1.75, ON_WALL);
  b.put(box(1.38, 0.5, 0.05), M.black, 2.15, 1.55, R.z0 + 0.025);                // MEET ADAM on the lobby screen
  b.put(new THREE.PlaneGeometry(1.3, 0.43), M.tv, 2.15, 1.55, R.z0 + 0.051);
  plant(b, K, -2.2, 0, 0.9, { seed: 3 });
  chair(b, K, -2.1, 2.0, -Math.PI / 2);
  chair(b, K, -2.1, 2.75, -Math.PI / 2);
  return { floor: M.tiles, keypad: 0.2, setOpen: t => doors.forEach(d => d(t)) };
}

/* =====================================================================
   2 · The laser hall: server corridor, a laser fence in front of the server room
   ===================================================================== */
function laserHall(c: Ctx): Spec {
  const { b, M, scene } = c;
  for (let i = 0; i < 5; i++) {                                                   // racks along the left wall
    const z = -0.6 + i * 0.66;
    b.put(box(0.9, 2.0, 0.62), M.black, R.x0 + 0.45, 1.0, z);
    b.put(new THREE.PlaneGeometry(0.6, 1.96), i % 2 ? M.rackB : M.rackA, R.x0 + 0.902, 1.0, z, Math.PI / 2);
    b.rect(R.x0 + 0.45, z, 0.9, 0.62, 0.5, 0.1);
  }
  doorFrame(c, -0.55, 1.0, 2.1);
  b.put(new THREE.PlaneGeometry(0.98, 2.08), M.frosted, -0.55, 1.04, R.z0 + 0.05);
  b.put(new THREE.PlaneGeometry(0.6, 0.187), M.server, -0.55, 2.42, ON_WALL);

  const [ax, bx, z] = [-1.55, 0.45, -0.4];                                         // two posts, beams between them
  for (const x of [ax, bx]) { b.put(box(0.08, 2.1, 0.08), M.black, x, 1.05, z); b.rect(x, z, 0.1, 0.1, 0.5, 0.06); }
  const beams = new THREE.Group();
  const beam = (y1: number, y2: number) => {
    const p = V(ax + 0.04, y1, z), q = V(bx - 0.04, y2, z);
    const dir = q.clone().sub(p), len = dir.length();
    const rot = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize());
    for (const [r, m] of [[0.005, M.laser], [0.025, M.halo]] as const) {
      const mesh = new THREE.Mesh(cyl(r, r, len, 8), m);
      mesh.position.copy(p).add(q).multiplyScalar(0.5);
      mesh.quaternion.copy(rot);
      beams.add(mesh);
    }
  };
  for (const y of [0.3, 0.7, 1.1, 1.5, 1.9]) beam(y, y);
  beam(0.25, 1.95); beam(1.95, 0.25);
  scene.add(beams);

  const floor = M.tiles.clone();                                                   // grey raised-floor tiles
  floor.color.set(0xc3cad3);
  return {
    floor, keypad: 0.95,
    setOpen: t => { beams.visible = t < 0.5; },
    tick: t => {
      M.halo.opacity = 0.3 + 0.06 * Math.sin(t * 9);
      M.rackA.emissiveIntensity = 1.2 + 0.5 * Math.max(0, Math.sin(t * 5.3));
      M.rackB.emissiveIntensity = 1.2 + 0.5 * Math.max(0, Math.sin(t * 4.1 + 2));
    },
  };
}

/* =====================================================================
   3 · The elevator: executive lift, brushed steel doors in a stone surround
   ===================================================================== */
function elevator(c: Ctx): Spec {
  const { b, M, K, scene } = c;
  const ex = -1.05;
  b.put(box(2.0, R.h, 0.05), M.stone, ex, R.h / 2, R.z0 + 0.025);
  b.put(box(1.34, 2.2, 0.06), M.steel, ex, 1.1, R.z0 + 0.05);
  b.put(new THREE.PlaneGeometry(1.2, 2.1), M.cabin, ex, 1.05, R.z0 + 0.081);
  const doors = sliding(scene, M.steel, ex, 1.2, 2.1, R.z0 + 0.1);
  b.put(new THREE.PlaneGeometry(0.5, 0.146), M.display, ex, 2.4, R.z0 + 0.052);

  b.put(box(0.66, 0.86, 0.03), M.black, 1.75, 1.5, R.z0 + 0.015);                 // SYNERGY, framed
  b.put(new THREE.PlaneGeometry(0.6, 0.8), M.poster, 1.75, 1.5, R.z0 + 0.031);
  plant(b, K, 2.95, 0, -0.5, { seed: 8 });
  b.put(box(0.42, 0.05, 1.4), M.wood, -2.3, 0.45, 1.9);                            // bench
  for (const z of [1.35, 2.45]) b.put(box(0.36, 0.43, 0.05), M.steel, -2.3, 0.215, z);
  b.rect(-2.3, 1.9, 0.42, 1.4, 0.35, 0.12);
  return { floor: M.carpet, keypad: 0.35, setOpen: t => doors.forEach(d => d(t)) };
}

/* =====================================================================
   4 · The safe: ADAM's core, a round vault door that swings open
   ===================================================================== */
function safe(c: Ctx): Spec {
  const { b, M, K, scene } = c;
  const vx = -1.2, vy = 1.12;
  b.put(box(2.6, R.h, 0.03), M.navy, vx, R.h / 2, R.z0 + 0.015);
  b.put(new THREE.PlaneGeometry(0.8, 0.2), M.core, vx, 2.42, R.z0 + 0.032);

  const vault = new THREE.Group();                                                 // the vault, at 80 % scale
  vault.position.set(vx, vy, R.z0 + 0.03);
  vault.scale.setScalar(0.8);
  scene.add(vault);
  const frame = new Builder();
  frame.put(lathe([[1.0, 0], [1.0, 0.07], [1.05, 0.12], [1.22, 0.12], [1.28, 0.03], [1.3, 0]]), M.steel, 0, 0, 0, 0, Math.PI / 2);
  frame.put(new THREE.CircleGeometry(0.99, 48), M.behind, 0, 0, 0.005);
  frame.put(cyl(0.09, 0.09, 1.3, 24), M.steel, 1.18, 0, 0.12);                     // hinge
  frame.bake(vault);

  const hinge = new THREE.Group();
  hinge.position.x = 0.98;
  vault.add(hinge);
  const door = new Builder();
  door.at(-0.98, 0, 0, 0, () => {
    door.put(lathe([[0, 0.24], [0.1, 0.24], [0.12, 0.22], [0.48, 0.22], [0.5, 0.19], [0.74, 0.19], [0.76, 0.16], [0.92, 0.16], [0.95, 0.11], [0.98, 0.02], [0.98, 0]]), M.steel, 0, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      door.put(cyl(0.03, 0.03, 0.05, 12), K.chrome, Math.cos(a) * 0.84, Math.sin(a) * 0.84, 0.18, 0, Math.PI / 2);
    }
    door.put(new THREE.TorusGeometry(0.34, 0.026, 12, 48), K.chrome, 0, 0, 0.3);
    door.put(cyl(0.08, 0.08, 0.1, 24), K.chrome, 0, 0, 0.3, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) door.put(cyl(0.018, 0.018, 0.68, 10), K.chrome, 0, 0, 0.3, 0, 0, (i * Math.PI) / 4);
    door.put(cyl(0.09, 0.1, 0.05, 32), K.chrome, -0.52, 0.05, 0.25, 0, Math.PI / 2);
  });
  door.bake(hinge);
  b.rect(vx, R.z0 + 0.2, 2.1, 0.25, 0.35, 0.12);

  const key = new THREE.SpotLight(0xffffff, 16, 8, Math.PI / 7, 0.6, 2);           // dramatic light on the vault
  key.position.set(0.3, 2.6, 1.8);
  key.target.position.set(vx, vy, R.z0);
  scene.add(key, key.target);

  const boxes = new THREE.InstancedMesh(box(0.03, 0.2, 0.3), M.steel, 40);         // deposit boxes on the left wall
  const handles = new THREE.InstancedMesh(box(0.02, 0.02, 0.08), K.chrome, 40);
  const m = new THREE.Matrix4();
  for (let r = 0, k = 0; r < 8; r++) for (let col = 0; col < 5; col++, k++) {
    boxes.setMatrixAt(k, m.makeTranslation(R.x0 + 0.016, 0.35 + r * 0.22, 0.2 + col * 0.32));
    handles.setMatrixAt(k, m.makeTranslation(R.x0 + 0.036, 0.35 + r * 0.22, 0.2 + col * 0.32));
  }
  boxes.receiveShadow = true;
  scene.add(boxes, handles);

  const dark = M.tiles.clone();
  dark.color.set(0x5a6371);
  dark.roughness = 0.12;
  return { floor: dark, keypad: 0.55, setOpen: t => { hinge.rotation.y = 1.6 * t; } };
}

/* =====================================================================
   Assembly
   ===================================================================== */
/** Built a room at a time (a generator for drain(), lib/slice.ts). */
export function* buildRooms(S: Surfaces, K: Kit, environment: THREE.Texture) {
  const { M, textures } = roomMaterials(S);
  const own: { dispose(): void }[] = [];                                           // per-room materials and bakes

  const rooms: Room[] = [];
  for (const [index, spec] of [frontDoor, laserHall, elevator, safe].entries()) {
    yield;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdde2e8);
    scene.environment = environment;
    scene.environmentIntensity = 0.6;
    scene.add(new THREE.HemisphereLight(0xf4f7ff, 0x8f8a80, 1.0));
    const light = new THREE.SpotLight(0xfff6ea, index === 1 ? 16 : 26, 12, Math.PI / 2.6, 0.9, 1.6);
    light.position.set(0.6, R.h - 0.05, 1.3);
    light.target.position.set(-0.4, 0, -0.5);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.bias = -0.0005;
    light.shadow.normalBias = 0.02;
    light.shadow.autoUpdate = false;
    light.shadow.needsUpdate = true;
    scene.add(light, light.target);

    const ctx: Ctx = { b: new Builder(), M, K, scene };
    shell(ctx);
    const s = spec(ctx);
    const led = keypad(ctx, s.keypad);
    ctx.b.bake(scene);

    // baked contact shadows and light pools on the floor, light glow on the ceiling
    const { aoTex, lightTex } = floorMaps(ctx.b.layout, R, 0.28);
    const ceilTex = lightTex.clone();
    ceilTex.flipY = false;
    const floorMat = s.floor.clone();
    Object.assign(floorMat, { aoMap: aoTex, lightMap: lightTex, lightMapIntensity: 0.7 });
    const ceilMat = M.ceil.clone();
    Object.assign(ceilMat, { lightMap: ceilTex, lightMapIntensity: 1.2 });
    for (const [mat, y, rx] of [[floorMat, 0, -Math.PI / 2], [ceilMat, R.h, Math.PI / 2]] as const) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), mat);
      mesh.rotation.x = rx;
      mesh.position.set(CX, y, CZ);
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    own.push(led, floorMat, ceilMat, aoTex, lightTex, ceilTex);
    if (s.floor !== M.tiles && s.floor !== M.carpet) own.push(s.floor);

    const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.05, 20);
    camera.position.set(3.05, 2.5, 3.55);
    camera.lookAt(-0.75, 0.85, -0.6);

    rooms.push({
      scene, camera, light,
      enter: V(3.0, 0, 3.6),
      stand: V(s.keypad, 0, R.z0 + 0.55),
      setOpen: t => s.setOpen?.(t),
      tick(t, live) {
        led.color.setScalar(live && Math.sin(t * 6) > 0 ? 3 : 0.35);
        s.tick?.(t);
      },
    });
  }

  return {
    rooms,
    dispose() {
      for (const r of rooms) r.scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
      for (const m of Object.values(M)) m.dispose();
      for (const t of textures) t.dispose();
      for (const d of own) d.dispose();
    },
  };
}
