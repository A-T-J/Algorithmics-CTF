/*
 * Makes the models in public/assets/models as small as the game can use them, from the originals
 * (git keeps those: commit ce52c26). Run it again only when a model changes:
 *
 *   npm i --no-save @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 meshoptimizer
 *   git archive ce52c26 public/assets/models | tar -x -C <folder>
 *   node scripts/optimize-models.mjs <folder>/public/assets/models public/assets/models
 *
 * Avatars (rocketbox/*.mid.glb) lose the 67 facial expressions nobody makes and get smaller detail maps;
 * the colour maps stay as they are. Each also gets a preview (*.lo.glb) for the crew picker, which
 * shows them in five shades of green at half resolution: colour only, tiny.
 * The motion packs keep only the clips the game plays (CLIPS). AlgoBot is compressed, nothing else.
 */
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Logger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

/** player.ts (idle, walk, the chair) and crew/stage.ts (idle, wave) */
const CLIPS = new Set(["idle", "walk", "wave", "sit_down_chair", "stand_up_chair"]);
/** longest side of each kind of map (by the end of its name), in the game and in the preview (0: dropped) */
const SIZES = { full: { normal: 512, roughness: 256, opacity_color: 512, color: 1024 }, lo: { normal: 0, roughness: 0, opacity_color: 256, color: 256 } };

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error("usage: node scripts/optimize-models.mjs <originals> <output>");
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const kb = f => Math.round(statSync(f).size / 1024);

async function save(doc, out) {
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  await doc.transform(prune({ keepAttributes: true, keepLeaves: true }));    // bones without a mesh stay: the clips turn them
  // QUANTIZE packs the numbers as they are: nothing is rounded again
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  mkdirSync(dirname(out), { recursive: true });
  await io.write(out, doc);
}

async function avatar(file, out, sizes) {
  const doc = await io.read(file), root = doc.getRoot();
  for (const mesh of root.listMeshes()) {
    for (const p of mesh.listPrimitives()) for (const t of p.listTargets()) p.removeTarget(t);
    mesh.setWeights([]).setExtras({});
  }
  for (const node of root.listNodes()) node.setWeights([]);
  for (const tex of root.listTextures()) {
    const kind = Object.keys(sizes).find(k => tex.getName().endsWith(k)), max = sizes[kind];
    if (!kind) throw new Error(`${basename(file)}: which kind of map is ${tex.getName()}?`);
    if (max === 0) { tex.dispose(); continue; }
    const [w, h] = tex.getSize();
    if (Math.max(w, h) <= max) continue;
    const img = sharp(tex.getImage()).resize({ width: max, height: max, fit: "inside", kernel: "lanczos3" });
    tex.setImage(await img.webp({ quality: kind === "normal" ? 88 : 82, alphaQuality: 90, effort: 6, smartSubsample: true }).toBuffer());
  }
  if (sizes.normal === 0) for (const m of root.listMaterials()) m.setRoughnessFactor(0.85).setMetallicFactor(0);   // was in the map
  await save(doc, out);
}

async function clips(file, out) {
  const doc = await io.read(file);
  for (const a of doc.getRoot().listAnimations()) if (!CLIPS.has(a.getName())) {
    for (const part of [...a.listChannels(), ...a.listSamplers()]) part.dispose();   // or their keyframes stay in the file
    a.dispose();
  }
  const kept = doc.getRoot().listAnimations().length;
  if (kept !== CLIPS.size) throw new Error(`${basename(file)}: ${kept} of ${CLIPS.size} clips`);
  await save(doc, out);
}

const crew = readdirSync(join(from, "rocketbox")).filter(f => f.endsWith(".mid.glb"));
let before = 0, full = 0, lo = 0;
for (let i = 0; i < crew.length; i += 4) await Promise.all(crew.slice(i, i + 4).map(async f => {
  const src = join(from, "rocketbox", f), mid = join(to, "rocketbox", f), small = join(to, "rocketbox", f.replace(".mid.", ".lo."));
  await avatar(src, mid, SIZES.full);
  await avatar(src, small, SIZES.lo);
  before += kb(src); full += kb(mid); lo += kb(small);
}));
console.log(`${crew.length} avatars: ${before} KB -> ${full} KB, previews ${lo} KB`);

for (const body of ["female", "male"]) {
  const f = join("rocketbox", "animations", `rocketbox-anims-${body}.glb`);
  await clips(join(from, f), join(to, f));
  console.log(`${body} clips: ${kb(join(from, f))} KB -> ${kb(join(to, f))} KB`);
}
await save(await io.read(join(from, "algobot.glb")), join(to, "algobot.glb"));
console.log(`algobot: ${kb(join(from, "algobot.glb"))} KB -> ${kb(join(to, "algobot.glb"))} KB`);
