import * as THREE from "three";
import { asset } from "@/lib/assets";
import { disposeAvatar, loadGltf } from "@/lib/crew/avatar";
import type { Face } from "@/lib/heist/protocol";
import type { OfficeStage } from "@/lib/office/engine";
import { blend, createWalker } from "./walker";

/** AlgoBot in the office: he brings the mail, until ADAM switches him off. (On the cameras he is lib/game/robot.ts.) */
const HEIGHT = 1.45, MODEL_HEIGHT = 4.79;     // metres, model units
const FACES: Record<Exclude<Face, "normal">, number> = { angry: 0, surprised: 1, sad: 2 };
const LOOPS = new Set(["Idle", "Walking", "Running", "Dance"]);
const EYES = new THREE.Color(0.12, 1.5, 0.4), DARK = new THREE.Color(0, 0, 0);

export async function createBot({ scene, prepare, warm }: Pick<OfficeStage, "scene" | "prepare" | "warm">, blobOf: THREE.Mesh) {
  const gltf = await loadGltf(asset("/assets/models/algobot.glb"));
  const model = gltf.scene, root = new THREE.Group(), faces: THREE.Mesh[] = [];
  model.scale.setScalar(HEIGHT / MODEL_HEIGHT);
  let eyes: THREE.MeshStandardMaterial | null = null;
  model.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.frustumCulled = false;
    if (!m.morphTargetInfluences) return;
    faces.push(m);                                 // the head's meshes; the black one is his eyes
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.name === "Black") m.material = eyes = mat.clone();
  });
  await prepare(model);
  root.add(model);
  const blob = blobOf.clone();
  scene.add(root, blob);
  await warm(root);
  root.visible = blob.visible = false;

  const mixer = new THREE.AnimationMixer(model), actions = new Map<string, THREE.AnimationAction>();
  for (const clip of gltf.animations) {
    clip.tracks = clip.tracks.filter(t => !t.name.endsWith(".morphTargetInfluences"));   // the face is ours
    const a = mixer.clipAction(clip);
    if (!LOOPS.has(clip.name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    actions.set(clip.name, a);
  }
  const head = model.getObjectByName("Neck") as THREE.Object3D, clipHead = new THREE.Quaternion();
  const _q = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
  const walker = createWalker(root), face = [0, 0, 0], faceGoal = [0, 0, 0];
  let current = "", once = 0, on = true, glow = 0, bow = 0, dirty = false;

  function clipTo(name: string, fade = 0.25) {
    if (name === current && LOOPS.has(name)) return;
    for (const [n, a] of actions) {
      if (n === name) a.reset().setEffectiveWeight(1).fadeIn(fade).play();
      else if (a.isScheduled() || a.isRunning()) { if (fade) a.fadeOut(fade); else a.stop(); }
    }
    current = name;
  }

  return {
    root, walker,
    hide() { root.visible = blob.visible = false; },
    place(x: number, z: number, a: number) {
      walker.place(x, z, a);
      root.visible = blob.visible = true;
      once = 0;
      clipTo("Idle", 0);
    },
    /** one gesture, then back to what he was doing; a looping one lasts `seconds` */
    play(name: string, seconds?: number) {
      const clip = actions.get(name)?.getClip();
      if (!clip) return 0;
      once = seconds ?? clip.duration - 0.2;
      clipTo(name);
      return once;
    },
    face(f: Face) { faceGoal.fill(0); if (f !== "normal") faceGoal[FACES[f]] = 1; },
    /** off: he sits down where he is and his head drops; on: he gets up, his eyes lit for a moment. `now`: at once, for a cut */
    power(v: boolean, now = false) {
      on = v;
      once = 0;
      glow = v && !now ? 1.6 : 0;
      if (now) bow = v ? 0 : 1;
      clipTo(v ? "Standing" : "Sitting", now ? 0 : 0.2);
      if (now) { const a = actions.get(current)!; a.time = a.getClip().duration; }
      if (v) once = 0.6;
    },
    get on() { return on; },
    update(dt: number) {
      if (!root.visible) return;
      if (on) {
        walker.update(dt);
        once = Math.max(0, once - dt);
        if (walker.speed > 0.15) { clipTo("Walking"); actions.get("Walking")!.timeScale = Math.max(0.6, walker.speed); }
        else if (!once) clipTo("Idle");
      }
      if (dirty) head.quaternion.copy(clipHead);
      mixer.update(dt);
      clipHead.copy(head.quaternion);
      dirty = true;
      bow += ((on ? 0 : 1) - bow) * blend(on ? 5 : 2.5, dt);
      head.quaternion.multiply(_q.setFromAxisAngle(X, bow * 0.55));
      glow = Math.max(0, glow - dt * 0.8);
      eyes?.emissive.lerpColors(DARK, EYES, Math.min(1, glow));
      for (let i = 0; i < 3; i++) face[i] += (faceGoal[i] - face[i]) * blend(10, dt);
      for (const m of faces) for (let i = 0; i < 3; i++) m.morphTargetInfluences![i] = face[i];
      blob.position.set(root.position.x, 0.002, root.position.z);
    },
    dispose() { mixer.stopAllAction(); scene.remove(root, blob); disposeAvatar(model); },
  };
}

export type Bot = Awaited<ReturnType<typeof createBot>>;
