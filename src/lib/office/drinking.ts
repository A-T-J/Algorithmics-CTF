import * as THREE from "three";
import { armOf, solveArm, turn, type Arm } from "@/lib/prologue/arms";
import { cyl, lathe, V } from "@/lib/three/builder";
import { aim } from "./dev";
import type { Explore } from "./explore";
import type { Materials } from "./materials";
import { COOLER } from "./props/walls";
import { ROOM } from "./world";

/*
 * E at the water cooler: walk up, take a cup, fill it, drink, drop it in the bin. The crew's animation pack
 * has no clip for this, so the idle clip plays and the back, the head, the right arm and its fingers are
 * posed on top of it (as the prologue does for typing: prologue/arms.ts).
 */

const REACH = 0.95;                              // E works this close to the cooler
const STAND = { along: -0.13, out: 0.62 };       // where you stand, facing the wall
const FACE = Math.PI / 2;
const CUP = { top: 0.036, bottom: 0.028, h: 0.086 };
const LEAN = 0.42;                               // the most you bend over, radians

/** a spot by the cooler: along the wall (towards the copier), height, out from the wall */
const at = ([along, y, out]: readonly number[], to = new THREE.Vector3()) => to.set(ROOM.x1 - out, y, COOLER.z + along);

// your directions as you stand there: ahead, up, and to your left
const F = V(1, 0, 0), U = V(0, 1, 0), L = V(0, 0, -1);
const POLE = V(0, -1, 0).addScaledVector(L, -0.55).addScaledVector(F, -0.3);   // the elbow hangs down, out and back

// the camera, from your right: the whole of you at the cooler; down into the cup while it fills; closer for the drink
const WIDE = { pos: at([1.25, 1.42, 0.45]), look: at([0, 1.13, 0.5]) };
const POUR = { pos: at([0.5, 1.2, 0.36]), look: at([0.03, 0.97, 0.43]) };
const CLOSE = { pos: at([0.95, 1.6, 0.36]), look: at([0, 1.42, 0.52]) };

/** A moment of the drink: what the body is like `t` seconds after the one before. */
interface Key {
  t: number;
  /** where the cup (the hand) is */
  cup: () => THREE.Vector3;
  /** the cup tipped towards your face */
  tip: number;
  /** the back bent forward, the head down (negative: back) */
  lean: number; nod: number;
  /** how much of this is over the idle clip */
  w: number;
  grip: number;
  water: number;
  shot?: typeof WIDE;
}
type Pose = Pick<Key, "tip" | "lean" | "nod" | "w" | "grip" | "water">;

interface Body {
  model: THREE.Object3D;
  /** the back, above the hips: in this rig the legs hang off Spine, so bending starts at Spine1 */
  spine: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; head: THREE.Bone;
  right: Arm; left: THREE.Bone;
  /** [finger 0 (thumb) .. 4][joint] */
  fingers: THREE.Bone[][];
  /** every bone this turns */
  posed: THREE.Bone[];
}

function bodyOf(model: THREE.Object3D): Body | null {
  const bone = (n: string) => model.getObjectByName(`Bip01_${n}`) as THREE.Bone | undefined;
  if (!bone("R_UpperArm")) return null;          // X Bot
  const spine = bone("Spine1")!, chest = bone("Spine2")!, neck = bone("Neck")!, head = bone("Head")!, left = bone("L_UpperArm")!;
  const right = armOf(model, "R");
  const fingers = [0, 1, 2, 3, 4].map(f => [`R_Finger${f}`, `R_Finger${f}1`, `R_Finger${f}2`].map(n => bone(n)!));
  return { model, spine, chest, neck, head, left, right, fingers, posed: [spine, chest, neck, head, left, right.upper, right.fore, right.hand, ...fingers.flat()] };
}

