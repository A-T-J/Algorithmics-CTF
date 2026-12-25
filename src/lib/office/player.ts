import * as THREE from "three";
import { asset } from "@/lib/assets";
import { disposeAvatar, inPlace, loadClips, loadGltf, tidyAvatar } from "@/lib/crew/avatar";
import { avatarUrl, previewUrl } from "@/lib/crew/roster";
import type { FloorGrid } from "./collision";
import type { Controls } from "./controls";

/**
 * You, in third person, walking the office with the camera on a boom behind you. Mouse orbits,
 * WASD walks relative to the camera, Shift hurries, wheel zooms. The boom shortens when a wall,
 * panel or the ceiling would come between you and the camera.
 *
 * You are the crew member you picked (a Rocketbox avatar with its motion-captured pack: idle,
 * walk, and sitting down on a chair and getting up), or X Bot when there is no crew (the parked
 * login screen). The pack's clips travel; here they play in place, and the walking code (or, for
 * the chair clips, whoever called perform) moves you instead.
 */
const XBOT = asset("/assets/models/xbot.glb");
const RADIUS = 0.22;                          // his footprint
const PIVOT = 1.6;                            // the boom turns around this point over his feet (head height)
const LOOK = 0.0022;                          // radians per pixel of mouse

/** Who walks: a crew member's avatar, or X Bot. */
export interface Crew { id: string; female: boolean }

const LOCOS = ["idle", "walk", "run"] as const, ACTS = ["sit", "stand"] as const;
type Loco = (typeof LOCOS)[number];
export type Act = (typeof ACTS)[number];
interface Gait { walk: number; run: number; clip: { walk: number; run: number } }
// m/s on foot, and the ground speed each clip was animated at. The crew have no run: they hurry, the walk sped up.
const GAIT: Record<"xbot" | "crew", Gait> = {
  xbot: { walk: 1.45, run: 3.2, clip: { walk: 1.45, run: 3.7 } },
  crew: { walk: 1.3, run: 2.1, clip: { walk: 1.0, run: 1.0 } },   // the pack's walk covers 1.21 m in its 1.2 s
};
type Drift = (t: number, out: THREE.Vector3) => THREE.Vector3;

const blend = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * `crew`: who you walk as; undefined is X Bot, null is nobody yet (setCrew later: the office built in
 * the background before you pick). `prepare` compiles a body's shaders before it shows (engine.ts).
 */
