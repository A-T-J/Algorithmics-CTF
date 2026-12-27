import type * as THREE from "three";

/**
 * Ankle heights over its lowest (m): swung above UP, then down again below DOWN is a step. The heel lands
 * with the toes still up, the ankle 5-6 cm high: waiting for a flat foot sounds an eighth of a second late.
 */
const UP = 0.09, DOWN = 0.075;
/** hip heights as a share of standing: below SAT you are on the chair, above RISEN you left it */
const SAT = 0.72, RISEN = 0.78;

/**
 * Watches the player's own bones, so sounds land when the foot does (and when the chair takes the weight),
 * whoever they walk as and however fast. Call update() once a frame. `body`: theirs and nobody else's, null while
 * there is none; heights are measured from it, so an elevator is not a step.
 */
export function createBodyWatch(body: () => THREE.Object3D | null, on: { step(): void; sit(): void; rise(): void }) {
  let whose: THREE.Object3D | null = null, hips: THREE.Object3D | null = null, stand = 0, sat = false;
  let feet: { bone: THREE.Object3D; low: number; up: boolean }[] = [];
  const height = (o: THREE.Object3D) => o.matrixWorld.elements[13] - whose!.matrixWorld.elements[13];

  function find() {
    hips = null; feet = []; stand = 0; sat = false;
    whose?.traverse(o => {
      if (!(o as THREE.Bone).isBone) return;
      if (/(L|R|Left|Right)_?Foot$/.test(o.name)) feet.push({ bone: o, low: Infinity, up: false });
      else if (!hips && /(Pelvis|Hips)$/.test(o.name)) hips = o;
    });
  }

  return {
    update(walking: boolean) {
      const now = body();
      if (now !== whose) { whose = now; find(); }
      if (!hips) return;
      const h = height(hips);
      stand = Math.max(stand, h);
      if (!sat && h < stand * SAT) { sat = true; on.sit(); }
      else if (sat && h > stand * RISEN) { sat = false; on.rise(); }
      for (const f of feet) {
        const y = height(f.bone);
        if (!sat && h > stand * 0.9) f.low = Math.min(f.low, y);     // its height flat on the floor
        if (y > f.low + UP) f.up = true;
        else if (f.up && y < f.low + DOWN) { f.up = false; if (walking && !sat) on.step(); }
      }
    },
  };
}
