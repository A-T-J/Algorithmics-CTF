import * as THREE from "three";
import { paint } from "@/lib/three/paint";
import { LIGHTS, ROOM } from "./world";

/*
 * Small signs of life in the empty office. Two flat planes and no new lights, so they cost nothing to draw:
 * a dark sheet over one ceiling light (it flickers), and a page over one screensaver (ADAM writes on it).
 */

/** the ceiling light that flickers: over the aisle, ahead of where you start */
const LAMP = { x: LIGHTS.xs[1], z: LIGHTS.zs[3] };
/** seconds, and how dark the light is from then on */
const FLICKER: [number, number][] = [[0, 0.75], [0.05, 0], [0.13, 0.85], [0.2, 0.15], [0.26, 0.7], [0.32, 0], [0.95, 0.6], [1.0, 0]];
/** the screensaver ADAM takes over: the one nearest this spot */
const DESK = new THREE.Vector3(0, 1.01, -2.7);
const TYPING = 1.6, STAYS = 7;

export function createLife(scene: THREE.Scene, font: string) {
  const dark = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.552, 1.152), dark);
  sheet.rotation.x = Math.PI / 2;
  sheet.position.set(LAMP.x, ROOM.h - 0.016, LAMP.z);      // between the lit face and the louvre's blades
  scene.add(sheet);

  /* ---------- a screen ---------- */
  const canvas = paint(384, 288, () => {}), glass = new THREE.MeshBasicMaterial({ map: canvas, color: new THREE.Color().setScalar(1.3) });
  const page = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glass);
  page.visible = false;
  const spot = nearestSaver(scene, DESK);
  if (spot) {
    page.position.copy(spot.center).setZ(spot.front + 0.002);
    page.scale.set(spot.w, spot.h, 1);
    scene.add(page);
  }
  function write(lines: string[]) {
    const g = (canvas.image as HTMLCanvasElement).getContext("2d")!;
    g.fillStyle = "#0a1a3a"; g.fillRect(0, 0, 384, 288);
    g.fillStyle = "#8fb7ff"; g.font = `34px ${font}`; g.textBaseline = "top";
    g.fillText("ADAM", 26, 24);
    g.fillStyle = "#fff"; g.font = `44px ${font}`;
    lines.forEach((l, i) => g.fillText(l, 26, 76 + i * 48));
    canvas.needsUpdate = true;
  }

  let now = 0, flickerAt = -1, saysAt = -1, says: string[] = [], shown = "";
  return {
    /** where ADAM's screen is, if one was found */
    screen: spot?.center ?? null,
    flicker() { flickerAt = now; },
    say(...lines: string[]) { says = lines; saysAt = now; shown = ""; },
    update(dt: number) {
      now += dt;
      const f = flickerAt < 0 ? 99 : now - flickerAt;
      dark.opacity = FLICKER.reduce((o, [t, v]) => (f >= t ? v : o), 0);
      sheet.visible = dark.opacity > 0;
      const s = saysAt < 0 ? 99 : now - saysAt;
      page.visible = s < TYPING + STAYS;
      const text = s < TYPING ? "typing" + ".".repeat(1 + (Math.floor(s * 3) % 3)) : says.join("\n");
      if (page.visible && text !== shown) { shown = text; write(text.split("\n")); }
    },
    dispose() {
      scene.remove(sheet, page);
      for (const o of [sheet.geometry, page.geometry, dark, glass, canvas]) o.dispose();
    },
  };
}

/** The office's screensavers are one merged mesh: its separate screens, and the one closest to `to`. */
function nearestSaver(scene: THREE.Scene, to: THREE.Vector3) {
  let best: { center: THREE.Vector3; w: number; h: number; front: number } | null = null;
  scene.traverse(o => {
    const mesh = o as THREE.Mesh, mat = mesh.material as THREE.MeshBasicMaterial;
    if (!mesh.isMesh || !mat.isMeshBasicMaterial || !mat.map || Math.abs(mat.color.r - 0.9) > 0.001) return;
    const p = mesh.geometry.attributes.position, screens: THREE.Box3[] = [], v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
      const near = screens.find(b => b.distanceToPoint(v) < 0.35);
      if (near) near.expandByPoint(v); else screens.push(new THREE.Box3(v.clone(), v.clone()));
    }
    for (const b of screens) {
      const center = b.getCenter(new THREE.Vector3());
      if (!best || center.distanceTo(to) < best.center.distanceTo(to)) best = { center, w: b.max.x - b.min.x, h: b.max.y - b.min.y, front: b.max.z };
    }
  });
  return best as { center: THREE.Vector3; w: number; h: number; front: number } | null;
}
