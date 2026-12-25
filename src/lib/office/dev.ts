import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { asset } from "@/lib/assets";
import { disposeGeometries } from "@/lib/three/renderer";
import { V } from "@/lib/three/builder";

/**
 * The fired dev: a Mixamo character posed sitting and typing (the login screen; in /play you sit
 * down yourself, see sitting.ts). The pose is solved from target points every frame, not from a
 * sitting animation, so any Mixamo character (same "mixamorig" skeleton) can replace it. Targets
 * are in the cubicle's frame (desk front edge at z = 0, he faces −z).
 */
const MODEL = asset("/assets/models/xbot.glb");

/** Where he sits and what he works at, in world space. */
export interface Seat {
  /** the hip joints' midpoint: ~10 cm above the seat cushion */
  hip: THREE.Vector3;
  /** fingertips on the home row (F and J) */
  keys: { left: THREE.Vector3; right: THREE.Vector3 };
  /** what he looks at */
  screen: THREE.Vector3;
  /** the chair's column on the floor: the chair turns round it (sitting.ts) */
  pivot: THREE.Vector3;
}

type Pair = [THREE.Bone, THREE.Bone];
const FINGERS = ["Index", "Middle", "Ring", "Pinky"] as const;
interface Bones {
  spine: THREE.Bone; spine2: THREE.Bone; neck: THREE.Bone; head: THREE.Bone; headTop: THREE.Bone;
  up: Pair; leg: Pair; foot: Pair; toe: Pair; arm: Pair; fore: Pair; hand: Pair; tip: Pair;
  /** [side][finger][joint 0..2] */
  fingers: THREE.Bone[][][];
  thumb: THREE.Bone[][];
}

const _p = V(0, 0, 0), _c = V(0, 0, 0), _d1 = V(0, 0, 0), _d2 = V(0, 0, 0);
const _qw = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qd = new THREE.Quaternion();
const Y = V(0, 1, 0);
const CURL = [0.32, 0.38, 0.28], THUMB = [0.1, 0.18, 0.15];   // relaxed bend per finger joint, radians

/**
 * Turn a bone so its descendant `child` lands on the target (world space). getWorldPosition and
 * getWorldQuaternion refresh the bones they read, so no matrix update is needed in between.
 */
export function aim(bone: THREE.Bone, child: THREE.Object3D, target: THREE.Vector3) {
  bone.getWorldPosition(_p);
  child.getWorldPosition(_c);
  _d1.subVectors(_c, _p).normalize();
  _d2.subVectors(target, _p).normalize();
  _qd.setFromUnitVectors(_d1, _d2);
  bone.getWorldQuaternion(_qw).premultiply(_qd);
  bone.parent!.getWorldQuaternion(_qp).invert();
  bone.quaternion.copy(_qp.multiply(_qw));
}

// X Bot's bind pose (model space, metres): hip joints at y 0.972, 8.2 cm either side of centre
const HIP_Y = 0.972, HIP_Z = 0.005;

