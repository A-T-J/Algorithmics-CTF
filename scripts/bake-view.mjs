// Cuts the half that shows through the office windows out of a 360° photo (2:1, equirectangular).
//   node scripts/bake-view.mjs <360 photo> <out.jpg> <ahead> [horizon] [bright] [colour] [quality]
//     ahead    where straight out of the window is, in % of the photo's width
//     horizon  degrees the photo's horizon sits above its middle row (0)
//     bright   1 leaves it alone; colour likewise (saturation); quality of the JPG (72)
// The game shows public/assets/textures/view.jpg; the layout is the same in src/lib/office/props/exterior.ts.
import sharp from "sharp";

const [src, out, ahead, horizon = 0, bright = 1, colour = 1, quality = 72] = process.argv.slice(2).map((a, i) => (i < 2 ? a : Number(a)));
if (!out || !Number.isFinite(ahead)) { console.error("node scripts/bake-view.mjs <360 photo> <out.jpg> <ahead %> [horizon] [bright] [colour] [quality]"); process.exit(1); }

const W = 2560, H = 1024, SWEEP = 100;
const BANDS = [[60, 0], [20, 96], [-35, 796], [-80, 1024]];

// the whole circle at the size it is used, then row by row and round the back of the photo's seam
const FW = Math.round((W * 360) / (2 * SWEEP)), FH = FW / 2;
const full = await sharp(src, { limitInputPixels: false }).rotate().removeAlpha().toColourspace("srgb").resize(FW, FH, { fit: "fill" }).raw().toBuffer();
const px = Buffer.alloc(W * H * 3), left = Math.round((ahead / 100) * FW - W / 2);
const elevation = y => { const i = BANDS.findIndex(([, r]) => r >= y) || 1, [e0, y0] = BANDS[i - 1], [e1, y1] = BANDS[i]; return e0 + ((e1 - e0) * (y - y0)) / (y1 - y0); };
const rowOf = y => ((90 - elevation(y) - horizon) / 180) * FH;
for (let y = 0; y < H; y++) {
  const a = rowOf(y), n = Math.max(1, Math.round(rowOf(y + 1) - a));   // a coarse row is the average of several
  const rows = Array.from({ length: n }, (_, k) => Math.min(FH - 1, Math.max(0, Math.round(a + k))) * FW);
  for (let x = 0; x < W; x++) {
    const col = (((left + x) % FW) + FW) % FW, o = (y * W + x) * 3;
    for (let c = 0; c < 3; c++) { let s = 0; for (const r of rows) s += full[(r + col) * 3 + c]; px[o + c] = s / n; }
  }
}
const info = await sharp(px, { raw: { width: W, height: H, channels: 3 } }).modulate({ brightness: bright, saturation: colour }).jpeg({ quality, mozjpeg: true }).toFile(out);
console.log(`${out}  ${info.width}x${info.height}  ${Math.round(info.size / 1024)} KB`);
