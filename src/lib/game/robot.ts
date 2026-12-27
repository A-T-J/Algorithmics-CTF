import * as THREE from "three";
import type { Face, RobotCommand } from "@/lib/heist/protocol";
import type { Bot } from "@/lib/prologue/bot";
import { blend, wrap } from "@/lib/prologue/walker";
import { route, STATIONS, type P, type Way } from "./map";
import { keySound } from "./sounds";
import type { Robot } from "./types";

/*
 * AlgoBot at work for the player's Python: the film's body (prologue/bot.ts) with a queue of commands. In the office
 * with nothing to do, he is the film's again.
 */

const PACE = 1.6;                             // m/s from room to room
/** m/s each clip is made for at 1x, measured from its feet in the GLB */
const STRIDE = { Walking: 1, Running: 1.9 };
const RUN = 1.25;                             // faster than this he runs
const CORNER = 0.25;                          // metres cut off either side of a corner
const BRAKE = 3, CRAWL = 0.4;                 // he slows into the last point as walker.ts does, down to this (m/s)
const STROLL = 1, TURN = 0.6, STEP = 0.5;     // short walks in m/s, seconds per quarter turn, metres per walk() step
const LIFT = 0.35;                            // radians the forearm lifts between key presses
const GESTURE = { thumbs_up: "ThumbsUp", wave: "Wave", yes: "Yes", no: "No", punch: "Punch", jump: "Jump", dance: "Dance" } as const;
/** where walk() may take him in the office: the open floor behind your desk, as in story.ts */
const OFFICE = { x0: -5.5, x1: -1.3, z0: 1.15, z1: 3.3 };

/** The model faces +z. */
const heading = (a: P, b: P) => Math.atan2(b.x - a.x, b.z - a.z);
const dist = (a: P, b: P) => Math.hypot(b.x - a.x, b.z - a.z);
const ease = (x: number) => x * x * (3 - 2 * x);
const { lerp } = THREE.MathUtils;

/* ---------- the way, without three.js objects, so that a script can walk it ---------- */

/** `way` cut where he takes the elevator: every part but the first begins with its `jump` point. */
export function legs(way: readonly Way[]) {
  const out: Way[][] = [[]];
  for (const w of way) {
    if (w.jump) out.push([]);
    out[out.length - 1].push(w);
  }
  return out;
}

/**
 * The walk from `from` through `way`, corners cut a little: how long it takes, how far along each point of `way`
 * is, and where he is after `t` seconds (a steady pace, slowing into the end).
 */
export function trace(from: P, way: readonly P[]) {
  const line: P[] = [{ x: from.x, z: from.z }], far = [0], marks: number[] = [];
  const add = (x: number, z: number) => {
    const d = dist(line[line.length - 1], { x, z });
    if (d < 1e-6) return;
    line.push({ x, z });
    far.push(far[far.length - 1] + d);
  };
  way.forEach((c, i) => {
    const a = i ? way[i - 1] : line[0], b = way[i + 1];
    const r = b ? Math.min(CORNER, dist(a, c) / 2, dist(c, b) / 2) : 0;
    if (!b || r < 1e-3) { add(c.x, c.z); marks.push(far[far.length - 1]); return; }
    const u = r / dist(a, c), v = r / dist(c, b);
    const p = { x: lerp(c.x, a.x, u), z: lerp(c.z, a.z, u) }, q = { x: lerp(c.x, b.x, v), z: lerp(c.z, b.z, v) };
    for (let k = 0; k <= 4; k++) {
      const s = k / 4, m = 1 - s;
      add(m * m * p.x + 2 * m * s * c.x + s * s * q.x, m * m * p.z + 2 * m * s * c.z + s * s * q.z);
      if (k === 2) marks.push(far[far.length - 1]);
    }
  });

  const length = far[far.length - 1], brake = Math.min(length, (PACE - CRAWL) / BRAKE), cruise = (length - brake) / PACE;
  const time = cruise + Math.log(1 + BRAKE * brake / CRAWL) / BRAKE;
  return {
    time,
    marks,
    at(t: number) {
      const left = t >= time ? 0 : t < cruise ? length - PACE * t : ((CRAWL + BRAKE * brake) * Math.exp(-BRAKE * (t - cruise)) - CRAWL) / BRAKE;
      const gone = length - left, speed = t < cruise ? PACE : CRAWL + BRAKE * left;
      let i = 1;
      while (i < line.length - 1 && far[i] < gone) i++;
      const a = line[i - 1], b = line[i] ?? a, k = line[i] ? (gone - far[i - 1]) / (far[i] - far[i - 1]) : 0;
      return { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k), heading: heading(a, b), speed, gone };
    },
  };
}

