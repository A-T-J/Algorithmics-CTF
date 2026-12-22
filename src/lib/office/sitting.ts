import * as THREE from "three";
import { V } from "@/lib/three/builder";
import { SEATED, STAND, type Dev, type Seat, type SeatPose } from "./dev";
import type { Explore } from "./explore";
import { SCREEN_SIZE } from "./props/crt";
import type { Screens } from "./screens";
import { CHAIR_RY, SCREEN } from "./world";

/*
 * Sitting down at your PC and getting up again (PlayScreen).
 *
 * Sitting: E walks you to the chair while it swivels round to meet you; you turn your back to it and
 * sit (the walker hands over to the posed sitter, see dev.ts); the chair turns back to the desk and
 * your hands go to the keys. Meanwhile the camera watches from the aisle, comes over your shoulder,
 * past your ear and into the monitor. On the way in, the CTF's page is laid onto the glass with a
 * CSS matrix3d that follows the camera, and the camera stops where that page exactly fills the
 * window, so the hand-off from the 3D screen to the real page is invisible.
 * Standing up plays it backwards and gives you the walker again a step away from the chair.
 */

export type SeatState = "walking" | "sitting" | "seated" | "standing";

const REACH = 0.9;                 // E works this close to the seat
const SWIVEL = 2.0;                // how far the chair swings round to meet you, radians
// the login zoom's path: over his left shoulder, then past his ear into the glass
const OTS = V(-0.6, 1.36, 1.1), PASS = V(-0.2, 1.12, 0.32);
const PLANE = 0.006;               // the page lies this far out from the screen mesh (the glass bulges 1 cm)
const FILL = 1;                    // and covers this much of the picture (the page's own black border keeps it off the glass's edge)
// sitting, in seconds after he gets to the chair
const SIT_T = 1.0, SWING_AT = 0.85, SWING_T = 1.0, HANDS_AT = 1.55, HANDS_T = 0.55, CAM_AT = 0.7, CAM_T = 2.2;
// standing, in seconds after F9
const STAND_HANDS = [0.05, 0.45], STAND_SWING = [0.4, 1.0], STAND_UP = [1.3, 0.9], STAND_CAM = 1.8, SWAP = 2.2, CHAIR_BACK = 0.8;

const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
const seg = (k: number, start: number, dur: number) => clamp01((k - start) / dur);
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

/** where the camera watches you sit from: back in the aisle, on your side of the chair */
const watch = (side: number) => ({ pos: V(side * 0.45, 1.65, 2.25), look: V(side * 0.2, 0.8, 0.45) });

/** distance from c to the segment a-b, on the floor */
function past(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
  const dx = b.x - a.x, dz = b.z - a.z, len = dx * dx + dz * dz || 1;
  const k = clamp01(((c.x - a.x) * dx + (c.z - a.z) * dz) / len);
  return Math.hypot(a.x + dx * k - c.x, a.z + dz * k - c.z);
}

interface Visit { side: number; swing: number; spot: THREE.Vector3; face: number }

