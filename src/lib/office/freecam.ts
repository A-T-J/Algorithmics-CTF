import * as THREE from "three";

/**
 * Fly-through camera for exploring the office (no collision: it goes through walls).
 * Click the picture to take the mouse, Esc to give it back.
 * Mouse looks, WASD / arrows fly where you look, E / Space up, Q / C down, Shift 3x, wheel changes speed.
 */
export function createFreecam(camera: THREE.PerspectiveCamera, el: HTMLElement, from: THREE.Vector3, at: THREE.Vector3) {
  const pos = new THREE.Vector3();
  let yaw = 0, pitch = 0, speed = 1.5;          // metres per second
  const keys = new Set<string>();
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  function place(p: THREE.Vector3, look: THREE.Vector3) {
    pos.copy(p);
    const d = look.clone().sub(p).normalize();
    yaw = Math.atan2(-d.x, -d.z);
    pitch = Math.asin(clamp(d.y, -1, 1));
  }
  place(from, at);

  const locked = () => document.pointerLockElement === el;
  const onClick = () => { if (!locked()) el.requestPointerLock(); };
  const onMouse = (e: MouseEvent) => {
    if (!locked()) return;
    yaw -= e.movementX * 0.0022;
    pitch = clamp(pitch - e.movementY * 0.0022, -1.55, 1.55);
  };
  const onDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;   // leave browser shortcuts alone
    keys.add(e.code);
    if (e.code === "Space") e.preventDefault();
  };
  const onUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  const onWheel = (e: WheelEvent) => { e.preventDefault(); speed = clamp(speed * Math.exp(-e.deltaY * 0.001), 0.2, 12); };

  el.addEventListener("click", onClick);
  el.addEventListener("wheel", onWheel, { passive: false });
  addEventListener("mousemove", onMouse);
  addEventListener("keydown", onDown);
  addEventListener("keyup", onUp);
  addEventListener("blur", onBlur);

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  const held = (...codes: string[]) => codes.some(c => keys.has(c));

  return {
    place,
    get position() { return pos; },
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    get speed() { return speed; },

    update(dt: number) {
      const cp = Math.cos(pitch);
      fwd.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      move.set(0, 0, 0);
      if (held("KeyW", "ArrowUp")) move.add(fwd);
      if (held("KeyS", "ArrowDown")) move.sub(fwd);
      if (held("KeyD", "ArrowRight")) move.add(right);
      if (held("KeyA", "ArrowLeft")) move.sub(right);
      if (held("KeyE", "Space")) move.y += 1;
      if (held("KeyQ", "KeyC")) move.y -= 1;
      if (move.lengthSq() > 0) pos.addScaledVector(move.normalize(), speed * (held("ShiftLeft", "ShiftRight") ? 3 : 1) * dt);
      camera.position.copy(pos);
      camera.rotation.set(pitch, yaw, 0, "YXZ");
    },

    dispose() {
      if (locked()) document.exitPointerLock();
      el.removeEventListener("click", onClick);
      el.removeEventListener("wheel", onWheel);
      removeEventListener("mousemove", onMouse);
      removeEventListener("keydown", onDown);
      removeEventListener("keyup", onUp);
      removeEventListener("blur", onBlur);
    },
  };
}

export type Freecam = ReturnType<typeof createFreecam>;
