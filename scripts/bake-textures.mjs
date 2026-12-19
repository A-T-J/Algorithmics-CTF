// Bakes the surface textures (colour + normal map per surface) into public/assets/textures.
// Run once after changing anything here:  node scripts/bake-textures.mjs
// No dependencies: a tiny PNG writer is included below. Every texture tiles seamlessly.

import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "assets", "textures");
mkdirSync(OUT, { recursive: true });

/* ---------- PNG ---------- */
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
function writePng(name, w, h, channels, px) {
  const stride = w * channels;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 4;                                   // Paeth filter on every row
    for (let i = 0; i < stride; i++) {
      const cur = px[y * stride + i];
      const a = i >= channels ? px[y * stride + i - channels] : 0;
      const b = y > 0 ? px[(y - 1) * stride + i] : 0;
      const c = y > 0 && i >= channels ? px[(y - 1) * stride + i - channels] : 0;
      raw[y * (stride + 1) + 1 + i] = (cur - paeth(a, b, c)) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 1 ? 0 : 2;
  const file = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  writeFileSync(join(OUT, name), file);
  console.log(`${name.padEnd(16)} ${w}x${h}  ${(file.length / 1024).toFixed(0)} KB`);
}

/* ---------- noise ---------- */
function rng(seed) { let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function valueNoise(size, freq, rand) {
  const g = Float32Array.from({ length: freq * freq }, () => rand());
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * freq, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty);
    const r0 = (iy % freq) * freq, r1 = ((iy + 1) % freq) * freq;
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * freq, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx);
      const c0 = ix % freq, c1 = (ix + 1) % freq;
      const top = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * sx;
      const bot = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * sx;
      out[y * size + x] = top + (bot - top) * sy;
    }
  }
  return out;
}
function fbm(size, base, octaves, seed) {
  const rand = rng(seed), out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = valueNoise(size, base << o, rand);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
const white = (size, seed) => { const r = rng(seed); return Float32Array.from({ length: size * size }, () => r()); };

/* ---------- writers ---------- */
function gray(name, size, f) {
  const px = new Uint8Array(size * size);
  for (let i = 0; i < px.length; i++) px[i] = Math.max(0, Math.min(255, Math.round(f[i] * 255)));
  writePng(name, size, size, 1, px);
}
function normals(name, size, h, strength) {
  const px = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)];
    const dy = h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x];
    let nx = -dx * strength, ny = dy * strength, nz = 1;               // tangent space, +y = up the texture
    const l = Math.hypot(nx, ny, nz);
    nx /= l; ny /= l; nz /= l;
    const i = (y * size + x) * 3;
    px[i] = Math.round((nx * 0.5 + 0.5) * 255);
    px[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    px[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
  }
  writePng(name, size, size, 3, px);
}

/* ---------- carpet tiles: 256 px = 1 m, four 50 cm tiles laid quarter-turned ---------- */
{
  const S = 256, T = 128;
  const fiber = white(S, 1), mottle = fbm(S, 8, 3, 2), fine = fbm(S, 64, 2, 3);
  const col = new Float32Array(S * S), h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const turned = ((x >> 7) + (y >> 7)) & 1;
    let lx = x % T, ly = y % T;
    if (turned) [lx, ly] = [ly, lx];
    const loop = Math.cos((2 * Math.PI * ly) / 3) * (0.6 + 0.4 * Math.cos((2 * Math.PI * lx) / 3 + (Math.floor(ly / 3) % 2) * Math.PI));
    const seam = x % T === 0 || y % T === 0;
    h[i] = seam ? 0.15 : 0.55 + loop * 0.25 + (fiber[i] - 0.5) * 0.35;
    let c = 0.5 + (fiber[i] - 0.5) * 0.13 + (mottle[i] - 0.5) * 0.08 + (fine[i] - 0.5) * 0.05 + loop * 0.03;
    c *= turned ? 0.96 : 1.03;
    if (seam) c *= 0.8;
    col[i] = c;
  }
  gray("carpet.png", S, col);
  normals("carpet_n.png", S, h, 1.6);
}

