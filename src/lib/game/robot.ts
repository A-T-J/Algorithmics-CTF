import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Room } from "./rooms";

/** AlgoBot is "RobotExpressive" by Tomás Laulhé, CC0, from the three.js examples. */
const MODEL = "/assets/models/algobot.glb";
const HEIGHT = 1.45, MODEL_HEIGHT = 4.79;     // metres, model units
const SPEED = 1.0, TURN = 0.6;                // m/s, seconds per turn

type Phase = "away" | "walk" | "turn" | "wave" | "idle";

/** The model faces +z. */
const heading = (dx: number, dz: number) => Math.atan2(dx, dz);
const ease = (x: number) => x * x * (3 - 2 * x);

/**
 * AlgoBot walks into the room, turns to the security camera and waves, then faces the keypad.
 * He is moved from scene to scene, so only one copy exists.
 */
export function createRobot(manager: THREE.LoadingManager) {
  const root = new THREE.Group();
  const actions = new Map<string, THREE.AnimationAction>();
  let mixer: THREE.AnimationMixer | null = null;
  let room: Room | null = null;
  let disposed = false;
  const s = { phase: "away" as Phase, t0: 0, dur: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), a0: 0, a1: 0, next: "idle" as Phase };

  function play(name: string, fade = 0.3) {
    for (const [n, a] of actions) {
      if (n === name) a.reset().setEffectiveWeight(1).fadeIn(fade).play();
      else if (a.isRunning()) a.fadeOut(fade);
    }
  }
  function turn(to: number, next: Phase, now: number) {
    Object.assign(s, { phase: "turn", t0: now, a0: root.rotation.y, a1: to, next });
  }

  new GLTFLoader(manager).load(MODEL, gltf => {
    if (disposed) return;
    const model = gltf.scene;
    model.scale.setScalar(HEIGHT / MODEL_HEIGHT);
    model.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; }
    });
    root.add(model);
    mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) actions.set(clip.name, mixer.clipAction(clip));
    const wave = actions.get("Wave");
    if (wave) { wave.setLoop(THREE.LoopOnce, 1); wave.clampWhenFinished = true; }
    play(s.phase === "walk" ? "Walking" : "Idle", 0);
  });

  return {
    /** Walk into `next` from its door side, or appear at the keypad when `instant`. */
    enter(next: Room, now: number, instant: boolean) {
      room = next;
      next.scene.add(root);
      if (instant) {
        root.position.copy(next.stand);
        root.rotation.y = heading(0, -1);
        s.phase = "idle";
        play("Idle", 0);
        return;
      }
      const d = next.stand.clone().sub(next.enter);
      root.position.copy(next.enter);
      root.rotation.y = heading(d.x, d.z);
      Object.assign(s, { phase: "walk", t0: now, dur: d.length() / SPEED });
      s.from.copy(next.enter);
      s.to.copy(next.stand);
      play("Walking", 0.2);
    },

    /** Advance the animation. Returns true while he is visible, so his shadow gets redrawn. */
    update(dt: number, now: number) {
      mixer?.update(dt);
      if (!room) return false;
      const k = now - s.t0;
      if (s.phase === "walk") {
        const u = Math.min(1, k / s.dur);
        root.position.lerpVectors(s.from, s.to, u);
        if (u >= 1) {
          play("Idle");
          const cam = room.camera.position;
          turn(heading(cam.x - root.position.x, cam.z - root.position.z), "wave", now);
        }
      } else if (s.phase === "turn") {
        const u = Math.min(1, k / TURN), d = s.a1 - s.a0;
        root.rotation.y = s.a0 + Math.atan2(Math.sin(d), Math.cos(d)) * ease(u);
        if (u >= 1) {
          if (s.next === "wave") { play("Wave", 0.25); Object.assign(s, { phase: "wave", t0: now }); }
          else s.phase = "idle";
        }
      } else if (s.phase === "wave") {
        const length = actions.get("Wave")?.getClip().duration ?? 1.5;
        if (k > length - 0.3) { play("Idle"); turn(heading(0, -1), "idle", now); }
      }
      return true;
    },

    dispose() {
      disposed = true;
      root.removeFromParent();
      root.traverse(o => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const mat of [m.material].flat()) mat.dispose();
      });
    },
  };
}
