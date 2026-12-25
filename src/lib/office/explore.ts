import * as THREE from "three";
import type { FloorGrid } from "./collision";
import { createControls } from "./controls";
import { createFreecam } from "./freecam";
import { createPlayer, type Crew } from "./player";

export type ExploreMode = "walk" | "fly";
export interface ExploreState { mode: ExploreMode; position: THREE.Vector3; yaw: number; speed: number }

/** In the main aisle just behind your cubicle, facing the windows. */
const START = { x: -1.6, z: 1.4, heading: Math.PI };
/** a wider lens than the cinematic shot's 40°, so he doesn't fill the screen */
const FOV = 62;

/**
 * Walking around the office in third person; V swaps to the fly camera (through walls) and back.
 * `grid` is what you can bump into (collision.ts, made once from the office's meshes).
 * `allowFly` false keeps students on their feet; `setFrozen` hands the camera to someone else.
 * `crew`: the crew member you walk as (X Bot without one; null: nobody until setCrew).
 * `prepare` compiles a body's shaders before it shows. Inactive, it ignores keys and mouse (built in the background).
 */
export function createExplore(scene: THREE.Scene, camera: THREE.PerspectiveCamera, el: HTMLElement, grid: FloorGrid,
                              allowFly = true, crew?: Crew | null, prepare?: (model: THREE.Object3D) => Promise<unknown>, active = true) {
  camera.fov = FOV;
  camera.updateProjectionMatrix();
  const controls = createControls(el, active);
  const player = createPlayer(scene, camera, controls, grid, START, crew, prepare);
  const fly = createFreecam(camera, controls, camera.position, camera.position);
  let mode: ExploreMode = "walk";
  let frozen = false;
  const look = new THREE.Vector3();
  const state: ExploreState = { mode, position: player.position, yaw: 0, speed: 0 };

  const onKey = (e: KeyboardEvent) => {
    if (!active || frozen || !allowFly || e.code !== "KeyV" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (mode === "walk") fly.place(camera.position, camera.getWorldDirection(look).add(camera.position));
    controls.take();                                   // drop mouse movement meant for the other camera
    mode = mode === "walk" ? "fly" : "walk";
  };
  addEventListener("keydown", onKey);

  return {
    update(dt: number) {
      player.update(dt, !frozen && mode === "walk");
      if (!frozen && mode === "fly") fly.update(dt);
      const src = mode === "walk" ? player : fly;
      Object.assign(state, { mode, position: src.position, yaw: src.yaw, speed: src.speed });
    },
    /** the camera belongs to someone else (sitting down): keys and mouse move nothing, he idles or walks where he's sent */
    setFrozen(v: boolean) { frozen = v; controls.take(); },
    /** on screen: keys and mouse work */
    setActive(v: boolean) { active = v; controls.setEnabled(v); },
    setCrew: player.setCrew,
    /** leave the body out of what is drawn next (the room's shadows: engine.ts) */
    setBodyShown: player.setShown,
    get avatarReady() { return player.ready; },
    /** the body you walk in, if it is there yet */
    get model() { return player.model; },
    release() { controls.release(); },
    place: player.place,
    walkTo: player.walkTo,
    get arrived() { return player.arrived; },
    get canSit() { return player.canSit; },
    perform: player.perform,
    drift: player.drift,
    reach: player.reach,
    walkAgain: player.walkAgain,
    hold: player.hold,
    shot() { return player.shot(); },
    /** fly camera: jump to `pos` looking at `at` */
    flyTo(pos: THREE.Vector3, at: THREE.Vector3) { fly.place(pos, at); mode = "fly"; },
    state, grid,
    dispose() {
      removeEventListener("keydown", onKey);
      controls.dispose();
      player.dispose();
    },
  };
}

export type Explore = ReturnType<typeof createExplore>;
