import * as THREE from "three";

/**
 * A pose as every bone's local rotation and position, by name. The walker and the sitter are two
 * copies of the same Mixamo model, so one can take over from the other mid-move without a pop.
 */
export type BonePose = Map<string, { q: THREE.Quaternion; p: THREE.Vector3 }>;

export function takePose(model: THREE.Object3D): BonePose {
  const pose: BonePose = new Map();
  model.traverse(o => { if ((o as THREE.Bone).isBone) pose.set(o.name, { q: o.quaternion.clone(), p: o.position.clone() }); });
  return pose;
}

const _q = new THREE.Quaternion(), _p = new THREE.Vector3();

/** Mix `from` into the pose the model is in now: w 0 is all `from`, 1 leaves it as it is. */
export function blendPose(model: THREE.Object3D, from: BonePose, w: number) {
  model.traverse(o => {
    const f = (o as THREE.Bone).isBone ? from.get(o.name) : undefined;
    if (!f) return;
    _q.copy(o.quaternion);
    o.quaternion.copy(f.q).slerp(_q, w);
    _p.copy(o.position);
    o.position.copy(f.p).lerp(_p, w);
  });
}

/** Hand-overs take this long. */
export const HANDOVER = 0.3;
