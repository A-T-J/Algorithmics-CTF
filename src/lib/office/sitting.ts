import * as THREE from "three";
import { V } from "@/lib/three/builder";
import type { Explore } from "./explore";
import { SCREEN_SIZE } from "./props/crt";
import type { Screens } from "./screens";
import { CHAIR_RY, SCREEN } from "./world";

/*
 * Sitting down at your PC and getting up again (PlayScreen), with your crew member's own
 * motion-captured clips.
 *
 * Sitting: E walks you to the chair while it swivels round to meet you; you turn your back to it and
 * sit down (sit_down_chair, which backs you onto the seat); the chair turns back to the desk with you
 * on it. Meanwhile the camera watches from the aisle, comes over your shoulder, past your ear and into
 * the monitor. On the way in, the CTF's page is laid onto the glass with a CSS matrix3d that follows
 * the camera, and the camera stops where that page exactly fills the window, so the hand-off from the
 * 3D screen to the real page is invisible.
 * Standing up plays it backwards (stand_up_chair) and gives you back the walk a step from the chair.
 *
 * While you sit, you live in the chair's frame: its column on the floor, turned with the chair, your
 * back to its back. Your hips' travel in the clips is turned into moving you in that frame.
 */

export type SeatState = "walking" | "sitting" | "seated" | "standing";

const REACH = 0.9;                 // E works this close to the seat
const SWIVEL = 2.0;                // how far the chair swings round to meet you, radians
const SEAT_Z = 0.04;               // seated, your hips are this far behind the column
const DROP = 0.02;                 // the clips sit on a slightly higher seat than this chair's
const PLANE = 0.006;               // the page lies this far out from the screen mesh (the glass bulges 1 cm)
const FILL = 1;                    // and covers this much of the picture (the page's own black border keeps it off the glass's edge)
// sitting, in seconds after you reach the chair (the clip's own length, sped up, sets the rest). Once you're
// down, the camera glides round to your shoulder as the chair turns back, waits a beat, then pushes into the glass.
const SIT_RATE = 1.35, SWING_T = 1.0, TO_SHOULDER = 1.5, BEAT = 0.15, PUSH = 2.1;
// standing, in seconds after F9: out of the glass to your shoulder, then back to the aisle while you get up
const BACK_OUT = 1.6, TO_AISLE = 1.4, STAND_RATE = 1.35, STAND_SWING = [0.9, 0.9], STAND_AT = 1.7, CHAIR_BACK = 0.8;
// the page shows on the glass once the camera is past your head (world z, from your head toward the screen)
const FADE_Z = [0.3, 0.12];

const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
const seg = (k: number, start: number, dur: number) => clamp01((k - start) / dur);
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
/** the camera's moves: gentle start and stop, no lurch in the middle */
const smooth = (k: number) => 0.5 - 0.5 * Math.cos(Math.PI * k);

// the camera's shots, made once for each side of the chair you sit from (−1 left, 1 right): back in the
// aisle watching you sit, and over your shoulder looking at the screen (the shot before the push-in)
const SHOTS: Record<number, { watch: { pos: THREE.Vector3; look: THREE.Vector3 }; shoulder: THREE.Vector3 }> =
  Object.fromEntries([-1, 1].map(side => [side, {
    watch: { pos: V(side * 0.45, 1.65, 2.25), look: V(side * 0.2, 0.8, 0.45) },
    shoulder: V(side * 0.45, 1.42, 1.05),
  }]));
const watch = (side: number) => SHOTS[side].watch;
const shoulder = (side: number) => SHOTS[side].shoulder;

/** distance from c to the segment a-b, on the floor */
function past(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
  const dx = b.x - a.x, dz = b.z - a.z, len = dx * dx + dz * dz || 1;
  const k = clamp01(((c.x - a.x) * dx + (c.z - a.z) * dz) / len);
  return Math.hypot(a.x + dx * k - c.x, a.z + dz * k - c.z);
}

interface Visit {
  side: number;
  /** the chair's swing to meet you */
  swing: number;
  /** where you stand to sit, and seated: your feet's spot in the chair's frame */
  from: THREE.Vector3;
  seat: THREE.Vector3;
}

