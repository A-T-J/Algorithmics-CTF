import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { asset } from "@/lib/assets";
import type { Face, RobotCommand } from "@/lib/heist/protocol";
import type { Room } from "./rooms";

/** AlgoBot is "RobotExpressive" by Tomás Laulhé, CC0, from the three.js examples. */
const MODEL = asset("/assets/models/algobot.glb");
const HEIGHT = 1.45, MODEL_HEIGHT = 4.79;     // metres, model units
const SPEED = 1.0, TURN = 0.6;                // m/s, seconds per turn

/** The room shell from rooms.ts (`R`, not exported there), less a 0.3 m margin: where he may walk. */
const FLOOR = { x0: -2.6 + 0.3, x1: 3.4 - 0.3, z0: -1 + 0.3, z1: 4 - 0.3 };
const WALL_Z = -1, KEY_Y = 1.27;              // back wall, middle row of the keypad
const STEP = 0.5;                             // metres per walk step

const PREPARING = "algobot:shaders";
const LOOPS = new Set(["Idle", "Walking", "Running", "Dance"]);
/** Clip lengths at 1x, measured from the GLB (used before it loads, too). */
const LEN: Record<string, number> = {
  Wave: 1.83, Yes: 1.67, No: 1.67, ThumbsUp: 1.58, Punch: 0.83, Jump: 0.71, Dance: 3.33,
  Sitting: 0.42, Standing: 0.42, Death: 0.96,
};
const GESTURE = { thumbs_up: "ThumbsUp", wave: "Wave", yes: "Yes", no: "No", punch: "Punch", jump: "Jump", dance: "Dance" } as const;
const MORPH: Record<Exclude<Face, "normal">, number> = { angry: 0, surprised: 1, sad: 2 };
const LIFT = 0.35;                            // radians the forearm lifts between key presses

type Phase = "away" | "walk" | "turn" | "wave" | "idle";

/** The model faces +z. */
const heading = (dx: number, dz: number) => Math.atan2(dx, dz);
const ease = (x: number) => x * x * (3 - 2 * x);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** One running piece of a command. `tick` gets the time since it started, at most `len`. */
interface Step { len: number; tick?(t: number): void; end?(): void }
/** A step that is set up only when it starts, so it sees the pose the previous step left. */
interface Plan { legs: boolean; start(): Step | null }
interface Job { cmd: RobotCommand; done: () => void }

/**
 * AlgoBot walks into the room, turns to the security camera and waves, then faces the keypad.
 * After that he plays queued commands (`play`). He is moved from scene to scene, so only one copy exists.
 */
