import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { FloorGrid } from "./collision";
import type { Controls } from "./controls";

/**
 * You, in third person: a Mixamo character (placeholder: X Bot) walking the office, with the camera
 * on a boom behind him. Mouse orbits, WASD walks relative to the camera, Shift runs, wheel zooms.
 * The boom shortens when a wall, panel or the ceiling would come between him and the camera.
 */
const MODEL = "/assets/models/xbot.glb";
const RADIUS = 0.22;                          // his footprint
const WALK = 1.45, RUN = 3.2;                 // m/s
const CLIP = { walk: 1.45, run: 3.7 };        // ground speed the clips were animated at (in place)
const PIVOT = 1.6;                            // the boom turns around this point over his feet (head height)
const LOOK = 0.0022;                          // radians per pixel of mouse

type Clip = "idle" | "walk" | "run";
const blend = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function createPlayer(scene: THREE.Scene, camera: THREE.PerspectiveCamera, controls: Controls, grid: FloorGrid,
                             start: { x: number; z: number; heading: number }) {
  const root = new THREE.Group();
  const spot = grid.nearestFree(start.x, start.z, RADIUS);
  root.position.set(spot.x, 0, spot.z);
  root.rotation.y = start.heading;
  scene.add(root);

  // the room's shadows are drawn once, so he gets a soft blob on the carpet instead of a cast shadow
  const blobTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!, grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(0,0,0,0.5)");
    grd.addColorStop(0.5, "rgba(0,0,0,0.25)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.002;
  scene.add(blob);

  let model: THREE.Object3D | null = null, mixer: THREE.AnimationMixer | null = null, disposed = false;
  const actions = {} as Record<Clip, THREE.AnimationAction>;
  const weight: Record<Clip, number> = { idle: 1, walk: 0, run: 0 };

  new GLTFLoader().load(MODEL, gltf => {
    if (disposed) return;
    model = gltf.scene;
    model.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
    });
    root.add(model);
    mixer = new THREE.AnimationMixer(model);
    for (const name of ["idle", "walk", "run"] as Clip[]) {
      const clip = gltf.animations.find(a => a.name === name)!;
      actions[name] = mixer.clipAction(clip).play();
      actions[name].setEffectiveWeight(weight[name]);
    }
  });

  // walking
  let heading = start.heading, speed = 0, shownSpeed = 0;
  const dir = new THREE.Vector3(0, 0, -1), want = new THREE.Vector3();

  // the camera boom
  let yaw = start.heading + Math.PI, pitch = 0.28, boom = 2.4, shown = boom;
  const pivot = new THREE.Vector3(), arm = new THREE.Vector3(), end = new THREE.Vector3();

  return {
    get position() { return root.position; },
    get yaw() { return yaw; },
    get speed() { return shownSpeed; },

    /** `driving` is false while someone else has the camera: he just slows to a stop and idles */
    update(dt: number, driving: boolean) {
      want.set(0, 0, 0);
      let run = false;
      if (driving) {
        const { dx, dy, wheel } = controls.take(), held = controls.held;
        yaw -= dx * LOOK;
        pitch = Math.min(1.25, Math.max(-0.35, pitch + dy * LOOK));
        boom = Math.min(4.5, Math.max(1, boom * Math.exp(wheel * 0.001)));
        const f = (held("KeyW", "ArrowUp") ? 1 : 0) - (held("KeyS", "ArrowDown") ? 1 : 0);
        const s = (held("KeyD", "ArrowRight") ? 1 : 0) - (held("KeyA", "ArrowLeft") ? 1 : 0);
        // forward is where the camera looks, flattened onto the floor
        want.set(-Math.sin(yaw) * f + Math.cos(yaw) * s, 0, -Math.cos(yaw) * f - Math.sin(yaw) * s);
        run = held("ShiftLeft", "ShiftRight");
      }
      const moving = want.lengthSq() > 0;
      if (moving) dir.copy(want).normalize();
      speed += ((moving ? (run ? RUN : WALK) : 0) - speed) * blend(10, dt);

      // move, then get pushed out of whatever is in the way (sliding along it); stay put if that fails
      // in steps shorter than his radius, so a slow frame can't carry him through a panel
      const p = root.position, ox = p.x, oz = p.z;
      const steps = Math.ceil((speed * dt) / 0.08);
      for (let i = 0; i < steps; i++) {
        const sx = p.x, sz = p.z;
        p.x += (dir.x * speed * dt) / steps;
        p.z += (dir.z * speed * dt) / steps;
        if (!grid.resolve(p, RADIUS)) { p.x = sx; p.z = sz; break; }
      }
      const actual = dt > 0 ? Math.hypot(p.x - ox, p.z - oz) / dt : 0;     // walking into a wall is standing still
      shownSpeed += (actual - shownSpeed) * blend(12, dt);

      if (moving) heading += wrap(Math.atan2(dir.x, dir.z) - heading) * blend(12, dt);   // the model faces +z
      root.rotation.y = heading;
      blob.position.set(p.x, 0.002, p.z);

      // idle / walk / run by how fast he is really going, each clip played at the matching pace
      if (mixer) {
        const target: Clip = shownSpeed < 0.15 ? "idle" : shownSpeed < (WALK + RUN) / 2 ? "walk" : "run";
        for (const name of ["idle", "walk", "run"] as Clip[]) {
          weight[name] += ((name === target ? 1 : 0) - weight[name]) * blend(8, dt);
          actions[name].setEffectiveWeight(weight[name]);
        }
        actions.walk.timeScale = Math.max(0.5, shownSpeed / CLIP.walk);
        actions.run.timeScale = Math.max(0.6, shownSpeed / CLIP.run);
        mixer.update(dt);
      }

      if (!driving) return;
      // the boom: as long as the way is clear, pulled in at once when it is not, let out gently
      pivot.set(p.x, PIVOT, p.z);
      arm.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      end.copy(pivot).addScaledVector(arm, boom);
      const room = boom * grid.reach(pivot, end, 0.12);
      shown = room < shown ? room : shown + (room - shown) * blend(4, dt);
      camera.position.copy(pivot).addScaledVector(arm, shown);
      camera.lookAt(pivot);
      if (model) model.visible = shown > 0.6;          // don't fill the screen with the inside of his head
    },

    dispose() {
      disposed = true;
      mixer?.stopAllAction();
      root.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      });
      scene.remove(root, blob);
      blob.geometry.dispose();
      (blob.material as THREE.Material).dispose();
      blobTex.dispose();
    },
  };
}

export type Player = ReturnType<typeof createPlayer>;
