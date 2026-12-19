import * as THREE from "three";
import { ROOM } from "./world";

/**
 * Image-based light made from the office itself: a grid of bright ceiling panels, a wall of
 * daylight windows at the far end, pale walls, dark carpet. Glossy things (the CRT glass, the
 * chair base, the mug) then reflect this room instead of a generic studio, and the soft fill
 * comes from the right directions: down from the panels, sideways from the windows.
 * PMREM renders from the origin, so the box is shifted to put the origin at seated eye height.
 */
export function createOfficeEnvironment(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const EYE = 1.15;
  const flat = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide });
  const mats = {
    wall: flat(0.5, 0.49, 0.47), floor: flat(0.1, 0.11, 0.12), ceil: flat(0.55, 0.55, 0.54),
    panel: flat(7, 6.8, 6.4), sky: flat(3.2, 3.5, 3.9), mullion: flat(0.06, 0.06, 0.07), partition: flat(0.17, 0.2, 0.25),
  };
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y - EYE, z);
    m.rotation.set(rx, ry, 0);
    scene.add(m);
  };
  const W = ROOM.x1 - ROOM.x0, D = ROOM.z1 - ROOM.z0, CX = (ROOM.x0 + ROOM.x1) / 2, CZ = (ROOM.z0 + ROOM.z1) / 2;

  add(new THREE.PlaneGeometry(W, D), mats.floor, CX, 0, CZ, -Math.PI / 2);
  add(new THREE.PlaneGeometry(W, D), mats.ceil, CX, ROOM.h, CZ, Math.PI / 2);
  add(new THREE.PlaneGeometry(D, ROOM.h), mats.wall, ROOM.x0, ROOM.h / 2, CZ, 0, Math.PI / 2);
  add(new THREE.PlaneGeometry(D, ROOM.h), mats.wall, ROOM.x1, ROOM.h / 2, CZ, 0, -Math.PI / 2);
  add(new THREE.PlaneGeometry(W, ROOM.h), mats.wall, CX, ROOM.h / 2, ROOM.z1);
  add(new THREE.PlaneGeometry(W, ROOM.h), mats.wall, CX, ROOM.h / 2, ROOM.z0 - 0.01);
  add(new THREE.PlaneGeometry(W, 1.55), mats.sky, CX, 1.65, ROOM.z0);
  for (let x = ROOM.x0; x <= ROOM.x1; x += 1.2) add(new THREE.BoxGeometry(0.08, 1.6, 0.05), mats.mullion, x, 1.65, ROOM.z0 + 0.03);
  for (const x of [-4, -1.6, 0.8, 3.2]) for (let z = 1.4; z > ROOM.z0; z -= 2.4) add(new THREE.PlaneGeometry(0.6, 1.2), mats.panel, x, ROOM.h - 0.01, z, Math.PI / 2);
  for (const x of [-4.05, -3.2, 0.85, 1.7]) for (let z = -0.8; z > -11; z -= 2.4) add(new THREE.BoxGeometry(1.66, 1.25, 0.05), mats.partition, x, 0.625, z);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0.02, 0.05, 40);
  pmrem.dispose();
  scene.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
  for (const m of Object.values(mats)) m.dispose();
  return env;
}