export function createSitting(o: {
  camera: THREE.PerspectiveCamera; explore: Explore; dev: Dev; chair: THREE.Object3D; seat: Seat; screens: Screens;
  /** the CTF's page: laid on the glass on the way in, the whole window once seated */
  overlay?: HTMLElement | null;
  size: () => { w: number; h: number };
  reduce: boolean;
  onPrompt?: (near: boolean) => void;
  onSeat?: (state: SeatState) => void;
  onScreen?: (shown: boolean) => void;
}) {
  const { camera, explore, dev, chair, seat, screens } = o;
  const rate = o.reduce ? 3 : 1;                  // reduced motion: the same moves, quicker
  let state: SeatState = "walking", near = false, shown = false;
  let act: (Visit & { kind: "sit" | "stand"; t0: number; at: number; path: THREE.CatmullRomCurve3 | null; pathAt: number }) | null = null;
  let last: Visit | null = null;
  let bootAt: number | null = null, turn = 0;
  const pose: SeatPose = { ...SEATED };
  let posed = false;                              // the sitter is out and moving this frame
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), lookFrom = new THREE.Vector3(), _d = new THREE.Vector3();
  const page = { w: 0.2, h: 0.15, center: SCREEN.clone().add(V(0, 0, PLANE)), fin: new THREE.Vector3() };
  const M = new THREE.Matrix4(), S = new THREE.Matrix4();

  const setState = (s: SeatState) => { state = s; o.onSeat?.(s); };
  const setNear = (v: boolean) => { if (v !== near) { near = v; o.onPrompt?.(v); } };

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

  function sit(now: number) {
    if (state !== "walking" || !near || explore.state.mode !== "walk") return;
    const p = explore.state.position, side = p.x < seat.pivot.x ? -1 : 1;
    const swing = -side * SWIVEL, face = Math.PI + swing;
    // his feet STAND in front of the seat once it has swung round to him
    const spot = V(seat.pivot.x - Math.sin(swing) * STAND, 0, seat.pivot.z - Math.cos(swing) * STAND);
    const pts = [spot];
    if (past(p, spot, seat.pivot) < STAND - 0.06) pts.unshift(V(seat.pivot.x + side * 0.55, 0, seat.pivot.z + 0.5));   // round the chair, not through it
    explore.release();
    explore.setFrozen(true);
    explore.walkTo(pts, face);
    camPos.copy(camera.position);
    camLook.copy(camera.position).addScaledVector(camera.getWorldDirection(_d), 2.4);
    screens.boot();
    bootAt = now;
    fit();
    act = { kind: "sit", side, swing, spot, face, t0: now, at: -1, path: null, pathAt: 0 };
    setNear(false);
    setState("sitting");
  }

  function stand(now: number) {
    if (state !== "seated" || !last) return;
    if (el) { el.style.pointerEvents = "none"; el.inert = true; }
    (document.activeElement as HTMLElement | null)?.blur?.();
    fit();
    project(1);
    act = { kind: "stand", ...last, t0: now, at: -1, path: new THREE.CatmullRomCurve3([page.fin.clone(), PASS, OTS, watch(last.side).pos], false, "centripetal"), pathAt: now };
    setState("standing");
  }

  function updateSit(a: NonNullable<typeof act>, dt: number, now: number) {
    const t = (now - a.t0) * rate, swungIn = a.swing * ease(seg(t, 0, 0.75));
    if (a.at < 0) {
      // walking over while the chair swings round; the sitter takes over once he has turned his back to it
      turn = swungIn;
      follow(watch(a.side), dt);
      if ((explore.arrived && t >= 0.75) || t > 3.5) {
        if (!explore.arrived) explore.place(a.spot.x, a.spot.z, a.face, { exact: true });
        a.at = now;
        dev.blendFrom(explore.takePose());
        explore.setPlayerVisible(false);
        dev.setVisible(true);
      }
      return;
    }
    const k = (now - a.at) * rate;
    const swing = seg(k, SWING_AT, SWING_T);
    turn = swungIn * (1 - ease(swing));
    Object.assign(pose, { swivel: turn, sit: seg(k, 0, SIT_T), feet: swing, hands: seg(k, HANDS_AT, HANDS_T) });
    posed = true;

    if (k < CAM_AT) { follow(watch(a.side), dt); return; }
    if (!a.path) {
      a.path = new THREE.CatmullRomCurve3([camera.position.clone(), OTS, PASS, page.fin.clone()], false, "centripetal");
      a.pathAt = now;
      lookFrom.copy(camLook);
    }
    const c = (now - a.pathAt) * rate, u = ease(seg(c, 0, CAM_T));
    camera.position.copy(a.path.getPoint(u));
    camera.lookAt(camLook.lerpVectors(lookFrom, page.center, ease(seg(u, 0, 0.45))));
    // past his ear nothing is between the camera and the glass: the page comes up on it
    const op = ease(seg(u, 0.68, 0.16));
    if (op > 0) project(op);
    if (c >= CAM_T && pose.hands >= 1) {
      if (el) { Object.assign(el.style, { transform: "none", opacity: "1", pointerEvents: "auto" }); el.inert = false; }
      setShown(true);
      last = { side: a.side, swing: a.swing, spot: a.spot, face: a.face };
      Object.assign(pose, SEATED);
      act = null;
      setState("seated");
    }
  }

  function updateStand(a: NonNullable<typeof act>, dt: number, now: number) {
    const t = (now - a.t0) * rate;
    if (a.at < 0) {
      // back out of the glass, past his ear, over his shoulder, to the aisle
      const u = ease(seg(t, 0, STAND_CAM));
      camera.position.copy(a.path!.getPoint(u));
      camera.lookAt(camLook.lerpVectors(page.center, watch(a.side).look, ease(seg(u, 0.35, 0.65))));
      camPos.copy(camera.position);
      if (shown) {
        const op = 1 - ease(seg(u, 0.1, 0.16));
        if (op > 0) project(op);
        else { setShown(false); screens.idle(); bootAt = null; }
      }
      // hands off the keys, the chair swings out with him, he stands
      const out = seg(t, STAND_SWING[0], STAND_SWING[1]);
      turn = a.swing * ease(out);
      Object.assign(pose, {
        swivel: turn, feet: 1 - out,
        hands: 1 - seg(t, STAND_HANDS[0], STAND_HANDS[1]),
        sit: 1 - seg(t, STAND_UP[0], STAND_UP[1]),
      });
      posed = true;
      if (t >= SWAP) {
        // the walker takes over, then steps clear of the chair
        a.at = now;
        const from = dev.takePose();
        dev.setVisible(false);
        explore.place(a.spot.x, a.spot.z, a.face, { yaw: 0, exact: true });
        explore.blendFrom(from);
        explore.setPlayerVisible(true);
        const fx = Math.sin(a.face), fz = Math.cos(a.face);
        const free = explore.grid.nearestFree(a.spot.x + fx * 0.35, a.spot.z + fz * 0.35, 0.22);
        explore.walkTo([V(free.x, 0, free.z)], a.face);
      }
      return;
    }
    // the empty chair swings back to the desk; the camera settles behind him and hands over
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
    /** something is moving that casts shadows (him, the chair) */
    get moving() { return state === "sitting" || state === "standing"; },
    /** what the sitter does this frame, or null when he's hidden */
    get pose(): SeatPose | null { return dev.visible ? pose : null; },

    update(dt: number, now: number) {
      posed = false;
      if (state === "walking") {
        const p = explore.state.position;
        setNear(explore.state.mode === "walk" && Math.hypot(p.x - seat.hip.x, p.z - seat.hip.z) < REACH);
      } else if (act) {
        if (act.kind === "sit") updateSit(act, dt, now);
        else updateStand(act, dt, now);
      }
      chair.rotation.y = CHAIR_RY + turn;
      return posed;
    },
  };
}

export type Sitting = ReturnType<typeof createSitting>;
