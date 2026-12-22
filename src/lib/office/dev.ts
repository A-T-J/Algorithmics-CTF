import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { disposeGeometries } from "@/lib/three/renderer";
import { V } from "@/lib/three/builder";
import { blendPose, HANDOVER, takePose, type BonePose } from "./bones";

/**
 * You: a Mixamo character posed sitting and typing. The pose is solved from target points every
 * frame, not from a sitting animation, so any Mixamo character (same "mixamorig" skeleton) can
 * replace it. Targets are in the chair's frame: its column on the floor, turned with the chair
 * (at rest the desk's front edge is at world z = 0 and he faces −z).
 *
 * The same solver sits him down: a SeatPose says how far he is from standing in front of the
 * chair to typing at the desk, and every target is blended along it.
 */
const MODEL = "/assets/models/xbot.glb";

/** Where he sits and what he works at, in world space. */
export interface Seat {
  /** the hip joints' midpoint: ~10 cm above the seat cushion */
  hip: THREE.Vector3;
  /** fingertips on the home row (F and J) */
  keys: { left: THREE.Vector3; right: THREE.Vector3 };
  /** what he looks at */
  screen: THREE.Vector3;
  /** the chair's column on the floor: he turns round it with the chair */
  pivot: THREE.Vector3;
}

/**
 * How far along sitting down he is: each part runs 0..1, except `swivel`, the radians the chair is
 * turned from square to the desk. SEATED, at the keyboard, is the pose he has always had.
 */
export interface SeatPose {
  swivel: number;
  /** 0: standing just in front of the seat, feet where he stopped; 1: down on the cushion */
  sit: number;
  /** 0: feet where he stood; 1: in under the desk (he steps them round as the chair turns back) */
  feet: number;
  /** 0: hands at rest (hanging, or on his thighs once he sits); 1: on the home row */
  hands: number;
}
export const SEATED: Readonly<SeatPose> = { swivel: 0, sit: 1, feet: 1, hands: 1 };

/** Where he stands to sit down: his feet this far in front of the chair's column. */
export const STAND = 0.34;

type Pair = [THREE.Bone, THREE.Bone];
const FINGERS = ["Index", "Middle", "Ring", "Pinky"] as const;
interface Bones {
  spine: THREE.Bone; spine2: THREE.Bone; neck: THREE.Bone; head: THREE.Bone; headTop: THREE.Bone;
  up: Pair; leg: Pair; foot: Pair; toe: Pair; arm: Pair; fore: Pair; hand: Pair; tip: Pair;
  /** [side][finger][joint 0..2] */
  fingers: THREE.Bone[][][];
  thumb: THREE.Bone[][];
}

const _p = V(0, 0, 0), _c = V(0, 0, 0), _d1 = V(0, 0, 0), _d2 = V(0, 0, 0), _ac = V(0, 0, 0), _n = V(0, 0, 0);
const _qw = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qd = new THREE.Quaternion();
const Y = V(0, 1, 0);
const CURL = [0.32, 0.38, 0.28], THUMB = [0.1, 0.18, 0.15];   // relaxed bend per finger joint, radians

const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
const ease = (k: number) => k * k * (3 - 2 * k);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * Turn a bone so its descendant `child` lands on the target (world space). getWorldPosition and
 * getWorldQuaternion refresh the bones they read, so no matrix update is needed in between.
 */
function aim(bone: THREE.Bone, child: THREE.Object3D, target: THREE.Vector3) {
  bone.getWorldPosition(_p);
  child.getWorldPosition(_c);
  _d1.subVectors(_c, _p).normalize();
  _d2.subVectors(target, _p).normalize();
  _qd.setFromUnitVectors(_d1, _d2);
  bone.getWorldQuaternion(_qw).premultiply(_qd);
  bone.parent!.getWorldQuaternion(_qp).invert();
  bone.quaternion.copy(_qp.multiply(_qw));
}

