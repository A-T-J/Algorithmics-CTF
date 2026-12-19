import * as THREE from "three";
import type { Bounds, Layout } from "./builder";

/*
 * Baked light, painted once from the layout: contact shadows under furniture (ambient occlusion)
 * and pools of light under the ceiling panels. One texture read per pixel instead of an AO pass.
 */

const PX = 48;                  // pixels per metre

function blurredShape(g: CanvasRenderingContext2D, color: string, blur: number, draw: (g: CanvasRenderingContext2D) => void) {
  // Draw the shape far off canvas and keep only its blurred shadow: works in every browser.
  const off = 10000;
  g.save();
  g.shadowColor = color;
  g.shadowBlur = blur;
  g.shadowOffsetX = off;
  g.translate(-off, 0);
  draw(g);
  g.restore();
}

/** AO and light map for a floor plane that covers `bounds` exactly. */
export function floorMaps(layout: Layout, bounds: Bounds, wallShadow = 0.32) {
  const W = Math.round((bounds.x1 - bounds.x0) * PX), H = Math.round((bounds.z1 - bounds.z0) * PX);
  const px = (x: number) => (x - bounds.x0) * PX;
  const pz = (z: number) => (z - bounds.z0) * PX;           // row 0 = far wall (flipY puts it at v = 1)

  const ao = document.createElement("canvas");
  ao.width = W; ao.height = H;
  const a = ao.getContext("2d")!;
  a.fillStyle = "#fff";
  a.fillRect(0, 0, W, H);
  const edge = 0.6 * PX;                                     // darker along the walls
  for (const [x, y, w, h, gx0, gy0, gx1, gy1] of [
    [0, 0, W, edge, 0, 0, 0, edge], [0, H - edge, W, edge, 0, H, 0, H - edge],
    [0, 0, edge, H, 0, 0, edge, 0], [W - edge, 0, edge, H, W, 0, W - edge, 0],
  ]) {
    const grd = a.createLinearGradient(gx0, gy0, gx1, gy1);
    grd.addColorStop(0, `rgba(0,0,0,${wallShadow})`);
    grd.addColorStop(1, "rgba(0,0,0,0)");
    a.fillStyle = grd;
    a.fillRect(x, y, w, h);
  }
  for (const r of layout.rects) {
    blurredShape(a, `rgba(0,0,0,${r.dark})`, r.blur * PX, g => {
      g.fillStyle = "#000";
      g.fillRect(px(r.x - r.w / 2), pz(r.z - r.d / 2), r.w * PX, r.d * PX);
    });
  }
  for (const c of layout.circles) {
    blurredShape(a, `rgba(0,0,0,${c.dark})`, c.blur * PX, g => {
      g.fillStyle = "#000";
      g.beginPath();
      g.arc(px(c.x), pz(c.z), c.r * PX, 0, Math.PI * 2);
      g.fill();
    });
  }

  const lm = document.createElement("canvas");
  lm.width = W; lm.height = H;
  const l = lm.getContext("2d")!;
  l.fillStyle = "#000";
  l.fillRect(0, 0, W, H);
  l.globalCompositeOperation = "lighter";
  for (const p of layout.lights) {
    l.save();
    l.translate(px(p.x), pz(p.z));
    l.scale(1, 1.35);                                        // panels are long along z
    const grd = l.createRadialGradient(0, 0, 0, 0, 0, 1.9 * PX);
    grd.addColorStop(0, "rgba(255,255,255,.55)");
    grd.addColorStop(0.5, "rgba(255,255,255,.22)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    l.fillStyle = grd;
    l.fillRect(-2 * PX, -2 * PX, 4 * PX, 4 * PX);
    l.restore();
  }

  return { aoTex: new THREE.CanvasTexture(ao), lightTex: new THREE.CanvasTexture(lm) };
}

/** Vertical occlusion for walls and panels: darker where they meet the floor (and the ceiling). */
export function verticalAO(floor: number, ceiling: number) {
  const c = document.createElement("canvas");
  c.width = 2; c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createLinearGradient(0, 128, 0, 0);          // bottom of the canvas = bottom of the surface
  grd.addColorStop(0, `rgb(${Math.round(255 * (1 - floor))},0,0)`);
  grd.addColorStop(0.22, "rgb(255,0,0)");
  grd.addColorStop(0.92, "rgb(255,0,0)");
  grd.addColorStop(1, `rgb(${Math.round(255 * (1 - ceiling))},0,0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, 2, 128);
  return new THREE.CanvasTexture(c);
}
