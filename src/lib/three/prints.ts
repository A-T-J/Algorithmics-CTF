import { FILL_LINE, SHEEN, SHEEN_LINE, VANE, VANES } from "@/lib/brand";
import { paint } from "./paint";

/* Artificialslop's printed things: logo, signs, the ADAM banner, the motivational poster. */

const NAVY = "#10203d", CHIP = "#5fb3ff";
const STOPS = [0, 0.55, 1];

/** The logo (the same aperture as the SVG), `size` px wide, centred on (cx, cy). */
export function drawLogo(g: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const vane = new Path2D(VANE);
  g.save();
  g.translate(cx, cy);
  g.scale(size / 200, size / 200);
  VANES.forEach((stops, i) => {
    g.save();
    g.rotate((i * Math.PI) / 2);
    const fill = g.createLinearGradient(...FILL_LINE);
    stops.forEach((c, k) => fill.addColorStop(STOPS[k], c));
    g.fillStyle = fill;
    g.fill(vane);
    g.clip(vane);
    const sheen = g.createLinearGradient(...SHEEN_LINE);
    SHEEN.forEach((a, k) => sheen.addColorStop(STOPS[k], `rgba(255,255,255,${a})`));
    g.fillStyle = sheen;
    g.beginPath();
    g.arc(0, 40, 94, 0, Math.PI * 2);
    g.fill();
    g.restore();
  });
  g.restore();
}

/** Backlit lobby sign: logo and name on navy. */
export function wordmark() {
  return paint(1024, 192, (g, w, h) => {
    g.fillStyle = NAVY;
    g.fillRect(0, 0, w, h);
    drawLogo(g, 118, h / 2, 150);
    g.fillStyle = "#fff";
    g.font = "bold 92px Arial, sans-serif";
    g.textBaseline = "middle";
    g.fillText("ARTIFICIALSLOP", 210, h / 2 + 4);
  });
}

/** A plain sign. The first line is bold; `accent` paints a stripe on the left. */
export function sign(lines: string[], { w = 512, h = 160, bg = "#fff", fg = NAVY, accent = "" } = {}) {
  return paint(w, h, g => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const x = accent ? h * 0.22 + 24 : 28;
    if (accent) { g.fillStyle = accent; g.fillRect(0, 0, h * 0.22, h); }
    g.fillStyle = fg;
    g.textBaseline = "middle";
    const size = h / (lines.length + 0.9);
    lines.forEach((line, i) => {
      g.font = `${i === 0 ? "bold " : ""}${Math.round(i === 0 ? size * 0.9 : size * 0.62)}px Arial, sans-serif`;
      g.fillText(line, x, h * ((i + 0.75) / (lines.length + 0.5)));
    });
  });
}

export function adamBanner() {
  return paint(1024, 336, (g, w, h) => {
    g.fillStyle = NAVY;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = CHIP;
    g.lineWidth = 8;
    g.strokeRect(70, 78, 180, 180);
    for (let k = 0; k < 5; k++) for (const [x, y, dx, dy] of [[100 + k * 30, 78, 0, -26], [100 + k * 30, 258, 0, 26], [70, 108 + k * 30, -26, 0], [250, 108 + k * 30, 26, 0]]) {
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx, y + dy); g.stroke();
    }
    g.fillStyle = CHIP; g.font = "bold 80px Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("AI", 160, 170);
    g.textAlign = "left"; g.fillStyle = "#fff"; g.font = "bold 112px Arial, sans-serif";
    g.fillText("MEET ADAM", 318, 140);
    g.fillStyle = "#9cc8ff"; g.font = "44px Arial, sans-serif";
    g.fillText("The smartest AI ever built.", 324, 236);
    g.fillStyle = "#6f86ad"; g.font = "bold 26px Arial, sans-serif"; g.textAlign = "right";
    g.fillText("ARTIFICIALSLOP CORPORATION", w - 40, h - 30);
  });
}

export function synergyPoster() {
  return paint(384, 512, (g, w) => {
    g.fillStyle = "#0d0d0f"; g.fillRect(0, 0, w, 512);
    const sky = g.createLinearGradient(0, 24, 0, 380);
    sky.addColorStop(0, "#2a2452"); sky.addColorStop(0.55, "#c8643a"); sky.addColorStop(1, "#f2b45a");
    g.fillStyle = sky; g.fillRect(24, 24, w - 48, 356);
    g.fillStyle = "#fff4d0"; g.beginPath(); g.arc(250, 300, 34, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1b1424";
    g.beginPath(); g.moveTo(24, 380); g.lineTo(24, 300); g.lineTo(110, 220); g.lineTo(170, 270); g.lineTo(240, 190); g.lineTo(360, 310); g.lineTo(360, 380); g.fill();
    g.fillStyle = "#fff"; g.font = "bold 56px Georgia, serif"; g.textAlign = "center";
    g.fillText("SYNERGY", w / 2, 448);
    g.fillStyle = "#bbb"; g.font = "italic 20px Georgia, serif";
    g.fillText("Together, we achieve more.", w / 2, 484);
  });
}
