import * as THREE from "three";
import { paint, rng } from "@/lib/three/paint";
import { drawLogo } from "@/lib/three/prints";

/* Things only the office needs: the screensaver, his sticky note and mug, the city outside. */

/** CSS font families for text painted into textures. Loaded before the office is built. */
export interface OfficeFonts {
  /** Inter: the company's own type */
  sans: string;
  /** VT323: terminal text */
  mono: string;
  /** a felt-tip marker: box labels, whiteboard */
  marker: string;
  /** a ballpoint hand: sticky notes, scribbles */
  hand: string;
}

/**
 * Soft blotchy noise around 0.8-1.0, for roughness maps: real plastic and laminate are never
 * evenly shiny (fingerprints, wear, sun). Tiles seamlessly.
 */
export function grain() {
  const N = 128, r = rng(31);
  const cells = (k: number) => Array.from({ length: k * k }, () => r());
  const layers = [8, 16, 32].map(k => ({ k, v: cells(k) }));
  const data = new Uint8Array(N * N * 4);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0, wsum = 0;
    layers.forEach(({ k, v: c }, i) => {
      const fx = (x / N) * k, fy = (y / N) * k, x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = smooth(fx - x0), ty = smooth(fy - y0);
      const at = (i: number, j: number) => c[((j + k) % k) * k + ((i + k) % k)];
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
      const bot = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      const w = 1 / (i + 1);
      v += (top + (bot - top) * ty) * w;
      wsum += w;
    });
    const g = Math.round(255 * (0.8 + 0.2 * (v / wsum)));
    data.set([g, g, g, 255], (y * N + x) * 4);
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/**
 * The vinyl banner over the aisle. The tagline is a setup: in the vault, ADAM turns out to be a guy
 * with a coffee. Printed banners have brass grommets in the corners, where the wires hook in.
 */
export function adamBanner(fonts: OfficeFonts) {
  return paint(1024, 336, (g, w, h) => {
    g.fillStyle = "#10203d";
    g.fillRect(0, 0, w, h);
    drawLogo(g, 150, h / 2, 170);
    g.textBaseline = "alphabetic";
    g.fillStyle = "#fff";
    g.font = `800 112px ${fonts.sans}`;
    g.letterSpacing = "-2px";
    g.fillText("MEET ADAM", 286, 170);
    g.letterSpacing = "0px";
    g.fillStyle = "#9cc8ff";
    g.font = `500 38px ${fonts.sans}`;
    g.fillText("Works 24/7. Never needs a coffee break.", 292, 236);
    for (const [x, y] of [[22, 22], [w - 22, 22], [22, h - 22], [w - 22, h - 22]]) {
      g.fillStyle = "#b59a5a"; g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#0b1529"; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
  });
}

export function officePrints() {
  const saver = paint(256, 192, (g, w) => {
    g.fillStyle = "#0a1a3a"; g.fillRect(0, 0, w, 192);
    drawLogo(g, w / 2, 66, 64);
    g.fillStyle = "#fff"; g.font = "bold 24px Arial, sans-serif"; g.textAlign = "center";
    g.fillText("ARTIFICIALSLOP", w / 2, 132);
    g.fillStyle = "#8fb7ff"; g.font = "15px Arial, sans-serif";
    g.fillText("powered by ADAM", w / 2, 156);
  });
  const sticky = paint(128, 128, (g, w, h) => {
    g.fillStyle = "#f2dc4a"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#1d2a6b"; g.font = "22px 'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive";
    g.save(); g.translate(10, 44); g.rotate(-0.06);
    g.fillText("password:", 0, 0); g.fillText("password1", 4, 38);
    g.restore();
  });
  const mug = paint(512, 128, g => {
    g.fillStyle = "#f4f2ee"; g.fillRect(0, 0, 512, 128);
    g.fillStyle = "#1a1a1a"; g.font = "bold 27px Arial, sans-serif"; g.textAlign = "center";
    g.fillText("WORLD'S", 128, 52); g.fillText("OKAYEST DEV", 128, 86);
  });
  const sky = paint(1024, 256, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, 0, h);
    s.addColorStop(0, "#bcd7f0"); s.addColorStop(1, "#eef3f4");
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    const r = rng(9);
    g.fillStyle = "#a9b9c8";
    for (let x = 0; x < w;) { const bw = 30 + r() * 70, bh = 40 + r() * 120; g.fillRect(x, h - bh, bw, bh); x += bw + 6 + r() * 20; }
  });
  return { saver, sticky, mug, sky };
}
