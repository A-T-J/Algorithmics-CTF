import * as THREE from "three";
import type { Controls } from "./controls";

/**
 * Fly-through camera for exploring the office (no collision: it goes through walls).
 * Mouse looks, WASD / arrows fly where you look, E / Space up, Q / C down, Shift 3x, wheel changes speed.
 */
export function createFreecam(camera: THREE.PerspectiveCamera, controls: Controls, from: THREE.Vector3, at: THREE.Vector3) {
  const pos = new THREE.Vector3();
  let yaw = 0, pitch = 0, speed = 1.5;          // metres per second
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3(), d = new THREE.Vector3();

  function place(p: THREE.Vector3, look: THREE.Vector3) {
    pos.copy(p);
    d.subVectors(look, p).normalize();
    yaw = Math.atan2(-d.x, -d.z);
    pitch = Math.asin(clamp(d.y, -1, 1));
  }
  place(from, at);

  return {
    place,
    get position() { return pos; },
    get yaw() { return yaw; },
    get speed() { return speed; },

    update(dt: number) {
      const { dx, dy, wheel } = controls.take(), held = controls.held;
      yaw -= dx * 0.0022;
      pitch = clamp(pitch - dy * 0.0022, -1.55, 1.55);
      speed = clamp(speed * Math.exp(-wheel * 0.001), 0.2, 12);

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
  };
}

export type Freecam = ReturnType<typeof createFreecam>;
