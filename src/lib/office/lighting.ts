import * as THREE from "three";

/**
 * The light in the whole map: the grid of ceiling panels as one soft light from above, daylight from the windows, and
 * what bounces around. There are no other lights anywhere, so every material needs one kind of shader. What changes is
 * how bright they are: the office goes dark when its lamps do (the prologue), the rooms behind it never.
 */
export function createLighting(scene: THREE.Scene) {
  const sky = new THREE.HemisphereLight(0xf3f2ee, 0x6a6e76, 2.8);
  // a little behind us, so the faces we see are lit
  const ceiling = new THREE.DirectionalLight(0xfff3e4, 1.5);
  ceiling.position.set(1.5, 9, 6.5);
  ceiling.target.position.set(0, 0, -1.5);
  // cool, from the front
  const window = new THREE.DirectionalLight(0xdbe7ff, 0.7);
  window.position.set(-1, 2.2, -14);
  window.target.position.set(0, 1, 0);
  scene.add(sky, ceiling, ceiling.target, window, window.target);

  const full = { sky: sky.intensity, ceiling: ceiling.intensity, window: window.intensity };
  const plain = { sky: sky.color.clone(), ceiling: ceiling.color.clone() }, RED = new THREE.Color(1, 0.12, 0.08);

  return {
    sky, ceiling, window,
    /** how many of the office's lamps are on, 0 to 1 */
    office: 1,
    /** Set them for a picture taken in the office (`inside` 0), in the rooms behind it (1), or in between. `alarm`: 0 to 1, red. */
    apply(inside: number, alarm = 0) {
      const level = THREE.MathUtils.lerp(this.office, 1, inside);
      sky.intensity = full.sky * (0.4 + 0.6 * level);
      ceiling.intensity = full.ceiling * (0.12 + 0.88 * level);
      window.intensity = full.window * (1 - 0.6 * inside);
      sky.color.copy(plain.sky).lerp(RED, alarm * 0.8);
      ceiling.color.copy(plain.ceiling).lerp(RED, alarm);
    },
  };
}
export type Lighting = ReturnType<typeof createLighting>;