export function createDev(scene: THREE.Scene, body: THREE.Material, joints: THREE.Material, seat: Seat) {
  const root = new THREE.Group();
  root.position.set(seat.hip.x, seat.hip.y - HIP_Y, seat.hip.z + HIP_Z);
  root.rotation.y = Math.PI;                 // the model faces +z, the desk is at −z
  scene.add(root);
  root.updateMatrixWorld(true);

  let bones: Bones | null = null;
  const bind = new Map<THREE.Bone, THREE.Quaternion>();
  let disposed = false;

  new GLTFLoader().load(MODEL, gltf => {
    if (disposed) return;
    const model = gltf.scene;
    model.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const name = (mesh.material as THREE.Material).name;
      (mesh.material as THREE.Material).dispose();
      mesh.material = /Joints/.test(name) ? joints : body;
    });
    root.add(model);
    const b = (n: string) => model.getObjectByName("mixamorig" + n) as THREE.Bone;
    const pair = (n: string): Pair => [b("Left" + n), b("Right" + n)];
    bones = {
      spine: b("Spine"), spine2: b("Spine2"), neck: b("Neck"), head: b("Head"), headTop: b("HeadTop_End"),
      up: pair("UpLeg"), leg: pair("Leg"), foot: pair("Foot"), toe: pair("ToeBase"),
      arm: pair("Arm"), fore: pair("ForeArm"), hand: pair("Hand"), tip: pair("HandMiddle4"),
      fingers: ["Left", "Right"].map(s => FINGERS.map(f => [1, 2, 3].map(k => b(`${s}Hand${f}${k}`)))),
      thumb: ["Left", "Right"].map(s => [1, 2, 3].map(k => b(`${s}HandThumb${k}`))),
    };
    model.traverse(o => { if ((o as THREE.Bone).isBone) bind.set(o as THREE.Bone, o.quaternion.clone()); });
  });

  // targets, reused every frame
  const knee = V(0, 0, 0), ankle = V(0, 0, 0), tip = V(0, 0, 0), wrist = V(0, 0, 0), T = V(0, 0, 0), _w = V(0, 0, 0);
  const at = (out: THREE.Vector3, base: THREE.Vector3, x: number, y: number, z: number) => out.set(base.x + x, base.y + y, base.z + z);
  // which finger each hand is pressing, and since when
  const press = [{ finger: 0, at: 0 }, { finger: 1, at: 0 }];

  function pose(t: number, typing: boolean) {
    if (!bones) return;
    const B = bones;
    bind.forEach((q, bone) => bone.quaternion.copy(q));

    for (let i = 0; i < 2; i++) {
      const x = i === 0 ? -1 : 1;                              // his left is world −x
      aim(B.up[i], B.leg[i], at(knee, seat.hip, x * 0.115, -0.05, -0.43));
      aim(B.leg[i], B.foot[i], at(ankle, knee, x * 0.02, 0.084 - knee.y, -0.07));
      aim(B.foot[i], B.toe[i], at(T, ankle, x * 0.025, -0.087, -0.107));   // flat on the floor, toes a little out
    }

    // lean toward the keyboard, with breathing; the upper back rounds a little more than the lower
    const breathe = Math.sin(t * 1.5) * 0.004;
    B.spine.getWorldPosition(_w);
    aim(B.spine, B.spine2, at(T, _w, 0, 0.19, -0.035 + breathe));
    B.spine2.getWorldPosition(_w);
    aim(B.spine2, B.neck, at(T, _w, 0, 0.16, -0.06 + breathe));

    // look at the screen; now and then glance down at the keys or drift
    B.head.getWorldPosition(_w);
    const glance = typing ? 0.06 * Math.max(0, Math.sin(t * 0.7) - 0.6) : 0;
    _d2.subVectors(seat.screen, _w).normalize();
    _d1.set(0, 1, 0).addScaledVector(_d2, -_d2.y).normalize();             // "up" for a head facing the screen
    aim(B.head, B.headTop, at(T, _w, _d1.x * 0.18 + Math.sin(t * 0.41) * 0.006, _d1.y * 0.18, _d1.z * 0.18 - glance - 0.02));

    for (let i = 0; i < 2; i++) {
      const x = i === 0 ? -1 : 1;
      const pr = press[i];
      if (typing && t - pr.at > 0.11 + ((i * 0.37 + t * 13.1) % 1) * 0.08) { pr.finger = Math.floor(((t * 7.3 + i * 0.61) % 1) * 4); pr.at = t; }
      const sway = typing ? Math.sin(t * 2.1 + i * 2) * 0.012 : 0;
      at(tip, i === 0 ? seat.keys.left : seat.keys.right, sway, typing ? 0 : 0.006, 0);
      at(wrist, tip, x * 0.005, 0.034, 0.115);
      aim(B.arm[i], B.fore[i], at(T, wrist, x * 0.1, -0.07, 0.255));     // elbow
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
  }

  function dispose() {
    disposed = true;
    disposeGeometries(root);
    scene.remove(root);
  }

  return {
    pose, dispose,
    /** the loaded model, or null while it loads */
    get model() { return bones ? root : null; },
  };
}

export type Dev = ReturnType<typeof createDev>;