/** `prepare` compiles his shaders before he is first drawn (monitor.ts); the loading manager waits for it too. */
export function createRobot(manager: THREE.LoadingManager, prepare?: (model: THREE.Object3D) => Promise<unknown>) {
  const root = new THREE.Group();
  const actions = new Map<string, THREE.AnimationAction>();
  let mixer: THREE.AnimationMixer | null = null;
  let room: Room | null = null;
  let disposed = false;
  let clock = 0, rate = 1;                     // robot time: advances by dt * rate
  const s = { phase: "away" as Phase, t0: 0, dur: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), a0: 0, a1: 0, next: "idle" as Phase };

  /* ---------- queue state ---------- */
  const queue: Job[] = [];
  let job: Job | null = null;
  let plans: Plan[] = [];
  let step: Step | null = null, stepT = 0;
  let seated = false;

  /* ---------- face and arm ---------- */
  const faceMeshes: THREE.Mesh[] = [];
  const faceNow = [0, 0, 0], faceGoal = [0, 0, 0];
  let arm: { upper: THREE.Object3D; lower: THREE.Object3D; tip: THREE.Object3D } | null = null;
  let reach = 0, reachGoal = 0, typeT = -1, typeN = 0, armDirty = false;
  const keyPoint = new THREE.Vector3();
  const savedUpper = new THREE.Quaternion(), savedLower = new THREE.Quaternion();
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const walkFrom = new THREE.Vector3(), walkTo = new THREE.Vector3();

  let current = "";                            // the clip the last full crossfade went to
  /** Crossfade to clip `name`. `keep` leaves the other clips playing (a nod over the seated pose). */
  function clipTo(name: string, fade = 0.3, timeScale = 1, keep = false) {
    if (!keep && name === current && LOOPS.has(name) && actions.get(name)?.timeScale === timeScale) return;
    for (const [n, a] of actions) {
      if (n === name) { a.reset(); a.timeScale = timeScale; a.setEffectiveWeight(1).fadeIn(fade).play(); }
      else if (!keep && a.isScheduled()) a.fadeOut(fade);   // clamped one-shots are paused, not running
    }
    if (!keep) current = name;
  }
  function turn(to: number, next: Phase) {
    Object.assign(s, { phase: "turn", t0: clock, a0: root.rotation.y, a1: to, next });
  }
  const toCamera = () => room ? heading(room.camera.position.x - root.position.x, room.camera.position.z - root.position.z) : root.rotation.y;
  const KEYPAD = heading(0, -1);

  function setFace(f: Face) {
    faceGoal.fill(0);
    if (f !== "normal") faceGoal[MORPH[f]] = 1;
  }

  new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).load(MODEL, gltf => {
    if (disposed) return;
    const model = gltf.scene;
    model.scale.setScalar(HEIGHT / MODEL_HEIGHT);
    model.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; }
      if (m.morphTargetInfluences) faceMeshes.push(m);           // Head_2, Head_3, Head_4
    });
    // inside the loader's callback, so the manager can't report everything loaded before this is done
    manager.itemStart(PREPARING);
    Promise.resolve(prepare?.(model)).catch(() => {}).finally(() => manager.itemEnd(PREPARING));
    root.add(model);
    const upper = model.getObjectByName("UpperArmR"), lower = model.getObjectByName("LowerArmR"), tip = model.getObjectByName("Middle2R");
    if (upper && lower && tip) arm = { upper, lower, tip };
    mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      // every clip holds the face at 0; drop that track so the face is ours
      clip.tracks = clip.tracks.filter(t => !t.name.endsWith(".morphTargetInfluences"));
      const a = mixer.clipAction(clip);
      if (!LOOPS.has(clip.name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions.set(clip.name, a);
    }
    current = "";
    clipTo(s.phase === "walk" ? "Walking" : seated ? "Sitting" : "Idle", 0);
  });

  /* ---------- steps ---------- */
  function turnStep(to: number, len?: number): Step | null {
    const a0 = root.rotation.y, d = wrap(to - a0);
    if (Math.abs(d) < 0.02) return null;
    const l = len ?? Math.max(0.2, TURN * Math.abs(d) / (Math.PI / 2));
    return {
      len: l,
      tick: t => { root.rotation.y = a0 + d * ease(t / l); },
      end: () => { root.rotation.y = wrap(a0 + d); },
    };
  }
  /** A one-shot (or one Dance cycle), then a fade back to Idle over its last 0.25 s. */
  function clipStep(name: string, timeScale = 1): Step {
    const keep = seated && (name === "Yes" || name === "No");      // head-only clips play over the seated pose
    clipTo(name, 0.2, timeScale, keep);
    return {
      len: Math.max(0.1, LEN[name] / timeScale - 0.25),
      end: () => { if (keep) actions.get(name)?.fadeOut(0.25); else clipTo("Idle", 0.25); },
    };
  }
  const wait = (len: number, fn?: () => void): Step => { fn?.(); return { len }; };
  function walkStep(dist: number, dirAngle: number, backwards: boolean): Step | null {
    const p = root.position, dx = Math.sin(dirAngle), dz = Math.cos(dirAngle);
    let d = Math.max(0, dist);
    if (dx > 1e-6) d = Math.min(d, (FLOOR.x1 - p.x) / dx); else if (dx < -1e-6) d = Math.min(d, (FLOOR.x0 - p.x) / dx);
    if (dz > 1e-6) d = Math.min(d, (FLOOR.z1 - p.z) / dz); else if (dz < -1e-6) d = Math.min(d, (FLOOR.z0 - p.z) / dz);
    if (d < 0.01) return null;                                      // already at the edge
    walkFrom.copy(p);
    walkTo.set(p.x + dx * d, p.y, p.z + dz * d);
    clipTo("Walking", 0.2, backwards ? -1 : 1);
    const len = d / SPEED;
    return {
      len,
      tick: t => { root.position.lerpVectors(walkFrom, walkTo, t / len); },
      end: () => { root.position.copy(walkTo); clipTo("Idle", 0.25); },
    };
  }
  const standStep = (): Step => {
    clipTo("Standing", 0.1);
    seated = false;
    return { len: LEN.Standing, end: () => clipTo("Idle", 0.25) };
  };

  const plan = (legs: boolean, start: () => Step | null): Plan => ({ legs, start });
  const face = (f: Face) => plan(false, () => wait(0.25, () => setFace(f)));
  const look = (at: "camera" | "keypad") => plan(true, () => turnStep(at === "camera" ? toCamera() : KEYPAD));
  /** Turn to the camera first when he faces away from it (and isn't sitting, for head-only clips). */
  const lookIfAway = (legs: boolean) => plan(legs, () => seated || Math.abs(wrap(toCamera() - root.rotation.y)) < Math.PI / 3 ? null : turnStep(toCamera()));
  const clip = (name: string, legs: boolean, timeScale = 1) => plan(legs, () => clipStep(name, timeScale));

  function expand(c: RobotCommand): Plan[] {
    switch (c.kind) {
      case "wave": case "dance": case "thumbs_up":
        return [lookIfAway(true), clip(GESTURE[c.kind], true)];
      case "yes": case "no":
        return [lookIfAway(false), clip(GESTURE[c.kind], false)];
      case "punch": case "jump":
        return [clip(GESTURE[c.kind], true)];
      case "sit":
        return [plan(false, () => {
          if (seated) return null;
          clipTo("Sitting", 0.15);
          seated = true;
          return { len: LEN.Sitting };                              // stays seated: no fade back
        })];
      case "fall":
        return [plan(true, () => {
          clipTo("Death", 0.1);
          let up = false;
          return {
            len: LEN.Death * 2 + 1,
            tick: t => {
              const a = actions.get("Death");
              if (up || t < LEN.Death + 1 || !a) return;
              up = true;                                            // get up: Death played backwards from the end
              a.paused = false; a.timeScale = -1; a.time = a.getClip().duration;
            },
            end: () => clipTo("Idle", 0.25),
          };
        })];
      case "turn_left": case "turn_right":
        return [plan(true, () => turnStep(root.rotation.y + (c.kind === "turn_left" ? 1 : -1) * Math.PI / 2, TURN))];
      case "look":
        return [look(c.at)];
      case "walk":
        return [plan(true, () => walkStep(Math.abs(c.steps) * STEP, root.rotation.y + (c.steps < 0 ? Math.PI : 0), c.steps < 0))];
      case "say":
        return [plan(false, () => wait(0.3))];
      case "face":
        return [face(c.name)];
      case "type": {
        const home = () => room ? room.stand : root.position;
        const away = () => root.position.distanceTo(home()) > 0.05;
        return [
          plan(true, () => away() ? turnStep(heading(home().x - root.position.x, home().z - root.position.z)) : null),
          plan(true, () => {
            if (!away()) return null;
            const h = home();
            return walkStep(root.position.distanceTo(h), heading(h.x - root.position.x, h.z - root.position.z), false);
          }),
          look("keypad"),
          plan(true, () => {
            keyPoint.set(home().x, KEY_Y, WALL_Z + 0.05);
            reachGoal = 1; typeT = 0; typeN = Math.max(0, c.length);
            const len = 0.35 + 0.12 * typeN;
            return { len, tick: t => { typeT = t; }, end: () => { reachGoal = 0; typeT = -1; } };
          }),
        ];
      }
      case "react":
        switch (c.mood) {
          case "best": return [clip("Yes", false, 1.5)];
          case "open": return [face("surprised"), look("camera"), clip("ThumbsUp", true), face("normal")];
          case "alarm": return [face("surprised"), clip("No", false), face("sad"), expand({ kind: "sit" })[0]];
          case "error": return [look("camera"), clip("No", false), face("sad"), plan(false, () => wait(2)), face("normal")];
        }
    }
    return [];
  }

  /** Run the queue for `k` seconds of robot time. Zero-length steps don't cost a frame. */
  function advance(k: number) {
    for (let guard = 0; guard < 64; guard++) {
      if (!step) {
        if (!job) {
          const j = queue.shift();
          if (!j) return;
          job = j;
          plans = expand(j.cmd);
        }
        const p = plans[0];
        if (!p) { const d = job.done; job = null; d(); continue; }
        if (p.legs && seated) step = standStep();                 // get up first; the plan waits
        else { plans.shift(); step = p.start(); }
        stepT = 0;
        if (!step) continue;
      }
      stepT += k;
      step.tick?.(Math.min(stepT, step.len));
      if (stepT < step.len) return;
      k = stepT - step.len;                                         // carry the rest into the next step
      const e = step;
      step = null;
      e.end?.();
    }
  }

  /** Drop the current command (resolving it), so a room switch or clear() starts clean. */
  function dropCurrent() {
    const d = job?.done;
    job = null; plans = []; step = null; typeT = -1;
    d?.();
  }
  function resetPose() {
    seated = false;
    reach = reachGoal = 0;
    setFace("normal");
    faceNow.fill(0);
  }

  function applyFace(k: number) {
    const e = 1 - Math.exp(-12 * k);
    for (let i = 0; i < 3; i++) faceNow[i] += (faceGoal[i] - faceNow[i]) * e;
    for (const m of faceMeshes) for (let i = 0; i < 3; i++) m.morphTargetInfluences![i] = faceNow[i];
  }

  /** Put back what the mixer gave the arm, before the next mixer.update (it skips unchanged values). */
  function restoreArm() {
    if (!armDirty || !arm) return;
    arm.upper.quaternion.copy(savedUpper);
    arm.lower.quaternion.copy(savedLower);
    armDirty = false;
  }

  /** The typing pose: aim shoulder-to-fingertip at the keypad, and lift the forearm between keys. */
  function applyArm(k: number) {
    reach += (reachGoal - reach) * (1 - Math.exp(-10 * k));
    if (reachGoal === 0 && reach < 0.005) reach = 0;
    if (!arm || reach === 0) return;
    const { upper, lower, tip } = arm;
    savedUpper.copy(upper.quaternion);
    savedLower.copy(lower.quaternion);
    armDirty = true;

    const sh = upper.getWorldPosition(v1), hand = tip.getWorldPosition(v2);
    const want = v3.copy(keyPoint).sub(sh).normalize();
    q1.setFromUnitVectors(hand.sub(sh).normalize(), want);        // world-space turn
    upper.parent!.getWorldQuaternion(q2);
    q3.copy(q2).invert().multiply(q1).multiply(q2);                // local = P^-1 * turn * P * local
    q1.copy(upper.quaternion).premultiply(q3);
    upper.quaternion.slerp(q1, reach);

    // between keys the forearm is lifted; each key brings it down onto the line to the keypad
    const p = typeT < 0 ? -1 : (typeT - 0.35) / 0.12;
    const press = p >= 0 && p < typeN ? Math.sin((p - Math.floor(p)) * Math.PI) : 0;
    const lift = LIFT * (1 - press) * reach;
    if (lift < 0.001) return;
    v2.crossVectors(want, UP).normalize();
    q1.setFromAxisAngle(v2, lift);
    lower.parent!.getWorldQuaternion(q2);
    q3.copy(q2).invert().multiply(q1).multiply(q2);
    lower.quaternion.premultiply(q3);
  }

  return {
    /** Walk into `next` from its door side, or appear at the keypad when `instant`. */
    enter(next: Room, _now: number, instant: boolean) {
      if (job || seated || reach > 0) { dropCurrent(); resetPose(); }
      room = next;
      next.scene.add(root);
      if (instant) {
        root.position.copy(next.stand);
        root.rotation.y = KEYPAD;
        s.phase = "idle";
        clipTo("Idle", 0);
        return;
      }
      const d = next.stand.clone().sub(next.enter);
      root.position.copy(next.enter);
      root.rotation.y = heading(d.x, d.z);
      Object.assign(s, { phase: "walk", t0: clock, dur: d.length() / SPEED });
      s.from.copy(next.enter);
      s.to.copy(next.stand);
      clipTo("Walking", 0.2);
    },

    /** he is doing something (walking, waving, playing a command), not just breathing at the keypad */
    get busy() { return s.phase !== "idle" || !!job || !!queue.length || reach > 0 || seated; },

    /** Advance the animation. Returns true while he is visible, so his shadow gets redrawn. */
    update(dt: number, _now?: number) {
      const k = dt * rate;
      restoreArm();
      mixer?.update(k);
      if (!room) return false;
      clock += k;
      const t = clock - s.t0;
      if (s.phase === "walk") {
        const u = Math.min(1, t / s.dur);
        root.position.lerpVectors(s.from, s.to, u);
        if (u >= 1) { clipTo("Idle"); turn(toCamera(), "wave"); }
      } else if (s.phase === "turn") {
        const u = Math.min(1, t / TURN), d = s.a1 - s.a0;
        root.rotation.y = s.a0 + wrap(d) * ease(u);
        if (u >= 1) {
          if (s.next === "wave") { clipTo("Wave", 0.25); Object.assign(s, { phase: "wave", t0: clock }); }
          else s.phase = "idle";
        }
      } else if (s.phase === "wave") {
        const length = actions.get("Wave")?.getClip().duration ?? 1.5;
        if (t > length - 0.3) { clipTo("Idle"); turn(KEYPAD, "idle"); }
      } else if (s.phase === "idle") advance(k);
      applyFace(k);
      applyArm(k);
      return true;
    },

    /** Queue a command; the promise resolves when it has played (after any entry walk). */
    play(cmd: RobotCommand): Promise<void> {
      return new Promise<void>(done => { queue.push({ cmd, done }); });
    },

    /** Speed for clips, moves and turns (1 = normal). */
    setRate(r: number) { rate = Math.max(0, Math.min(64, r)); },

    /** Drop every queued command (resolving them) and snap back to the keypad, standing, in Idle. */
    clear() {
      const dropped = queue.splice(0);
      dropCurrent();
      for (const j of dropped) j.done();
      resetPose();
      restoreArm();
      for (const a of actions.values()) a.timeScale = 1;
      current = "";
      clipTo("Idle", 0);
      if (room) {
        root.position.copy(room.stand);
        root.rotation.y = KEYPAD;
        s.phase = "idle";
      }
    },

    dispose() {
      disposed = true;
      const dropped = queue.splice(0);
      dropCurrent();
      for (const j of dropped) j.done();
      root.removeFromParent();
      root.traverse(o => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const mat of [m.material].flat()) mat.dispose();
      });
    },
  };
}