export function createPlayer(scene: THREE.Scene, camera: THREE.PerspectiveCamera, controls: Controls, grid: FloorGrid,
                             start: { x: number; z: number; heading: number }, crew?: Crew | null,
                             prepare?: (model: THREE.Object3D) => Promise<unknown>) {
  const root = new THREE.Group();
  const spot = grid.nearestFree(start.x, start.z, RADIUS);
  root.position.set(spot.x, 0, spot.z);
  root.rotation.y = start.heading;
  scene.add(root);
  let gait = GAIT[crew === undefined ? "xbot" : "crew"];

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
  const loco: Partial<Record<Loco, THREE.AnimationAction>> = {};
  const weight: Record<Loco, number> = { idle: 1, walk: 0, run: 0 };
  const acts: Partial<Record<Act, { action: THREE.AnimationAction; drift: Drift }>> = {};
  // the one-shot playing (or held on its last frame), and how much it covers the walking clips
  let act: Act | null = null, actWeight = 0;
  // walking himself somewhere (to the chair, a step away from it): no collision, the path is chosen for him
  let script: { pts: THREE.Vector3[]; i: number; face: number; done: boolean } | null = null;
  // someone else is placing him (sitting down, seated, getting up)
  let held = false;

  type Clips = { idle: THREE.AnimationClip; walk: THREE.AnimationClip; run?: THREE.AnimationClip };
  type Chair = { sit?: { clip: THREE.AnimationClip; drift: Drift }; stand?: { clip: THREE.AnimationClip; drift: Drift } };
  interface Body { scene: THREE.Object3D; clips: Clips; chair?: Chair; kind: "crew" | "xbot" }

  function setup({ scene: scene3, clips, chair, kind }: Body) {
    model = scene3;
    gait = GAIT[kind];
    root.add(model);
    mixer = new THREE.AnimationMixer(model);
    for (const name of LOCOS) {
      const clip = clips[name];                      // no run clip: he hurries on the walk, sped up
      if (!clip) continue;
      loco[name] = mixer.clipAction(clip, model).play();
      loco[name].setEffectiveWeight(weight[name]);
    }
    for (const name of ACTS) {
      const c = chair?.[name];
      if (!c) continue;
      const action = mixer.clipAction(c.clip, model);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;               // sat down, he stays down
      acts[name] = { action, drift: c.drift };
    }
  }

  /** take the current body off (before putting on another) */
  function unload() {
    if (!model) return;
    mixer?.stopAllAction();
    mixer?.uncacheRoot(model);
    root.remove(model);
    disposeAvatar(model);
    model = mixer = null;
    for (const name of LOCOS) delete loco[name];
    for (const name of ACTS) delete acts[name];
    act = null;
    actWeight = 0;
  }

  /** a crew member's avatar and their body's motion pack, or X Bot (who brings his own clips) */
  async function fetchBody(who: Crew | undefined): Promise<Body> {
    if (!who) {
      const gltf = await loadGltf(XBOT);
      const by = (n: string) => gltf.animations.find(a => a.name === n)!;
      return { scene: gltf.scene, clips: { idle: by("idle"), walk: by("walk"), run: by("run") }, kind: "xbot" };
    }
    // no luck with the avatar (the Wi-Fi went): its small preview is on the laptop since /crew, and it can sit too
    const avatar = loadGltf(avatarUrl(who.id)).catch(() => loadGltf(previewUrl(who.id)));
    const [g, pack] = await Promise.all([avatar, loadClips(who.female)]);
    tidyAvatar(g.scene);
    const by = (n: string) => pack.find(a => a.name === n);
    const idle = by("idle"), walk = by("walk"), sit = by("sit_down_chair"), stand = by("stand_up_chair");
    if (!idle || !walk) throw new Error("the animation pack has no idle or walk");
    return {
      scene: g.scene, kind: "crew",
      clips: { idle: inPlace(idle).clip, walk: inPlace(walk, { keepX: true }).clip },
      chair: { sit: sit && inPlace(sit), stand: stand && inPlace(stand) },
    };
  }

  // Each load supersedes the one before; its shaders compile before it shows, so it appears without a stall.
  // One that fails (the Wi-Fi) is tried again: without a body there is no sitting down at the PC.
  let loads = 0, again: ReturnType<typeof setTimeout> | undefined;
  function load(who: Crew | undefined, tries = 1): Promise<void> {
    clearTimeout(again);
    const n = ++loads;
    const stale = () => disposed || n !== loads;
    return fetchBody(who).then(async body => {
      if (stale()) return disposeAvatar(body.scene);
      body.scene.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
      });
      await prepare?.(body.scene);
      if (stale()) return disposeAvatar(body.scene);
      unload();
      setup(body);
    }).catch(err => {
      console.warn(who ? "avatar failed to load" : "X Bot failed to load", err);
      if (!stale() && tries < 20) again = setTimeout(() => void load(who, tries + 1), 4000);
    });
  }
  let ready: Promise<void> = crew === null ? Promise.resolve() : load(crew);

  // walking
  let heading = start.heading, speed = 0, shownSpeed = 0;
  const dir = new THREE.Vector3(0, 0, -1), want = new THREE.Vector3();

  // the camera boom
  let yaw = start.heading + Math.PI, pitch = 0.28, boom = 2.4, shown = boom;
  const pivot = new THREE.Vector3(), arm = new THREE.Vector3(), end = new THREE.Vector3();

  function animate(dt: number) {
    if (!mixer) return;
    // idle / walk / run by how fast he is really going, each clip played at the matching pace
    const target: Loco = shownSpeed < 0.15 ? "idle" : loco.run && shownSpeed > (gait.walk + gait.run) / 2 ? "run" : "walk";
    actWeight += ((act ? 1 : 0) - actWeight) * blend(10, dt);
    for (const name of LOCOS) {
      weight[name] += ((name === target ? 1 : 0) - weight[name]) * blend(8, dt);
      loco[name]?.setEffectiveWeight(weight[name] * (1 - actWeight));
    }
    if (loco.walk) loco.walk.timeScale = Math.max(0.5, shownSpeed / gait.clip.walk);
    if (loco.run) loco.run.timeScale = Math.max(0.6, shownSpeed / gait.clip.run);
    for (const name of ACTS) acts[name]?.action.setEffectiveWeight(name === act ? actWeight : 0);
    mixer.update(dt);
  }

  return {
    get position() { return root.position; },
    get yaw() { return yaw; },
    get speed() { return shownSpeed; },
    /** the body he walks in now, if it is there yet */
    get model() { return model; },

    setShown(v: boolean) { root.visible = v; },
    /** walk as this crew member from now on: their avatar loads, then replaces whoever was walking */
    setCrew(who: Crew) { ready = load(who); return ready; },
    /** resolves once the latest body (setCrew, or the one at the start) is on, or failed to load */
    get ready() { return ready; },

    /**
     * Stand him at (x, z) facing `face` radians (on the nearest free spot unless `exact`), walking
     * again, the boom reset: behind him, or swung round to `yaw`.
     */
    place(x: number, z: number, face: number, o: { yaw?: number; exact?: boolean } = {}) {
      const at = o.exact ? { x, z } : grid.nearestFree(x, z, RADIUS);
      root.position.set(at.x, 0, at.z);
      heading = face;
      root.rotation.y = face;
      yaw = o.yaw ?? face + Math.PI; pitch = 0.28; boom = 2.4; shown = boom;
      speed = 0; shownSpeed = 0;
      dir.set(Math.sin(face), 0, Math.cos(face));
      script = null;
      held = false;
      blob.position.set(at.x, 0.002, at.z);
    },

    /** walk him through `pts` (no collision: the caller picks a clear path), then turn him to `face` */
    walkTo(pts: THREE.Vector3[], face: number) { script = { pts, i: 0, face, done: false }; },
    /** he got where walkTo sent him and has turned round */
    get arrived() { return !!script?.done; },

    /** he can sit on a chair and get up (the crew can; X Bot can't) */
    get canSit() { return !!acts.sit && !!acts.stand; },
    /**
     * Play the chair clip, in place, at `rate`. Returns how long it takes (s). Place him yourself
     * meanwhile (hold), moving him by drift() as it plays; it stays on its last frame when done.
     */
    perform(name: Act, rate = 1) {
      const a = acts[name];
      if (!a) return 0;
      if (act && act !== name) actWeight = 1;      // seated to getting up: the same pose, no fade
      act = name;
      a.action.reset().setEffectiveTimeScale(rate).play();
      return a.action.getClip().duration / rate;
    },
    /** how far the chair clip has carried his hips so far, in his own frame (+z forward) */
    drift(out: THREE.Vector3) {
      const a = act && acts[act];
      return a ? a.drift(a.action.time, out) : out.set(0, 0, 0);
    },
    /** the whole of a chair clip's travel */
    reach(name: Act, out: THREE.Vector3) {
      const a = acts[name];
      return a ? a.drift(a.action.getClip().duration, out) : out.set(0, 0, 0);
    },
    /** back on his feet: the walking clips take over again */
    walkAgain() { act = null; },
    /** put him exactly here, facing `face` (while sitting down, seated, getting up) */
    hold(x: number, y: number, z: number, face: number) {
      held = true;
      script = null;
      root.position.set(x, y, z);
      heading = face;
      root.rotation.y = face;
      speed = 0; shownSpeed = 0;
    },

    /** where the boom camera rests: the shot to fly back to when standing up */
    shot() {
      pivot.set(root.position.x, PIVOT, root.position.z);
      arm.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      return { pos: pivot.clone().addScaledVector(arm, boom), look: pivot.clone() };
    },

    /** `driving` is false while someone else has the camera: he slows to a stop, or walks where he's sent */
    update(dt: number, driving: boolean) {
      if (!driving && model) model.visible = true;   // the boom isn't the camera now, so it can't be inside his head
      if (held) {
        blob.position.set(root.position.x, 0.002, root.position.z);
        animate(dt);
        return;
      }
      want.set(0, 0, 0);
      let run = false;
      if (driving) {
        const { dx, dy, wheel } = controls.take(), keys = controls.held;
        yaw -= dx * LOOK;
        pitch = Math.min(1.25, Math.max(-0.35, pitch + dy * LOOK));
        boom = Math.min(4.5, Math.max(1, boom * Math.exp(wheel * 0.001)));
        const f = (keys("KeyW", "ArrowUp") ? 1 : 0) - (keys("KeyS", "ArrowDown") ? 1 : 0);
        const s = (keys("KeyD", "ArrowRight") ? 1 : 0) - (keys("KeyA", "ArrowLeft") ? 1 : 0);
        // forward is where the camera looks, flattened onto the floor
        want.set(-Math.sin(yaw) * f + Math.cos(yaw) * s, 0, -Math.cos(yaw) * f - Math.sin(yaw) * s);
        run = keys("ShiftLeft", "ShiftRight");
      }
      const p = root.position, ox = p.x, oz = p.z;
      let left = 0;                                  // scripted: how far to the next point
      if (!driving && script && !script.done) {
        let to = script.pts[script.i];
        left = Math.hypot(to.x - p.x, to.z - p.z);
        if (left < 0.05 && script.i < script.pts.length - 1) { to = script.pts[++script.i]; left = Math.hypot(to.x - p.x, to.z - p.z); }
        if (left > 0.005) want.set(to.x - p.x, 0, to.z - p.z);
        else if (script.i === script.pts.length - 1) {   // there: turn round on the spot
          const turn = wrap(script.face - heading);
          heading += turn * blend(9, dt);
          if (Math.abs(turn) < 0.04) { heading = script.face; script.done = true; }
        }
      }
      const moving = want.lengthSq() > 0;
      if (moving) dir.copy(want).normalize();
      // scripted, he slows into the last point instead of stopping dead on it
      const cruise = run ? gait.run : script && !driving && script.i === script.pts.length - 1 ? Math.min(gait.walk, 0.35 + left * 3) : gait.walk;
      speed += ((moving ? cruise : 0) - speed) * blend(10, dt);

      if (!driving && script) {
        const step = Math.min(speed * dt, left);
        p.x += dir.x * step;
        p.z += dir.z * step;
      } else {
        // move, then get pushed out of whatever is in the way (sliding along it); stay put if that fails
        // in steps shorter than his radius, so a slow frame can't carry him through a panel
        const steps = Math.ceil((speed * dt) / 0.08);
        for (let i = 0; i < steps; i++) {
          const sx = p.x, sz = p.z;
          p.x += (dir.x * speed * dt) / steps;
          p.z += (dir.z * speed * dt) / steps;
          if (!grid.resolve(p, RADIUS)) { p.x = sx; p.z = sz; break; }
        }
      }
      const actual = dt > 0 ? Math.hypot(p.x - ox, p.z - oz) / dt : 0;     // walking into a wall is standing still
      shownSpeed += (actual - shownSpeed) * blend(12, dt);

      if (moving) heading += wrap(Math.atan2(dir.x, dir.z) - heading) * blend(12, dt);   // the model faces +z
      root.rotation.y = heading;
      blob.position.set(p.x, 0.002, p.z);
      animate(dt);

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
      clearTimeout(again);
      mixer?.stopAllAction();
      disposeAvatar(root);                           // skeletons too: their bone textures live on the GPU
      scene.remove(root, blob);
      blob.geometry.dispose();
      (blob.material as THREE.Material).dispose();
      blobTex.dispose();
    },
  };
}

export type Player = ReturnType<typeof createPlayer>;
