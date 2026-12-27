import * as THREE from "three";
import { asset } from "@/lib/assets";
import { disposeAvatar, loadGltf } from "@/lib/crew/avatar";
import type { Face } from "@/lib/heist/protocol";
import type { OfficeStage } from "@/lib/office/engine";
import { blend, createWalker } from "./walker";

/**
 * AlgoBot's body, and there is only one: in the film he brings the mail until ADAM switches him off, and then
 * game/robot.ts borrows him for the player's Python.
 * He is "RobotExpressive" by Tomás Laulhé, CC0, from the three.js examples.
 */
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
  root.userData.moves = blob.userData.moves = true;   // not part of the fixed map (office/collision.ts)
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
  const bone = (name: string) => model.getObjectByName(name) as THREE.Object3D;
  const head = bone("Neck"), clipHead = new THREE.Quaternion();
  const arm = { upper: bone("UpperArmR"), lower: bone("LowerArmR"), tip: bone("Middle2R") };   // he types with the right one
  const _q = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
  const walker = createWalker(root), face = [0, 0, 0], faceGoal = [0, 0, 0];
  let current = "", once = 0, on = true, glow = 0, bow = 0, dirty = false, lent = false;

  /**
   * Crossfade to clip `name`, at `speed` (without one, a loop already playing carries on as it is).
   * `over` leaves the other clips playing: a nod over the seated pose.
   */
  function clipTo(name: string, fade = 0.25, speed?: number, over = false) {
    if (!over && name === current && LOOPS.has(name) && (speed === undefined || actions.get(name)!.timeScale === speed)) return;
    for (const [n, a] of actions) {
      if (n === name) { a.reset(); a.timeScale = speed ?? 1; a.setEffectiveWeight(1).fadeIn(fade).play(); }
      else if (!over && (a.isScheduled() || a.isRunning())) { if (fade) a.fadeOut(fade); else a.stop(); }
    }
    if (!over) current = name;
  }

  /** The mixer moves on by `dt`; the head, eyes, face and foot blob follow. Once a frame, whoever moves him. */
  function pose(dt: number, faceRate = 10) {
    if (dirty) head.quaternion.copy(clipHead);
    mixer.update(dt);
    clipHead.copy(head.quaternion);
    dirty = true;
    bow += ((on ? 0 : 1) - bow) * blend(on ? 5 : 2.5, dt);
    head.quaternion.multiply(_q.setFromAxisAngle(X, bow * 0.55));
    glow = Math.max(0, glow - dt * 0.8);
    eyes?.emissive.lerpColors(DARK, EYES, Math.min(1, glow));
    for (let i = 0; i < 3; i++) face[i] += (faceGoal[i] - face[i]) * blend(faceRate, dt);
    for (const m of faces) for (let i = 0; i < 3; i++) m.morphTargetInfluences![i] = face[i];
    blob.position.set(root.position.x, 0.002, root.position.z);
  }

  /** A frame of the film: he walks where he was sent and does what he was asked. */
  function film(dt: number) {
    if (!root.visible) return;
    if (on) {
      walker.update(dt);
      once = Math.max(0, once - dt);
      if (walker.speed > 0.15) { clipTo("Walking"); actions.get("Walking")!.timeScale = Math.max(0.6, walker.speed); }
      else if (!once) clipTo("Idle");
    }
    pose(dt);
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
    face(f: Face, now = false) {
      faceGoal.fill(0);
      if (f !== "normal") faceGoal[FACES[f]] = 1;
      if (now) face.splice(0, 3, ...faceGoal);
    },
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
    /** the film's frame; nothing while he is lent out, so that the mixer never runs twice */
    update(dt: number) { if (!lent) film(dt); },

    /* ---------- for game/robot.ts ---------- */
    arm,
    clip: clipTo,
    action: (name: string) => actions.get(name)!,
    /** while lent, the borrower calls `film` or `pose` itself, once a frame */
    lend(v: boolean) { lent = v; },
    film,
    pose,

    dispose() { mixer.stopAllAction(); scene.remove(root, blob); disposeAvatar(model); },
  };
}

export type Bot = Awaited<ReturnType<typeof createBot>>;