/* ---------- the robot ---------- */

/** One running piece of a command. `tick` gets the time since it started, at most `len`. */
interface Step {
  len: number;
  tick?(t: number): void;
  end?(): void;
  /** it also waits for this */
  ready?(): boolean;
  /** he can be stopped in the middle of it */
  cut?: boolean;
}
/** A step that is set up only when it starts, so it sees the pose the last one left. It may turn into more plans. */
interface Plan { legs: boolean; start(): Step | Plan[] | null }
interface Job { cmd: RobotCommand; done: () => void }

/**
 * `onRide`: he is taking the elevator from that cabin; he arrives when the promise resolves.
 * Call `update` once a frame from now on: the film's own `bot.update` does nothing any more.
 */
export function createRobot(bot: Bot, o: { onRide?: (from: "low" | "high") => Promise<void>; reducedMotion?: boolean } = {}): Robot {
  const { root, arm } = bot, pos = root.position;
  let room = 0, rate = 1, disposed = false;
  let going = 0;                               // the room a goto is taking him to
  let stepped = false;                         // out of the way: somebody is at the keypad

  /* ---------- queue state ---------- */
  const queue: Job[] = [];
  let job: Job | null = null;
  let plans: Plan[] = [];
  let errand: Plan[] = [];                     // his own moves: coming in, making room
  let step: Step | null = null, stepT = 0;
  let seated = false;

  /* ---------- the typing arm ---------- */
  let reach = 0, reachGoal = 0, typeT = -1, typeN = 0, armDirty = false;
  const keyPoint = new THREE.Vector3();
  const savedUpper = new THREE.Quaternion(), savedLower = new THREE.Quaternion();
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);

  bot.lend(true);

  const lock = () => STATIONS[room - 1];
  const spot = () => stepped ? lock().aside : lock().stand;
  /** in the office with nothing of ours to do: the body is the film's */
  const filming = () => !room && !step && !job && !queue.length && !errand.length && !seated && !reach;
  const toCamera = () => room ? heading(pos, lock().eye) : root.rotation.y;
  const toKeypad = () => !room ? root.rotation.y : stepped ? heading(pos, lock().key) : lock().face;
  const length = (name: string) => bot.action(name).getClip().duration;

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
  function clipStep(name: string, speed = 1): Step {
    const over = seated && (name === "Yes" || name === "No");      // head-only clips play over the seated pose
    bot.clip(name, 0.2, speed, over);
    return {
      len: Math.max(0.1, length(name) / speed - 0.25),
      end: () => { if (over) bot.action(name).fadeOut(0.25); else bot.clip("Idle", 0.25); },
    };
  }
  const wait = (len: number, fn?: () => void): Step => { fn?.(); return { len }; };
  /** straight to a spot of the floor he is on */
  function walkStep(to: P, backwards = false): Step | null {
    const from = { x: pos.x, z: pos.z }, len = dist(from, to) / STROLL;
    if (len < 0.01) return null;
    bot.clip("Walking", 0.2, backwards ? -1 : 1);
    return {
      len,
      tick: t => { pos.set(lerp(from.x, to.x, t / len), 0, lerp(from.z, to.z, t / len)); },
      end: () => { pos.set(to.x, 0, to.z); bot.clip("Idle", 0.25); },
    };
  }
  /** walk(): straight on or back, as far as the floor goes */
  function strollStep(steps: number): Step | null {
    const a = root.rotation.y + (steps < 0 ? Math.PI : 0), dx = Math.sin(a), dz = Math.cos(a), floor = room ? lock().floor : OFFICE;
    let d = Math.abs(steps) * STEP;
    if (dx > 1e-6) d = Math.min(d, (floor.x1 - pos.x) / dx); else if (dx < -1e-6) d = Math.min(d, (floor.x0 - pos.x) / dx);
    if (dz > 1e-6) d = Math.min(d, (floor.z1 - pos.z) / dz); else if (dz < -1e-6) d = Math.min(d, (floor.z0 - pos.z) / dz);
    return d < 0.01 ? null : walkStep({ x: pos.x + dx * d, z: pos.z + dz * d }, steps < 0);
  }
  function standStep(): Step {
    bot.clip("Standing", 0.1);
    seated = false;
    return { len: length("Standing"), end: () => bot.clip("Idle", 0.25) };
  }

  /** He got to this point of his way; a point of another room makes that room his. */
  function arrivedAt(w: Way) {
    room = w.room;
    robot.onWay?.(w);
  }
  /** along the way from room to room */
  function travel(way: readonly Way[]): Step | null {
    const path = trace(pos, way);
    if (!path.time) { way.forEach(arrivedAt); return null; }
    let next = 0, last = 0;
    return {
      len: path.time,
      tick: t => {
        const at = path.at(t), gait = at.speed > RUN ? "Running" : "Walking";
        pos.set(at.x, 0, at.z);
        root.rotation.y += wrap(at.heading - root.rotation.y) * blend(8, t - last);
        last = t;
        bot.clip(gait, 0.2);
        bot.action(gait).timeScale = Math.max(0.6, at.speed / STRIDE[gait]);      // his feet keep up with the floor
        while (next < way.length && path.marks[next] <= at.gone) arrivedAt(way[next++]);
      },
      end: () => bot.clip("Idle", 0.25),
    };
  }
  /** the elevator: once the page's ride is over, he is there */
  function rideStep(w: Way): Step {
    let there = !o.onRide;
    void o.onRide?.(w.room === 4 ? "low" : "high").catch(() => {}).finally(() => { there = true; });
    return { len: 0, ready: () => there, end: () => { pos.set(w.x, 0, w.z); arrivedAt(w); } };
  }

  const plan = (legs: boolean, start: Plan["start"]): Plan => ({ legs, start });
  const face = (f: Face) => plan(false, () => wait(0.25, () => bot.face(f)));
  const look = (at: "camera" | "keypad") => plan(true, () => turnStep(at === "camera" ? toCamera() : toKeypad()));
  /** Turn to the camera first when he faces away from it (and isn't sitting, for head-only clips). */
  const lookIfAway = (legs: boolean) => plan(legs, () => seated || Math.abs(wrap(toCamera() - root.rotation.y)) < Math.PI / 3 ? null : turnStep(toCamera()));
  const clip = (name: string, legs: boolean, speed = 1) => plan(legs, () => clipStep(name, speed));
  const away = (p: P) => dist(pos, p) > 0.05;
  /** turn to a spot of this room and walk there, if he isn't there */
  const walkTo = (to: () => P) => [
    plan(true, () => away(to()) ? turnStep(heading(pos, to())) : null),
    plan(true, () => away(to()) ? walkStep(to()) : null),
  ];
  /** a quick turn first when the way starts behind him, then the walk */
  const follow = (way: readonly Way[]) => [
    plan(true, () => way.length && Math.abs(wrap(heading(pos, way[0]) - root.rotation.y)) > 1 ? turnStep(heading(pos, way[0]), 0.3) : null),
    plan(true, () => travel(way)),
  ];
  /** he has arrived: he greets the room's camera and gets to work */
  const greet = () => plan(false, () => { going = 0; return [look("camera"), clip("Wave", true), look("keypad")]; });

  function goto(to: number): Plan[] {
    if (to === room) return [lookIfAway(false), clip("Yes", false)];
    const from = room;
    going = to;
    stepped = false;                           // whoever he made room for stays behind
    return [
      ...(from ? walkTo(() => STATIONS[from - 1].stand) : []),     // the way starts at the lock
      ...legs(route(from, to)).flatMap((part, i) => i ? [plan(true, () => rideStep(part[0])), ...follow(part.slice(1))] : follow(part)),
      greet(),
    ];
  }

  /** his hand goes to the keypad for `n` keys. Stopped in the middle, he is done with it too. */
  const typing = (n: number, end?: () => void) => [
    ...walkTo(() => stepped ? pos : lock().stand),                  // made room: he works the lock from where he is
    look("keypad"),
    plan(true, () => {
      const { x, y, z } = lock().key;
      keyPoint.set(x, y, z);
      reachGoal = 1; typeT = 0; typeN = n;
      let down = 0;                                  // keys so far; each is heard as his finger gets there (applyArm)
      return { len: 0.35 + 0.12 * n, cut: true, tick: t => { typeT = t; if (down < n && t > 0.39 + 0.12 * down) { down++; keySound(); } }, end: () => { reachGoal = 0; typeT = -1; end?.(); } };
    }),
  ];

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
          bot.clip("Sitting", 0.15);
          seated = true;
          return { len: length("Sitting") };                        // stays seated: no fade back
        })];
      case "fall":
        return [plan(true, () => {
          const down = length("Death");
          let up = false;
          bot.clip("Death", 0.1);
          return {
            len: down * 2 + 1,
            tick: t => {
              if (up || t < down + 1) return;
              up = true;                                            // get up: Death played backwards from the end
              const a = bot.action("Death");
              a.paused = false; a.timeScale = -1; a.time = down;
            },
            end: () => bot.clip("Idle", 0.25),
          };
        })];
      case "turn_left": case "turn_right":
        return [plan(true, () => turnStep(root.rotation.y + (c.kind === "turn_left" ? 1 : -1) * Math.PI / 2, TURN))];
      case "look":
        return [look(c.at)];
      case "walk":
        return [plan(true, () => strollStep(c.steps))];
      case "goto": {
        const to = Number(/^room([1-4])$/.exec(c.room)?.[1] ?? 0);
        return to ? [plan(false, () => goto(to))] : [];
      }
      case "say":
        return [plan(false, () => wait(0.3))];
      case "face":
        return [face(c.name)];
      case "type":
        return room ? typing(Math.max(0, c.length)) : [];           // no lock in the office
      case "connect":
        return room ? [...typing(3, () => robot.onLink?.(true)), clip("Yes", false, 1.5)] : [];
      case "disconnect":
        return room ? typing(1, () => robot.onLink?.(false)) : [];
      case "react":
        switch (c.mood) {
          case "best": return [clip("Yes", false, 1.5)];
          case "open": return [face("surprised"), look("camera"), clip("ThumbsUp", true), face("normal")];
          case "alarm": return [face("surprised"), clip("No", false), face("sad"), ...expand({ kind: "sit" })];
          case "error": return [look("camera"), clip("No", false), face("sad"), plan(false, () => wait(2)), face("normal")];
        }
    }
    return [];
  }

  /** Run what is waiting for `k` seconds of robot time. Zero-length steps don't cost a frame. */
  function advance(k: number) {
    for (let guard = 0; guard < 64; guard++) {
      if (!step) {
        if (job && !plans.length) { const { done } = job; job = null; going = 0; done(); continue; }
        // his own moves go before the next command, but never in the middle of a goto
        const list = errand.length && !going ? errand : plans;
        if (!list.length) {
          const next = queue.shift();
          if (!next) return;
          job = next;
          plans = expand(next.cmd);
          continue;
        }
        const p = list[0];
        if (p.legs && seated) step = standStep();                   // get up first; the plan waits
        else {
          list.shift();
          const made = p.start();
          if (Array.isArray(made)) list.unshift(...made); else step = made;
        }
        stepT = 0;
        if (!step) continue;
      }
      const s: Step = step;
      stepT += k;
      s.tick?.(Math.min(stepT, s.len));
      if (step !== s || (s.ready && !s.ready()) || stepT < s.len) return;
      k = s.ready ? 0 : stepT - s.len;                              // carry the rest into the next step, not a wait
      step = null;
      s.end?.();
    }
  }

  /** Drop the current command (resolving it) and whatever he was doing of his own. */
  function drop() {
    const done = job?.done;
    job = null; plans = []; errand = []; step = null; going = 0; typeT = -1;
    done?.();
  }

  /** Put back what the mixer gave the arm, before the next mixer update (it skips unchanged values). */
  function restoreArm() {
    if (!armDirty) return;
    arm.upper.quaternion.copy(savedUpper);
    arm.lower.quaternion.copy(savedLower);
    armDirty = false;
  }

  /** The typing pose: aim shoulder-to-fingertip at the keypad, and lift the forearm between keys. */
  function applyArm(k: number) {
    reach += (reachGoal - reach) * blend(10, k);
    if (reachGoal === 0 && reach < 0.005) reach = 0;
    if (reach === 0) return;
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

  /** On his feet at a spot, awake, arm down, no face. */
  function reset(x: number, z: number, a: number) {
    seated = false;
    reach = reachGoal = 0;
    restoreArm();
    bot.face("normal", true);
    bot.power(true, true);
    bot.place(x, z, a);
  }

  /** The film had him: stop its walk, and wake him if ADAM had switched him off. */
  function takeOver() {
    bot.walker.place(pos.x, pos.z, root.rotation.y);
    if (bot.on) return bot.clip("Idle");
    errand.push(plan(false, () => {                 // he stays sitting until he gets up
      bot.power(true);
      bot.face("surprised");
      return { len: 1, end: () => { bot.face("normal"); bot.clip("Idle"); } };
    }));
  }

  const robot: Robot = {
    root,
    ready: Promise.resolve(),                    // the body was loaded before we got it
    get room() { return room; },
    /** he is doing something (walking, waving, playing a command), not just breathing at the keypad */
    get busy() { return !!(step || job || queue.length || errand.length) || reach > 0 || seated; },

    enter(next, how) {
      const s = STATIONS[next - 1];
      if (!s || disposed) return;
      drop();
      room = next;
      stepped = false;
      if (how === "now" || o.reducedMotion) return reset(s.stand.x, s.stand.z, s.face);
      const way = route(next - 1, next), i = way.findIndex(w => w.room === next), from = way[i], rest = way.slice(i + 1);
      reset(from.x, from.z, heading(from, rest[0]));
      errand = [...follow(rest), greet()];       // commands wait until he has come in
    },

    /** Queue a command; the promise resolves when it has played. */
    play(cmd) {
      if (disposed) return Promise.resolve();
      if (filming()) takeOver();
      return new Promise<void>(done => { queue.push({ cmd, done }); });
    },

    /** Speed for clips, moves and turns (1 = normal). */
    setRate(r) { rate = Math.max(0, Math.min(64, r)); },

    /** Drop every queued command (resolving them) and stand at the lock, or where a goto was taking him. */
    clear() {
      if (filming()) return;
      const dropped = queue.splice(0), to = going || room, midway = going > 0;
      drop();
      for (const j of dropped) j.done();
      if (!to) return reset(pos.x, pos.z, root.rotation.y);
      room = to;
      const p = spot();
      reset(p.x, p.z, stepped ? heading(p, lock().key) : lock().face);
      if (midway) robot.onWay?.({ ...lock().stand, room });        // the camera follows him there
    },

    aside(v) {
      if (v === stepped) return;
      stepped = v;
      if (!room) return;
      errand.push(...walkTo(spot), look("keypad"));
      if (v && step?.cut) {                      // he stops typing and makes room at once
        const s: Step = step;
        step = null;
        s.end?.();
      }
    },

    update(dt) {
      restoreArm();
      if (filming()) return bot.film(dt);
      const k = dt * rate;
      advance(k);
      bot.pose(k, 12);
      applyArm(k);
    },

    /** The body is not ours to free: whoever made it does that. */
    dispose() {
      if (disposed) return;
      disposed = true;
      const dropped = queue.splice(0);
      drop();
      for (const j of dropped) j.done();
      restoreArm();
      bot.lend(false);
    },
  };
  return robot;
}