export function createDrinking(o: {
  /** where the cup and the water go */
  scene: THREE.Object3D; camera: THREE.PerspectiveCamera; explore: Explore; materials: Materials;
  /** the walls' own water (already compiled) */
  water: THREE.Material;
  reduce: boolean;
  onPrompt?: (near: boolean) => void;
}) {
  const { scene, camera, explore } = o;
  const rate = o.reduce ? 1.5 : 1;

  /* ---------- the cup, the water ---------- */
  const cup = new THREE.Group();
  const shell = new THREE.Mesh(
    lathe([[0, 0], [CUP.bottom, 0], [CUP.top, CUP.h], [CUP.top - 0.002, CUP.h], [CUP.bottom - 0.002, 0.003], [0, 0.003]], 24).translate(0, -CUP.h / 2, 0), o.materials.paper);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(CUP.top, 0.0018, 6, 28).rotateX(Math.PI / 2).translate(0, CUP.h / 2, 0), o.materials.paper);
  const fill = new THREE.Mesh(cyl(CUP.top - 0.005, CUP.bottom - 0.003, 1, 20).translate(0, 0.5, 0), o.water);
  fill.position.y = -CUP.h / 2 + 0.004;
  cup.add(fill, shell, rim);
  const stream = new THREE.Mesh(cyl(0.0035, 0.0028, 1, 8).translate(0, -0.5, 0), o.water);
  at(COOLER.tap, stream.position);
  const bubbles = [0, 1, 2, 3, 4].map(() => new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), o.materials.paper));
  cup.visible = stream.visible = false;
  for (const b of bubbles) b.visible = false;
  scene.add(cup, stream, ...bubbles);

  /* ---------- state ---------- */
  let state: "idle" | "walking" | "drinking" | "leaving" = "idle";
  let near = false, t = 0, i = 0, body: Body | null = null, dirty = false;
  let keys: Key[] = [], from: Key | null = null, dropping: { from: THREE.Vector3; t: number } | null = null;
  const pose: Pose = { tip: 0, lean: 0, nod: 0, w: 0, grip: 0, water: 0 };
  const saved: THREE.Quaternion[] = [];
  const mouthAt = V(0, 0, 0);                    // your lips, in the head bone's own frame
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  const setNear = (v: boolean) => { if (v !== near) { near = v; o.onPrompt?.(v); } };
  const spot = at([STAND.along, 0, STAND.out]);

  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _up = new THREE.Vector3();
  const _fd = new THREE.Vector3(), _palm = new THREE.Vector3(), _wrist = new THREE.Vector3(), _tip = new THREE.Vector3(), _thumb = new THREE.Vector3();
  const _q = new THREE.Quaternion(), _z = V(0, 0, 1);

  /** the cup's up, and across its mouth away from your face, when tipped by `tip` */
  function tipped(tip: number) {
    _up.copy(U).multiplyScalar(Math.cos(tip)).addScaledVector(F, -Math.sin(tip));
    _n.copy(F).multiplyScalar(Math.cos(tip)).addScaledVector(U, Math.sin(tip));
  }

  /* ---------- the hand ---------- */
  // `up`: the cup stands this far above the middle of the hand, so its rim shows over the fingers
  const GRIP = { along: 0.072, palm: (CUP.top + CUP.bottom) / 2 + 0.012, up: 0.016 };

  /** where the wrist is and the fingers point to hold a cup at `c`, the cup tipped as now */
  function holding(c: THREE.Vector3) {
    tipped(pose.tip);
    _fd.copy(_n).multiplyScalar(Math.cos(0.7)).addScaledVector(L, Math.sin(0.7)).normalize();   // round it from your right
    _palm.crossVectors(_up, _fd).normalize();
    _wrist.copy(c).addScaledVector(_fd, -GRIP.along).addScaledVector(_palm, -GRIP.palm).addScaledVector(_up, -GRIP.up);
    _tip.copy(_wrist).addScaledVector(_fd, 0.15);
  }

  /** the thumb's side of the hand (index knuckle from little finger's), and the way the fingers run */
  function handFrame(b: Body) {
    b.right.hand.getWorldPosition(_a);
    b.fingers[2][0].getWorldPosition(_b).sub(_a).normalize();
    b.fingers[1][0].getWorldPosition(_thumb).sub(b.fingers[4][0].getWorldPosition(_c));
    _thumb.addScaledVector(_b, -_thumb.dot(_b)).normalize();
  }

  /** how far the hand must still turn about `axis` to have the thumb up */
  function roll(b: Body, axis: THREE.Vector3) {
    handFrame(b);
    _a.copy(_thumb).addScaledVector(axis, -_thumb.dot(axis)).normalize();
    _c.copy(_up).addScaledVector(axis, -_up.dot(axis)).normalize();
    return Math.atan2(_b.crossVectors(_a, _c).dot(axis), _a.dot(_c));
  }

  /** the least you can bend to get your hand there */
  function bend(b: Body, to: THREE.Vector3) {
    holding(to);
    const hip = b.spine.getWorldPosition(new THREE.Vector3()), shoulder = b.right.upper.getWorldPosition(new THREE.Vector3()).sub(hip);
    const side = V(0, 0, 0).crossVectors(U, F);  // turning about this tips you forward
    for (let lean = 0.06; lean < LEAN; lean += 0.03)
      if (_c.copy(shoulder).applyAxisAngle(side, lean).add(hip).distanceTo(_wrist) < (b.right.a + b.right.b) * 0.96) return lean;
    return LEAN;
  }

  /* ---------- the script of a drink ---------- */
  function script(b: Body): Key[] {
    const take = at(COOLER.cups), pulled = take.clone().add(V(-0.03, -0.07, 0.04));
    const under = at(COOLER.tap).add(V(0, -0.04 - CUP.h / 2, 0));   // the water shows between tap and rim
    const chest = at([0.1, 1.16, 0.4]), over = at([COOLER.bin[0] - 0.09, 0.98, COOLER.bin[2] + 0.04]);
    const lips = V(0, 0, 0), mouth = () => {     // the rim on your lower lip
      tipped(pose.tip);
      b.head.localToWorld(lips.copy(mouthAt));
      return lips.addScaledVector(_n, CUP.top).addScaledVector(_up, -CUP.h / 2);
    };
    tipped(0);
    const reachCups = bend(b, take), reachTap = bend(b, under);
    const k = (dt: number, cup: () => THREE.Vector3, p: Partial<Pose> & { shot?: typeof WIDE }, prev: Key): Key => ({ ...prev, shot: WIDE, ...p, t: dt, cup });
    const start: Key = { t: 0, cup: () => take, tip: 0, lean: 0, nod: 0, w: 0, grip: 0, water: 0 };
    const out: Key[] = [start];
    const add = (dt: number, cup: () => THREE.Vector3, p: Partial<Pose> & { shot?: typeof WIDE }) => out.push(k(dt, cup, p, out[out.length - 1]));
    add(0.6, () => take, { w: 1, lean: reachCups, nod: 0.28, grip: 0.15 });             // 1 reach
    add(0.3, () => take, { grip: 1 });                                                 // 2 take hold
    add(0.3, () => pulled, {});                                                        // 3 pull it out
    add(0.55, () => under, { lean: reachTap, nod: 0.36, shot: POUR });                 // 4 under the tap
    add(1.3, () => under, { water: 1, shot: POUR });                                   // 5 fill
    add(0.25, () => under, { shot: POUR });
    add(0.85, mouth, { tip: 0.4, lean: 0, nod: 0.04, shot: CLOSE });                   // 7 up to your mouth
    add(1.7, mouth, { tip: 1.15, nod: -0.34, water: 0.04, shot: CLOSE });              // 8 drink
    add(0.45, mouth, { tip: 0.3, nod: 0, shot: CLOSE });
    add(0.6, () => chest, { tip: 0, nod: -0.06, shot: CLOSE });                        // 10 ahh
    add(0.35, () => chest, { nod: 0, shot: CLOSE });
    add(0.55, () => over, { lean: 0.1, nod: 0.3 });                                    // 12 over the bin
    add(0.5, () => over, { w: 0, lean: 0, nod: 0, grip: 0.1 });                        // 13 let go
    return out;
  }
  const PULL = 3, FILL = 5, DRINK = 8, LET_GO = 13;          // indexes in the script

  function begin() {
    const model = explore.model;
    body = model ? bodyOf(model) : null;
    if (!body) return finish();
    model!.updateWorldMatrix(true, true);
    body.head.getWorldPosition(_a).addScaledVector(F, 0.112).addScaledVector(U, 0.012);
    body.head.worldToLocal(mouthAt.copy(_a));
    keys = script(body);
    from = keys[0];
    Object.assign(pose, { tip: 0, lean: 0, nod: 0, w: 0, grip: 0, water: 0 });
    i = 1; t = 0;
    cup.visible = false;
    dropping = null;
    state = "drinking";
  }

  function finish() {
    stream.visible = false;
    for (const b of bubbles) b.visible = false;
    state = "leaving";
    t = 0;
  }

  /** move on the script by `dt` and put the body in that pose */
  function play(b: Body, dt: number) {
    t += dt * rate;
    while (i < keys.length && t >= keys[i].t) {
      t -= keys[i].t;
      from = keys[i];
      Object.assign(pose, { tip: from.tip, lean: from.lean, nod: from.nod, w: from.w, grip: from.grip, water: from.water });
      i++;
    }
    if (i >= keys.length) return finish();
    const to = keys[i], s = THREE.MathUtils.smoothstep(t / to.t, 0, 1), f = from!;
    for (const n of ["tip", "lean", "nod", "w", "grip"] as const) pose[n] = THREE.MathUtils.lerp(f[n], to[n], s);
    pose.water = THREE.MathUtils.lerp(f.water, to.water, t / to.t);
    // gulps
    const gulp = i === DRINK ? Math.max(0, Math.sin(t * 11)) * 0.045 * Math.min(1, t * 3) : 0;

    b.posed.forEach((bone, n) => (saved[n] ??= new THREE.Quaternion()).copy(bone.quaternion));
    dirty = true;
    b.model.updateWorldMatrix(true, true);
    const side = _c.crossVectors(U, F).clone();
    turn(b.spine, side, pose.lean * 0.65);
    turn(b.chest, side, pose.lean * 0.35);
    turn(b.left, side, -pose.lean);              // the other arm still hangs straight down
    turn(b.neck, side, (pose.nod + gulp) * 0.45);
    turn(b.head, side, (pose.nod + gulp) * 0.55);
    b.model.updateWorldMatrix(true, true);

    // the arm: to where the cup should be
    const cupAt = new THREE.Vector3().lerpVectors(f.cup(), to.cup(), s);
    holding(cupAt);
    const { right } = b;
    const own = [right.upper, right.fore, right.hand].map(bone => bone.quaternion.clone());
    solveArm(right, _wrist, _tip, POLE);
    // thumb up: half the turn in the forearm, the rest in the wrist
    const axis = new THREE.Vector3();
    right.hand.getWorldPosition(axis).sub(right.fore.getWorldPosition(_a)).normalize();
    turn(right.fore, axis, roll(b, axis) * 0.55);
    aim(right.hand, right.finger, _tip);
    right.finger.getWorldPosition(axis).sub(right.hand.getWorldPosition(_a)).normalize();
    turn(right.hand, axis, roll(b, axis));
    [right.upper, right.fore, right.hand].forEach((bone, n) => { _q.copy(bone.quaternion); bone.quaternion.slerpQuaternions(own[n], _q, pose.w); });

    // the fingers round the cup
    b.fingers.forEach((joints, n) => joints.forEach((bone, j) => {
      const curl = n === 0 ? [0, 0.15, 0.25][j] : [0.42, 0.62, 0.42][j];
      bone.quaternion.multiply(_q.setFromAxisAngle(_z, curl * pose.grip));
    }));
    b.model.updateWorldMatrix(true, true);

    // the cup, in the hand
    if (i >= PULL && i < LET_GO) {
      cup.visible = true;
      handFrame(b);
      _palm.crossVectors(_thumb, _b).normalize();
      right.hand.getWorldPosition(cup.position).addScaledVector(_b, GRIP.along).addScaledVector(_palm, GRIP.palm).addScaledVector(_thumb, GRIP.up);
      cup.quaternion.setFromUnitVectors(U, _thumb);
    } else if (i === LET_GO && !dropping) dropping = { from: cup.position.clone(), t: 0 };

    fill.visible = pose.water > 0.01;
    fill.scale.y = Math.max(0.001, pose.water * CUP.h * 0.8);

    // water running, bubbles going up the bottle
    const running = i === FILL && t < to.t - 0.08;
    stream.visible = running;
    if (running) {
      const surface = cup.position.y - CUP.h / 2 + fill.scale.y;
      stream.scale.set(1, Math.max(0.01, (stream.position.y - surface) * Math.min(1, t * 9)), 1);
    }
    bubbles.forEach((bubble, n) => {
      const k = (t * 1.6 + n * 0.21) % 1;
      bubble.visible = running;
      bubble.scale.setScalar(0.5 + ((n * 37) % 10) / 14);
      at([Math.sin(n * 2.4 + t * 5) * 0.015 + (n - 2) * 0.022, 1.17 + k * 0.28, 0.2 + Math.cos(n * 1.7) * 0.05], bubble.position);
    });
  }

  /** the cup you let go of, falling into the bin */
  function drop(dt: number) {
    if (!dropping) return;
    const d = dropping;
    d.t += dt;
    const floor = 0.05, y = d.from.y - 4.9 * d.t * d.t, k = Math.min(1, d.t / Math.sqrt((d.from.y - floor) / 4.9));
    at(COOLER.bin, _a);
    cup.position.set(THREE.MathUtils.lerp(d.from.x, _a.x, k), Math.max(floor, y), THREE.MathUtils.lerp(d.from.z, _a.z, k));
    cup.rotation.x += dt * 5 * (1 - k);
    if (k >= 1) dropping = null;                 // it lies there until you take the next
  }

  // no collision test: the shots are over open floor, and what they look at is inside the cooler's own margin
  function look(shot: { pos: THREE.Vector3; look: THREE.Vector3 }, dt: number) {
    const k = 1 - Math.exp(-dt * 3.5 * rate);
    camLook.lerp(shot.look, k);
    camPos.lerp(shot.pos, k);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  return {
    /** E: only walking, by the cooler, not flying */
    drink() {
      if (state !== "idle" || !near || explore.state.mode !== "walk") return;
      const p = explore.state.position, along = p.z - COOLER.z, out = ROOM.x1 - p.x;
      const pts = along > 0.15 ? [at([0.12, 0, 0.92]), spot] : [spot];   // round the bin, not through it
      if (Math.hypot(along - STAND.along, out - STAND.out) < 0.05) pts.length = 1;
      explore.setFrozen(true);
      explore.walkTo(pts, FACE);
      camPos.copy(camera.position);
      camLook.copy(camera.position).addScaledVector(camera.getWorldDirection(_a), 2.4);
      setNear(false);
      state = "walking";
      t = 0;
    },

    /** before the clips play: give them back the bones as they left them (a mixer skips values that did not change) */
    restore() {
      if (dirty) body!.posed.forEach((b, n) => b.quaternion.copy(saved[n]));
      dirty = false;
    },

    /** after the clips; `free`: nobody else has you (the film) */
    update(dt: number, free: boolean) {
      drop(dt);
      if (state === "idle") {
        const p = explore.state.position;
        setNear(free && explore.state.mode === "walk" && !!explore.model?.getObjectByName("Bip01_R_UpperArm")
          && Math.hypot(p.x - (ROOM.x1 - 0.45), p.z - COOLER.z) < REACH);
        return;
      }
      if (state === "walking") {
        t += dt;
        look(WIDE, dt);
        if ((explore.arrived && t > 0.5) || t > 4) begin();
      } else if (state === "drinking") {
        look(keys[i]?.shot ?? WIDE, dt);
        if (body!.model !== explore.model) finish();
        else play(body!, dt);
      } else {
        // back behind you, then it's yours again
        t += dt;
        const shot = explore.shot();
        shot.pos.lerpVectors(shot.look, shot.pos, explore.grid.reach(shot.look, shot.pos, 0.12));
        look(shot, dt);
        if (camera.position.distanceTo(shot.pos) < 0.04 || t > 1.4) {
          explore.setFrozen(false);
          state = "idle";
        }
      }
    },

    dispose() {
      scene.remove(cup, stream, ...bubbles);
      for (const mesh of [shell, rim, fill, stream, ...bubbles]) mesh.geometry.dispose();
    },
  };
}

export type Drinking = ReturnType<typeof createDrinking>;