export function createSitting(o: {
  camera: THREE.PerspectiveCamera; explore: Explore; chair: THREE.Object3D; seat: { hip: THREE.Vector3; pivot: THREE.Vector3 };
  screens: Screens;
  /** the CTF's page: laid on the glass on the way in, the whole window once seated */
  overlay?: HTMLElement | null;
  size: () => { w: number; h: number };
  reduce: boolean;
  onPrompt?: (near: boolean) => void;
  onSeat?: (state: SeatState) => void;
  onScreen?: (shown: boolean) => void;
}) {
  const { camera, explore, chair, seat, screens } = o;
  const rate = o.reduce ? 3 : 1;                  // reduced motion: the same moves, quicker
  let state: SeatState = "walking", near = false, shown = false, chairMoved = false;
  let act: (Visit & { kind: "sit" | "stand"; t0: number; at: number; dur: number; glide: boolean; done: boolean }) | null = null;
  let last: Visit | null = null;
  let bootAt: number | null = null, turn = 0;
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  const fromPos = new THREE.Vector3(), fromQ = new THREE.Quaternion(), toQ = new THREE.Quaternion(), _m = new THREE.Matrix4(), UP = V(0, 1, 0);
  const _d = new THREE.Vector3(), _l = new THREE.Vector3(), _w = new THREE.Vector3();
  const page = { w: 0.2, h: 0.15, center: SCREEN.clone().add(V(0, 0, PLANE)), fin: new THREE.Vector3() };
  const M = new THREE.Matrix4(), S = new THREE.Matrix4();

  const setState = (s: SeatState) => { state = s; o.onSeat?.(s); };
  const setNear = (v: boolean) => { if (v !== near) { near = v; o.onPrompt?.(v); } };

  /** chair-frame `local` to the world floor, the chair turned by `angle` round its column */
  function chairToWorld(out: THREE.Vector3, local: THREE.Vector3, angle: number) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return out.set(seat.pivot.x + local.x * c + local.z * s, 0, seat.pivot.z - local.x * s + local.z * c);
  }
  /** a move in your own frame (+z forward) as one in the chair's, which you face away from (its −z) */
  const toChair = (v: THREE.Vector3) => v.set(-v.x, 0, -v.z);
  /** put you at chair-frame `local`, a little lowered by `drop`, the chair turned by `turn` */
  function holdAt(local: THREE.Vector3, drop: number) {
    chairToWorld(_w, local, turn);
    explore.hold(_w.x, -drop, _w.z, Math.PI + turn);
  }
  /** your hips' travel in the clip so far, in the chair's frame */
  const travelled = (out: THREE.Vector3) => toChair(explore.drift(out));

  /* ---------- the page on the glass ---------- */
  const el = o.overlay;
  if (el) {
    Object.assign(el.style, { transformOrigin: "0 0", opacity: "0", visibility: "hidden", pointerEvents: "none" });
    el.inert = true;
  }

  /** the page's size on the glass (the window's shape, as big as fits) and where the camera sees it fill the window */
  function fit() {
    const { w, h } = o.size(), a = w / h;
    page.w = Math.min(SCREEN_SIZE.w * FILL, SCREEN_SIZE.h * FILL * a);
    page.h = page.w / a;
    const d = page.h / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    page.fin.copy(page.center).setZ(page.center.z + d);
  }

  function setShown(v: boolean) {
    if (el) el.style.visibility = v ? "visible" : "hidden";
    if (v !== shown) { shown = v; o.onScreen?.(v); }
  }

  /** lay the page on the glass as the camera sees it: page pixels → world → clip → window pixels, flattened */
  function project(opacity: number) {
    if (!el) return;
    const { w, h } = o.size(), c = page.center;
    camera.updateMatrixWorld();
    M.set(page.w / w, 0, 0, c.x - page.w / 2,
          0, -page.h / h, 0, c.y + page.h / 2,
          0, 0, 1, c.z,
          0, 0, 0, 1);
    S.set(w / 2, 0, 0, w / 2, 0, -h / 2, 0, h / 2, 0, 0, 1, 0, 0, 0, 0, 1);
    M.premultiply(camera.matrixWorldInverse).premultiply(camera.projectionMatrix).premultiply(S);
    const e = M.elements;
    e[2] = e[6] = e[14] = e[8] = e[9] = e[11] = 0;   // no depth: a flat page, and the matrix stays invertible
    e[10] = 1;
    el.style.transform = `matrix3d(${e.join(",")})`;
    el.style.opacity = String(opacity);
    setShown(opacity > 0);
  }

  /** the camera eases toward a shot (aisle, boom) */
  function follow(to: { pos: THREE.Vector3; look: THREE.Vector3 }, dt: number) {
    const k = 1 - Math.exp(-dt * 3.5 * rate);
    camPos.lerp(to.pos, k);
    camLook.lerp(to.look, k);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  /** a camera's rotation looking from `pos` at `at` */
  const aim = (out: THREE.Quaternion, pos: THREE.Vector3, at: THREE.Vector3) => out.setFromRotationMatrix(_m.lookAt(pos, at, UP));

  /** between two shots (fromPos/fromQ to `to`/toQ): a straight move, turning evenly, `k` of the way */
  function glide(to: THREE.Vector3, k: number) {
    camera.position.lerpVectors(fromPos, to, k);
    camera.quaternion.slerpQuaternions(fromQ, toQ, k);
    camPos.copy(camera.position);
  }

  /** on the straight line from your shoulder to where the page fills the window, `k` of the way in, eyes on the glass */
  function push(side: number, k: number) {
    camera.position.lerpVectors(shoulder(side), page.fin, k);
    camera.lookAt(page.center);
    camPos.copy(camera.position);
  }

  /** how much of the page shows: none behind your head, all of it a little nearer the glass */
  const pageOpacity = () => smooth(seg(FADE_Z[0] - camera.position.z, 0, FADE_Z[0] - FADE_Z[1]));

  function sit(now: number) {
    if (state !== "walking" || !near || explore.state.mode !== "walk" || !explore.canSit) return;
    const p = explore.state.position, side = p.x < seat.pivot.x ? -1 : 1;
    const swing = -side * SWIVEL;
    // sit_down_chair backs you onto the seat: you start that far in front of where your hips end up
    const seatAt = V(0, 0, SEAT_Z), from = seatAt.clone().sub(toChair(explore.reach("sit", _d)));
    const spot = chairToWorld(V(0, 0, 0), from, swing);
    const pts = [spot];
    if (past(p, spot, seat.pivot) < spot.distanceTo(seat.pivot) - 0.1) pts.unshift(V(seat.pivot.x + side * 0.55, 0, seat.pivot.z + 0.5));   // round the chair, not through it
    explore.release();
    explore.setFrozen(true);
    explore.walkTo(pts, Math.PI + swing);
    camPos.copy(camera.position);
    camLook.copy(camera.position).addScaledVector(camera.getWorldDirection(_d), 2.4);
    screens.boot();
    bootAt = now;
    fit();
    act = { kind: "sit", side, swing, from, seat: seatAt, t0: now, at: -1, dur: 0, glide: false, done: false };
    setNear(false);
    setState("sitting");
  }

  function stand(now: number) {
    if (state !== "seated" || !last) return;
    if (el) { el.style.pointerEvents = "none"; el.inert = true; }
    (document.activeElement as HTMLElement | null)?.blur?.();
    fit();
    project(1);
    act = { kind: "stand", ...last, t0: now, at: -1, dur: 0, glide: false, done: false };
    setState("standing");
  }

  function updateSit(a: NonNullable<typeof act>, dt: number, now: number) {
    const t = (now - a.t0) * rate, swungIn = a.swing * ease(seg(t, 0, 0.75));
    if (a.at < 0) {
      // walking over while the chair swings round; you sit once you've turned your back to it
      turn = swungIn;
      follow(watch(a.side), dt);
      // (the safety net is in real seconds: the walk isn't sped up for reduced motion)
      if ((explore.arrived && t >= 0.75) || now - a.t0 > 3.5) {
        a.at = now;
        a.dur = explore.perform("sit", SIT_RATE * rate);
      }
      if (a.at < 0) return;
    }
    const k = (now - a.at) * rate, dur = a.dur * rate;   // seconds into sitting, at full speed
    const swing = seg(k, dur - 0.3, SWING_T);
    turn = swungIn * (1 - ease(swing));
    holdAt(_l.copy(a.from).add(travelled(_d)), DROP * ease(clamp01(k / dur)));

    // the aisle watches you sit; once you're down, round to your shoulder, a beat, then into the glass
    const at = dur - 0.2, g = seg(k, at, TO_SHOULDER), p = seg(k, at + TO_SHOULDER + BEAT, PUSH);
    if (k < at) { follow(watch(a.side), dt); return; }
    if (!a.glide) { a.glide = true; fromPos.copy(camera.position); fromQ.copy(camera.quaternion); }
    if (p <= 0) { aim(toQ, shoulder(a.side), page.center); glide(shoulder(a.side), smooth(g)); }
    else push(a.side, smooth(p));
    const op = pageOpacity();
    if (op > 0) project(op);
    if (p >= 1 && swing >= 1) {
      if (el) { Object.assign(el.style, { transform: "none", opacity: "1", pointerEvents: "auto" }); el.inert = false; }
      setShown(true);
      last = { side: a.side, swing: a.swing, from: a.from, seat: _l.clone().setY(0) };
      act = null;
      setState("seated");
    }
  }

  function updateStand(a: NonNullable<typeof act>, dt: number, now: number) {
    const t = (now - a.t0) * rate;
    if (!a.done) {
      // back out of the glass to your shoulder, then back to the aisle
      const b = seg(t, 0, BACK_OUT), w = seg(t, BACK_OUT, TO_AISLE), aisle = watch(a.side);
      if (w <= 0) push(a.side, 1 - smooth(b));
      else {
        fromPos.copy(shoulder(a.side));
        aim(fromQ, fromPos, page.center);
        aim(toQ, aisle.pos, aisle.look);
        glide(aisle.pos, smooth(w));
        camLook.copy(aisle.look);                  // where the boom camera picks up from
      }
      if (shown) {
        const op = pageOpacity();
        if (op > 0) project(op);
        else { setShown(false); screens.idle(); bootAt = null; }
      }
      // the chair swings out with you, then you get up (stand_up_chair carries you forward off the seat)
      turn = a.swing * ease(seg(t, STAND_SWING[0], STAND_SWING[1]));
      if (a.at < 0 && t >= STAND_AT) { a.at = now; a.dur = explore.perform("stand", STAND_RATE * rate); }
      const k = a.at < 0 ? 0 : (now - a.at) * rate, dur = a.dur * rate;
      if (a.at < 0) holdAt(a.seat, DROP);
      else holdAt(_l.copy(a.seat).add(travelled(_d)), DROP * (1 - ease(clamp01(k / dur))));
      if (a.at >= 0 && k >= dur) {
        // on your feet: walking again, a step clear of the chair
        a.done = true;
        a.at = now;
        const face = Math.PI + turn, x = explore.state.position.x, z = explore.state.position.z;
        explore.walkAgain();
        explore.place(x, z, face, { yaw: 0, exact: true });
        const free = explore.grid.nearestFree(x + Math.sin(face) * 0.3, z + Math.cos(face) * 0.3, 0.22);
        explore.walkTo([V(free.x, 0, free.z)], face);
      }
      return;
    }
    // the empty chair swings back to the desk; the camera settles behind you and hands over
    const k = (now - a.at) * rate;
    turn = a.swing * (1 - ease(seg(k, 0, CHAIR_BACK)));
    const shot = explore.shot();
    follow(shot, dt);
    if ((k >= CHAIR_BACK && explore.arrived && camera.position.distanceTo(shot.pos) < 0.03) || k > 2.5) {
      turn = 0;
      act = null;
      explore.setFrozen(false);
      setState("walking");
    }
  }

  return {
    sit, stand,
    /** the monitor's boot lines started typing at this time (null: idle screen) */
    get bootAt() { return bootAt; },
    /** the page is the whole window: nothing in the office needs drawing */
    get landed() { return state === "seated"; },
    /** the chair (it casts shadows) turned this frame */
    get moving() { return chairMoved; },

    update(dt: number, now: number) {
      if (state === "walking") {
        const p = explore.state.position;
        setNear(explore.state.mode === "walk" && explore.canSit && Math.hypot(p.x - seat.hip.x, p.z - seat.hip.z) < REACH);
      } else if (act) {
        if (act.kind === "sit") updateSit(act, dt, now);
        else updateStand(act, dt, now);
      }
      const ry = CHAIR_RY + turn;
      chairMoved = chair.rotation.y !== ry;
      chair.rotation.y = ry;
    },
  };
}

export type Sitting = ReturnType<typeof createSitting>;