/* ---------- cubicle fabric: 256 px, basket weave of 4 px threads ---------- */
{
  const S = 256;
  const heather = white(S, 11), soft = fbm(S, 8, 2, 12), slub = fbm(S, 64, 1, 13);
  const col = new Float32Array(S * S), h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const across = ((x >> 2) + (y >> 2)) % 2 === 0;
    const t = across ? Math.sin((Math.PI * ((y % 4) + 0.5)) / 4) : Math.sin((Math.PI * ((x % 4) + 0.5)) / 4);
    h[i] = 0.3 + t * 0.5 + (heather[i] - 0.5) * 0.12 + (slub[i] - 0.5) * 0.2;
    col[i] = 0.55 + (heather[i] - 0.5) * 0.1 + (soft[i] - 0.5) * 0.04 + (across ? 0.015 : -0.015) + t * 0.03;
  }
  gray("fabric.png", S, col);
  normals("fabric_n.png", S, h, 1.3);
}

/* ---------- ceiling tile: 256 px = one 60 cm mineral-fibre tile with bevelled edges ---------- */
{
  const S = 256;
  const r = rng(21), grain = fbm(S, 64, 2, 22), soft = fbm(S, 4, 3, 23);
  const col = new Float32Array(S * S), h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const d = Math.min(x, y, S - 1 - x, S - 1 - y);
    const bevel = d < 4 ? d / 4 : 1;
    h[i] = 0.2 + bevel * 0.6 + (grain[i] - 0.5) * 0.06;
    col[i] = (d < 2 ? 0.62 : 0.9) + (grain[i] - 0.5) * 0.04 + (soft[i] - 0.5) * 0.03;
  }
  // fissures: short wandering grooves, the classic office ceiling pattern
  for (let k = 0; k < 420; k++) {
    let x = 6 + r() * (S - 12), y = 6 + r() * (S - 12), a = r() * Math.PI * 2;
    const len = 2 + r() * 7;
    for (let s = 0; s < len; s++) {
      const i = Math.floor(y) * S + Math.floor(x);
      h[i] -= 0.35; col[i] *= 0.72;
      a += (r() - 0.5) * 1.2;
      x = Math.min(S - 5, Math.max(4, x + Math.cos(a)));
      y = Math.min(S - 5, Math.max(4, y + Math.sin(a)));
    }
  }
  for (let k = 0; k < 900; k++) {
    const i = Math.floor(5 + r() * (S - 10)) * S + Math.floor(5 + r() * (S - 10));
    h[i] -= 0.25; col[i] *= 0.8;
  }
  gray("ceiling.png", S, col);
  normals("ceiling_n.png", S, h, 2.2);
}

/* ---------- painted wall: 256 px = 1 m, orange-peel roller texture ---------- */
{
  const S = 256;
  const peel = fbm(S, 32, 3, 31), soft = fbm(S, 4, 3, 32);
  const col = new Float32Array(S * S);
  for (let i = 0; i < col.length; i++) col[i] = 0.86 + (soft[i] - 0.5) * 0.05 + (peel[i] - 0.5) * 0.02;
  gray("wall.png", S, col);
  normals("wall_n.png", S, peel, 0.9);
}

/* ---------- porcelain floor tiles: 256 px = 1.2 m, four 60 cm tiles, soft marble cloud ---------- */
{
  const S = 256, T = 128;
  const cloud = fbm(S, 4, 4, 41), vein = fbm(S, 8, 4, 42), speck = white(S, 43), r = rng(44);
  const shade = Array.from({ length: 4 }, () => 0.97 + r() * 0.06);
  const col = new Float32Array(S * S), h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const grout = x % T < 2 || y % T < 2;
    const v = Math.max(0, 1 - Math.abs(vein[i] - 0.5) * 18);   // faint wandering veins
    h[i] = grout ? 0 : 1;
    col[i] = grout ? 0.55 : (0.86 + (cloud[i] - 0.5) * 0.08 - v * 0.035 + (speck[i] - 0.5) * 0.02) * shade[(y >> 7) * 2 + (x >> 7)];
  }
  gray("tiles.png", S, col);
  normals("tiles_n.png", S, h, 0.6);
}

/* ---------- brushed steel: 256 px, grain along x ---------- */
{
  const S = 256, r = rng(51);
  const row = Float32Array.from({ length: S }, () => r());
  const soft = fbm(S, 4, 3, 52), fine = white(S, 53);
  const col = new Float32Array(S * S), h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const g = (row[y] - 0.5) * 0.7 + (fine[i] - 0.5) * 0.3;
    h[i] = g;
    col[i] = 0.7 + g * 0.12 + (soft[i] - 0.5) * 0.08;
  }
  gray("brushed.png", S, col);
  normals("brushed_n.png", S, h, 0.5);
}
