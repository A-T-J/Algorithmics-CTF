import * as THREE from "three";
import { V } from "@/lib/three/builder";
import { aim } from "@/lib/office/dev";

/*
 * What the crew's animation pack has no clips for (it is idle, walk, sit, stand and wave): typing, clapping
 * and carrying a box, plus looking at something. The clip poses the body first; then the arms are solved to
 * where the hands should be, and faded in by a weight.
 */

const SIDES = ["L", "R"] as const;
export interface Arm { upper: THREE.Bone; fore: THREE.Bone; hand: THREE.Bone; finger: THREE.Bone; a: number; b: number }

const _s = V(0, 0, 0), _w = V(0, 0, 0), _e = V(0, 0, 0), _d = V(0, 0, 0), _k = V(0, 0, 0), _t = V(0, 0, 0);
const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const UP = V(0, 1, 0);

/** Turn a bone by `angle` round a world axis. */
export function turn(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  bone.parent!.getWorldQuaternion(_qp);
  _qi.copy(_qp).invert();
  _q.setFromAxisAngle(axis, angle).multiply(_qp).premultiply(_qi);
  bone.quaternion.premultiply(_q);
}

/** An arm of the body in `model`, by side. */
export function armOf(model: THREE.Object3D, side: "L" | "R"): Arm {
  const bone = (n: string) => model.getObjectByName(`Bip01_${side}_${n}`) as THREE.Bone;
  const [upper, fore, hand, finger] = [bone("UpperArm"), bone("Forearm"), bone("Hand"), bone("Finger21")];
  const far = (a: THREE.Object3D, b: THREE.Object3D) => a.getWorldPosition(_s).distanceTo(b.getWorldPosition(_w));
  return { upper, fore, hand, finger, a: far(upper, fore), b: far(fore, hand) };
}

/** The wrist to `wrist` and the fingers toward `tip`, the elbow bent toward `pole` (a direction), all in world space. */
export function solveArm(a: Arm, wrist: THREE.Vector3, tip: THREE.Vector3, pole: THREE.Vector3) {
  // the elbow: on the circle both bones allow, on the side of the pole
  a.upper.getWorldPosition(_s);
  _d.subVectors(wrist, _s);
  const c = Math.min(_d.length(), (a.a + a.b) * 0.995), along = (a.a * a.a - a.b * a.b + c * c) / (2 * c);
  _d.normalize();
  _k.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  _e.copy(_s).addScaledVector(_d, along).addScaledVector(_k, Math.sqrt(Math.max(0, a.a * a.a - along * along)));
  aim(a.upper, a.fore, _e);
  aim(a.fore, a.hand, wrist);
  aim(a.hand, a.finger, tip);
}

/** What the hands are doing. */
export type Task = "none" | "type" | "clap" | "carry";
export interface Keys { left: THREE.Vector3; right: THREE.Vector3; mouse: THREE.Vector3 }

