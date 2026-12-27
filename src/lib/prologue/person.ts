import * as THREE from "three";
import { disposeAvatar, inPlace, loadClips, loadGltf, tidyAvatar } from "@/lib/crew/avatar";
import { avatarUrl, previewUrl, type Recruit } from "@/lib/crew/roster";
import { CHAIR_Z, type Desk, KEYBOARD, MOUSE_PAD } from "@/lib/office/world";
import { HOME_KEYS } from "@/lib/office/props/input";
import type { OfficeStage } from "@/lib/office/engine";
import { V } from "@/lib/three/builder";
import { createArms, type Keys, type Task } from "./arms";
import { blend, createWalker } from "./walker";

const LOOPS = ["idle", "walk", "sit", "wave"] as const;
type Loop = (typeof LOOPS)[number];

/** Your hands' places at a desk, in the room. */
export function keysAt(x: number, z: number): Keys {
  const at = (v: THREE.Vector3) => v.clone().add(V(x, 0, z));
  return { left: at(KEYBOARD.clone().add(HOME_KEYS.left)), right: at(KEYBOARD.clone().add(HOME_KEYS.right)), mouse: at(MOUSE_PAD).add(V(-0.01, 0.035, -0.03)) };
}

/** What everyone shares: the soft shadow under their feet, and the box they carry out. */
export interface Props { blob: THREE.Mesh; box: THREE.Object3D }

/**
 * Somebody who works here: a Rocketbox avatar that sits and types, stands, claps, walks out with a box.
 * `near` people are seen close up, so they get the sharp textures.
 */
export async function createPerson({ hall: scene, prepare, warm }: Pick<OfficeStage, "hall" | "prepare" | "warm">, who: Recruit, near: boolean, props: Props, seed: number) {
  const [gltf, pack] = await Promise.all([loadGltf((near ? avatarUrl : previewUrl)(who.id)), loadClips(who.female)]);
  const model = gltf.scene, root = new THREE.Group();
  tidyAvatar(model);
  model.traverse(o => { o.castShadow = o.receiveShadow = false; });   // the room's one shadow map is drawn without people (engine.ts)
  await prepare(model);
  root.add(model);
  const blob = props.blob.clone(), box = props.box.clone();
  box.position.set(0, 0.88, 0.38);
  root.add(box);
  scene.add(root, blob);
  await warm(root);
  root.visible = blob.visible = box.visible = false;

  const mixer = new THREE.AnimationMixer(model), find = (n: string) => pack.find(a => a.name === n)!;
  const actions: Record<Loop, THREE.AnimationAction> = {
    idle: mixer.clipAction(inPlace(find("idle")).clip),
    walk: mixer.clipAction(inPlace(find("walk"), { keepX: true }).clip),
    sit: mixer.clipAction(inPlace(find("sit_down_chair")).clip),
    wave: mixer.clipAction(inPlace(find("wave")).clip),
  };
  const weight: Record<Loop, number> = { idle: 1, walk: 0, sit: 0, wave: 0 };
  for (const n of LOOPS) actions[n].play();
  actions.sit.paused = true;
  actions.sit.time = actions.sit.getClip().duration - 0.01;           // sat down
  actions.idle.time = seed * 11;
  let base: Loop = "idle", waving = 0, clock = seed * 10;

  const walker = createWalker(root), arms = createArms(root, model, seed);

  /** a pose at once, for a cut */
  function snap(to: Loop) {
    base = to;
    waving = 0;
    for (const n of LOOPS) weight[n] = n === to ? 1 : 0;
  }

  return {
    who, root,
    walker,
    get shown() { return root.visible; },
    hide() { root.visible = blob.visible = false; },
    /** at their desk, working */
    sit(desk: Desk) {
      walker.place(desk.x, desk.z + CHAIR_Z + 0.04, Math.PI);
      root.position.y = -0.02;                       // the clip sits on a slightly higher seat than this chair's
      root.visible = blob.visible = true;
      box.visible = false;
      snap("sit");
      arms.set("type", keysAt(desk.x, desk.z), true);
      arms.look(null, true);
    },
    stand(x: number, z: number, face: number) {
      walker.place(x, z, face);
      root.visible = blob.visible = true;
      box.visible = false;
      snap("idle");
      arms.set("none", undefined, true);
      arms.look(null, true);
    },
    /** carrying their things, from now on; `now`: at once, for a cut */
    carry(now = false) { box.visible = true; arms.set("carry", undefined, now); },
    hands(task: Task) { arms.set(task); },
    look(at: THREE.Vector3 | null) { arms.look(at); },
    wave(seconds = 3) { if (!waving) { actions.wave.time = 0.6; waving = seconds; } },

    update(dt: number) {
      if (!root.visible) return;
      clock += dt;
      walker.update(dt);
      waving = Math.max(0, waving - dt);
      const now: Loop = base === "sit" ? "sit" : walker.speed > 0.15 ? "walk" : waving > 0.4 ? "wave" : base;
      for (const n of LOOPS) {
        weight[n] += ((n === now ? 1 : 0) - weight[n]) * blend(8, dt);
        actions[n].setEffectiveWeight(weight[n]);
      }
      actions.walk.timeScale = Math.max(0.5, walker.speed);           // the clip walks 1 m/s
      arms.restore();
      mixer.update(dt);
      root.updateMatrixWorld();
      arms.apply(clock, dt);
      blob.position.set(root.position.x, 0.002, root.position.z);
    },
    dispose() {
      mixer.stopAllAction();
      scene.remove(root, blob);
      disposeAvatar(model);
    },
  };
}

export type Person = Awaited<ReturnType<typeof createPerson>>;