/** Two-bone IK: where the middle joint of a chain a → c goes, with these lengths, bending toward `pole`. */
function bend(out: THREE.Vector3, a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3) {
  _ac.subVectors(c, a);
  const d = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, _ac.length()));
  _ac.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  _n.copy(pole).addScaledVector(_ac, -pole.dot(_ac)).normalize();
  return out.copy(a).addScaledVector(_ac, along).addScaledVector(_n, off);
}

/** Toward `to` with the hand lifted first, so it clears the desk's edge on its way up to the keys. */
function reach(out: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3, k: number) {
  const up = ease(clamp01(k / 0.6)), over = ease(clamp01((k - 0.3) / 0.7));
  return out.set(lerp(from.x, to.x, over), lerp(from.y, to.y, up) + 0.1 * Math.sin(Math.PI * k), lerp(from.z, to.z, over));
}

// X Bot's bind pose (model space, metres): hip joints at y 0.972, 8.2 cm either side of centre
const HIP_Y = 0.972, HIP_Z = 0.005;

export function createDev(scene: THREE.Scene, body: THREE.Material, joints: THREE.Material, seat: Seat, original = false) {
  const root = new THREE.Group();
  scene.add(root);

  let bones: Bones | null = null, model: THREE.Object3D | null = null;
  const bind = new Map<THREE.Bone, { q: THREE.Quaternion; p: THREE.Vector3 }>();
  // limb lengths, measured once the skeleton is in
  let thigh = 0.44, shin = 0.43, upper = 0.28, fore = 0.26;
  let disposed = false;

  new GLTFLoader().load(MODEL, gltf => {
    if (disposed) return;
    model = gltf.scene;
    model.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      if (original) return;                      // keep the GLB's own materials: the walker's look (interact mode)
      const name = (mesh.material as THREE.Material).name;
      (mesh.material as THREE.Material).dispose();
      mesh.material = /Joints/.test(name) ? joints : body;
    });
    root.add(model);
    const b = (n: string) => model!.getObjectByName("mixamorig" + n) as THREE.Bone;
    const pair = (n: string): Pair => [b("Left" + n), b("Right" + n)];
    bones = {
      spine: b("Spine"), spine2: b("Spine2"), neck: b("Neck"), head: b("Head"), headTop: b("HeadTop_End"),
      up: pair("UpLeg"), leg: pair("Leg"), foot: pair("Foot"), toe: pair("ToeBase"),
      arm: pair("Arm"), fore: pair("ForeArm"), hand: pair("Hand"), tip: pair("HandMiddle4"),
      fingers: ["Left", "Right"].map(s => FINGERS.map(f => [1, 2, 3].map(k => b(`${s}Hand${f}${k}`)))),
      thumb: ["Left", "Right"].map(s => [1, 2, 3].map(k => b(`${s}HandThumb${k}`))),
    };
    model.traverse(o => { if ((o as THREE.Bone).isBone) bind.set(o as THREE.Bone, { q: o.quaternion.clone(), p: o.position.clone() }); });
    model.updateMatrixWorld(true);
    const gap = (a: THREE.Object3D, c: THREE.Object3D) => a.getWorldPosition(_p).distanceTo(c.getWorldPosition(_c));
    thigh = gap(bones.up[0], bones.leg[0]); shin = gap(bones.leg[0], bones.foot[0]);
    upper = gap(bones.arm[0], bones.fore[0]); fore = gap(bones.fore[0], bones.hand[0]);
  });

  // the chair's frame: local (x, y, z) → world, turned by `swivel` round the column
  let cos = 1, sin = 0;
  const dir = (out: THREE.Vector3, x: number, y: number, z: number) => out.set(x * cos + z * sin, y, -x * sin + z * cos);
  const point = (out: THREE.Vector3, x: number, y: number, z: number) => dir(out, x, y, z).add(seat.pivot);
  const off = (out: THREE.Vector3, base: THREE.Vector3, x: number, y: number, z: number) => dir(out, x, y, z).add(base);
  // desk-frame offsets for the typing pose (the desk doesn't turn)
  const at = (out: THREE.Vector3, base: THREE.Vector3, x: number, y: number, z: number) => out.set(base.x + x, base.y + y, base.z + z);

  // his hips, in the chair's frame: seated on the cushion, and standing just in front of it
  const seated = seat.hip.clone().sub(seat.pivot);
  const standY = () => 0.084 + (thigh + shin) * 0.985;     // ankles 8.4 cm up, knees all but straight

  // targets, reused every frame
  const knee = V(0, 0, 0), ankle = V(0, 0, 0), toe = V(0, 0, 0), hipJ = V(0, 0, 0), T = V(0, 0, 0), _w = V(0, 0, 0);
  const tip = V(0, 0, 0), wrist = V(0, 0, 0), elbow = V(0, 0, 0), shoulder = V(0, 0, 0), pole = V(0, 0, 0);
  const tipK = V(0, 0, 0), wristK = V(0, 0, 0), elbowK = V(0, 0, 0), tipR = V(0, 0, 0), wristR = V(0, 0, 0), tmp = V(0, 0, 0);
  const knees = [V(0, 0, 0), V(0, 0, 0)], hips = [V(0, 0, 0), V(0, 0, 0)];
  // which finger each hand is pressing, and since when
  const press = [{ finger: 0, at: 0 }, { finger: 1, at: 0 }];
  // a pose handed over from the walker, blended out over HANDOVER seconds
  let from: BonePose | null = null, fromAt = -1;

  function pose(t: number, typing: boolean, p: Readonly<SeatPose> = SEATED) {
    if (!bones || !model) return;
    const B = bones;
    bind.forEach((b, bone) => { bone.quaternion.copy(b.q); bone.position.copy(b.p); });
    cos = Math.cos(p.swivel); sin = Math.sin(p.swivel);

    // hips: from over his feet, back (early) and down (steadily) onto the cushion
    const s = clamp01(p.sit), back = 1 - (1 - s) * (1 - s), down = ease(s);
    const hy = lerp(standY(), seated.y, down), hz = lerp(-STAND - 0.01, seated.z, back);
    point(root.position, seated.x, hy - HIP_Y, hz + HIP_Z);
    root.rotation.y = Math.PI + p.swivel;        // the model faces +z, the chair −z

    for (let i = 0; i < 2; i++) {
      const x = i === 0 ? -1 : 1;                              // his left is −x
      // feet: planted where he stood, then stepped in under the desk, left first, each lifted on the way
      const f = clamp01(p.feet * 1.7 - i * 0.7), fe = ease(f);
      point(ankle, lerp(x * 0.1, x * 0.135, fe), 0.084 + 0.07 * Math.sin(Math.PI * f), lerp(-STAND - 0.01, seated.z - 0.5, fe));
      B.up[i].getWorldPosition(hipJ);
      bend(knee, hipJ, ankle, thigh, shin, dir(pole, x * 0.25, 0, -1));          // knees forward, a little out
      // seated with his feet home: the knee exactly where the seated pose has always put it
      const home = s * fe;
      if (home > 0) knee.lerp(point(T, seated.x + x * 0.115, seated.y - 0.05, seated.z - 0.43), home);
      aim(B.up[i], B.leg[i], knee);
      aim(B.leg[i], B.foot[i], ankle);
      aim(B.foot[i], B.toe[i], off(toe, ankle, x * 0.025, -0.087, -0.107));     // flat on the floor, toes a little out
      knees[i].copy(knee); hips[i].copy(hipJ);
    }

    // lean toward the keyboard, with breathing; the upper back rounds a little more than the lower.
    // Sitting down he hinges forward over his feet, then settles back.
    const breathe = Math.sin(t * 1.5) * 0.004, hinge = Math.sin(Math.PI * s);
    B.spine.getWorldPosition(_w);
    aim(B.spine, B.spine2, off(T, _w, 0, 0.19, (-0.035 + breathe) * s - 0.1 * hinge));
    B.spine2.getWorldPosition(_w);
    aim(B.spine2, B.neck, off(T, _w, 0, 0.16, (-0.06 + breathe) * s - 0.07 * hinge));

    // look ahead, then at the screen as the chair comes round; now and then glance down at the keys or drift
    B.head.getWorldPosition(_w);
    const toScreen = Math.max(ease(clamp01(p.feet)), p.hands);
    off(T, _w, 0, -0.25, -1).lerp(seat.screen, toScreen);
    const glance = typing ? 0.06 * Math.max(0, Math.sin(t * 0.7) - 0.6) : 0;
    _d2.subVectors(T, _w).normalize();
    _d1.set(0, 1, 0).addScaledVector(_d2, -_d2.y).normalize();             // "up" for a head facing the screen
    off(T, _w, Math.sin(t * 0.41) * 0.006, 0, -glance - 0.02).addScaledVector(_d1, 0.18);
    aim(B.head, B.headTop, T);

    const hk = ease(clamp01(p.hands));
    for (let i = 0; i < 2; i++) {
      const x = i === 0 ? -1 : 1;
      // on the keys, as he has always typed
      const pr = press[i];
      if (typing && t - pr.at > 0.11 + ((i * 0.37 + t * 13.1) % 1) * 0.08) { pr.finger = Math.floor(((t * 7.3 + i * 0.61) % 1) * 4); pr.at = t; }
      const sway = typing ? Math.sin(t * 2.1 + i * 2) * 0.012 : 0;
      at(tipK, i === 0 ? seat.keys.left : seat.keys.right, sway, typing ? 0 : 0.006, 0);
      at(wristK, tipK, x * 0.005, 0.034, 0.115);
      at(elbowK, wristK, x * 0.1, -0.07, 0.255);

      if (hk < 1) {
        // at rest: hanging while he stands, on top of his thigh once he sits
        B.arm[i].getWorldPosition(shoulder);
        off(wristR, shoulder, x * 0.07, -0.5, -0.03);
        off(tipR, wristR, x * 0.01, -0.17, -0.02);
        if (s > 0) {
          tmp.lerpVectors(hips[i], knees[i], 0.75);
          tmp.y += 0.07;
          off(T, tmp, 0, 0.03, -0.09);                         // fingertips over the thigh, wrist back toward the hip
          tipR.lerp(T, ease(s));
          wristR.lerp(off(tmp, T, x * 0.01, 0.035, 0.16), ease(s));
        }
        reach(wrist, wristR, wristK, hk);
        reach(tip, tipR, tipK, hk);
        bend(elbow, shoulder, wrist, upper, fore, dir(pole, x * 0.5, -0.6, 0.6)).lerp(elbowK, hk);   // elbows back and out
      } else {
        tip.copy(tipK); wrist.copy(wristK); elbow.copy(elbowK);
      }
      aim(B.arm[i], B.fore[i], elbow);
      aim(B.fore[i], B.hand[i], wrist);
      aim(B.hand[i], B.tip[i], tip);
      // relaxed curl; the pressing finger dips for a moment
      const side = i === 0 ? 1 : -1;
      for (let f = 0; f < 4; f++) {
        const down = typing && f === pr.finger ? Math.max(0, 1 - (t - pr.at) / 0.09) * 0.35 : 0;
        for (let k = 0; k < 3; k++) B.fingers[i][f][k].rotateOnAxis(Y, side * (CURL[k] + down * (k === 0 ? 1 : 0.6)));
      }
      for (let k = 0; k < 3; k++) B.thumb[i][k].rotateOnAxis(Y, side * THUMB[k]);
    }

    if (from) {
      if (fromAt < 0) fromAt = t;
      const w = ease(clamp01((t - fromAt) / HANDOVER));
      blendPose(model, from, w);
      if (w >= 1) from = null;
    }
  }

  function dispose() {
    disposed = true;
    if (original) root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.Material).dispose(); });
    disposeGeometries(root);
    scene.remove(root);
  }

  return {
    pose, dispose,
    /** hide him while the player walks around (interact mode) */
    setVisible(v: boolean) { root.visible = v; },
    get visible() { return root.visible; },
    /** the loaded model, or null while it loads */
    get model() { return bones ? root : null; },
    /** his pose right now, for the walker to take over from */
    takePose: () => (model ? takePose(model) : new Map() as BonePose),
    /** start from the walker's pose and blend into his own */
    blendFrom(pose: BonePose) { from = pose; fromAt = -1; },
  };
}

export type Dev = ReturnType<typeof createDev>;