/** `root` is the body's frame: +z is ahead of them, +x is their left. */
export function createArms(root: THREE.Object3D, model: THREE.Object3D, seed = 0) {
  const bone = (n: string) => model.getObjectByName(`Bip01_${n}`) as THREE.Bone;
  model.updateWorldMatrix(true, true);
  const arms = SIDES.map(s => ({ ...armOf(model, s), w: 0 }));
  const neck = bone("Neck"), head = bone("Head");
  const posed = [...arms.flatMap(a => [a.upper, a.fore, a.hand]), neck, head];
  const clip = posed.map(b => b.quaternion.clone());
  let dirty = false, task: Task = "none", shown: Task = "none", keys: Keys | null = null;
  let look: THREE.Vector3 | null = null, yaw = 0, pitch = 0;
  let mouse = 0, mousing = false, changeAt = 2 + seed * 5;
  const wrist = V(0, 0, 0), tip = V(0, 0, 0), pole = V(0, 0, 0), local = (out: THREE.Vector3, x: number, y: number, z: number) => root.localToWorld(out.set(x, y, z));

  /** where hand `i` (0 left, 1 right) goes for the task: the wrist, and what the fingers point at */
  function place(i: number, t: number) {
    const x = i ? -1 : 1;
    if (shown === "type" && keys) {
      const r = t * 9 + seed * 17 + i * 2.1, down = Math.max(0, Math.sin(r) * Math.sin(r * 0.37 + i)) * 0.012;
      tip.copy(i ? keys.right : keys.left);
      if (i) tip.lerp(keys.mouse, mouse);
      const still = i ? 1 - mouse : 1;
      tip.x += (Math.sin(t * 2.3 + seed * 9 + i * 2) * 0.03) * still + Math.sin(t * 1.7 + seed) * 0.02 * (1 - still);
      tip.y += 0.012 - down * still;
      _d.set(0, 0, -1).transformDirection(root.matrixWorld);     // back from the desk, towards them
      wrist.copy(tip).addScaledVector(_d, 0.13).addScaledVector(UP, 0.045);
    } else if (shown === "clap") {
      const beat = 0.5 + 0.5 * Math.cos(t * (21 + seed * 4) + seed * 6), gap = 0.012 + 0.075 * beat;
      local(wrist, x * (gap + 0.035), 1.13, 0.27);
      local(tip, x * gap * 0.8, 1.27, 0.36);
    } else {
      local(wrist, x * 0.205, 1.0, 0.27);
      local(tip, x * 0.2, 1.0, 0.42);
    }
  }

  return {
    /** what the hands do; they fade over to it. \`at\`: the keyboard and mouse, for typing */
    set(next: Task, at?: Keys, now = false) {
      task = next;
      if (at) keys = at;
      if (now) { shown = next; for (const a of arms) a.w = next === "none" ? 0 : 1; }
    },
    /** turn the head to a point in the room, or back */
    look(at: THREE.Vector3 | null, now = false) { look = at; if (now) yaw = pitch = 0; },
    /** before the clips play: give them back the bones as they left them (a mixer skips values that did not change) */
    restore() { if (dirty) posed.forEach((b, i) => b.quaternion.copy(clip[i])); dirty = false; },
    /** after the clips */
    apply(t: number, dt: number) {
      posed.forEach((b, i) => clip[i].copy(b.quaternion));
      dirty = true;
      const k = 1 - Math.exp(-dt * 7);
      // from one task to another through the clip's own arms
      const target = task === shown && task !== "none" ? 1 : 0;
      for (const a of arms) a.w += (target - a.w) * k;
      if (task !== shown && arms[0].w < 0.08) shown = task;
      if (t > changeAt) { mousing = !mousing; changeAt = t + (mousing ? 1.5 : 4) + ((t * 7.3 + seed) % 1) * 4; }
      mouse += ((mousing ? 1 : 0) - mouse) * (1 - Math.exp(-dt * 5));

      // the head, shared with the neck; the eyes do the rest
      let wantYaw = 0, wantPitch = 0;
      if (look) {
        head.getWorldPosition(_s);
        root.worldToLocal(_t.copy(look)).sub(root.worldToLocal(_w.copy(_s)));
        wantYaw = THREE.MathUtils.clamp(Math.atan2(_t.x, _t.z), -1.15, 1.15);
        wantPitch = THREE.MathUtils.clamp(-Math.atan2(_t.y, Math.hypot(_t.x, _t.z)), -0.5, 0.5);
      }
      const h = 1 - Math.exp(-dt * 5);
      yaw += (wantYaw - yaw) * h;
      pitch += (wantPitch - pitch) * h;
      if (Math.abs(yaw) + Math.abs(pitch) > 0.004) {
        _k.set(1, 0, 0).transformDirection(root.matrixWorld);
        for (const [b, share] of [[neck, 0.4], [head, 0.6]] as const) { turn(b, UP, yaw * share); turn(b, _k, pitch * share); }
      }

      if (shown === "none" || arms[0].w < 0.01) return;
      arms.forEach((a, i) => {
        place(i, t);
        // the elbows hang down, a little out and back
        solveArm(a, wrist, tip, pole.set(i ? -0.45 : 0.45, -1, -0.35).transformDirection(root.matrixWorld));
        if (a.w < 0.995) [a.upper, a.fore, a.hand].forEach((b, j) => { _q.copy(b.quaternion); b.quaternion.slerpQuaternions(clip[i * 3 + j], _q, a.w); });
      });
    },
  };
}

export type Arms = ReturnType<typeof createArms>;
