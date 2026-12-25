import * as THREE from "three";
import type { OfficeStage, OfficeStory } from "@/lib/office/engine";
import type { RobotCall } from "@/lib/heist/protocol";
import { V } from "@/lib/three/builder";
import { type Arms, createArms } from "./arms";
import { createBot, type Bot } from "./bot";
import { FIRST, MATES, type Seat } from "./cast";
import { createPerson, keysAt, type Person } from "./person";
import { createSet, footBlob, thingsBox, type Picture } from "./set";
import { P } from "./walker";

/*
 * The prologue: one film, played in the real office. Everyone is at work, you too; ADAM arrives; people are
 * fired one by one, and only you (and your team) are left. You sit down at the one old computer ADAM doesn't
 * run, the camera goes into its screen, and from there you send AlgoBot to the first room in Python.
 *
 * Each chapter is a generator: it sets the whole room up itself, so any of them can be started from
 * nowhere, then yields how many seconds to wait, or a test to wait for. They cut straight into each other.
 */

export const CHAPTERS = ["happy", "adam", "fired", "you"] as const;
export type Chapter = (typeof CHAPTERS)[number];
type Script = Generator<number | (() => boolean), void>;

/** One camera position, or a slow move from `a` to `b` over `t` seconds. `blur`: how much is out of focus around what it looks at. */
interface Shot { a: THREE.Vector3; la: THREE.Vector3; b?: THREE.Vector3; lb?: THREE.Vector3; f: number; fb?: number; t?: number; ease?: boolean; blur?: number }

export interface StoryOptions {
  seats: Seat[];
  /** a team event: your team stays too */
  team: boolean;
  from: Chapter;
  /** `film`: the story has the camera */
  onState(s: { chapter: Chapter; film: boolean }): void;
  /** the camera on your screen has a new picture */
  onFeed(): void;
}

const FOV = 62;                                    // the walking camera's (explore.ts)
/** the office's security camera, high in the corner behind you */
const CCTV = { pos: V(-4.6, 2.52, 3.8), look: V(0.45, 0.62, -0.5), fov: 51 };
/** where AlgoBot was switched off, in the open floor behind your desk */
const OFF = { x: -2.3, z: 1.45, a: 0.35 };
const DOORWAY = [P(3.45, -1.55), P(3.85, -2.3), P(5.4, -2.35)];
const smooth = (k: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, k)));
const facing = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

export function createStory(stage: OfficeStage, o: StoryOptions) {
  const { scene, camera, explore, staffed } = stage, { desks } = staffed;
  const set = createSet(stage), blob = footBlob(), box = thingsBox(stage.materials);
  let people: (Person & { desk: number })[] = [], bot: Bot | null = null;
  let disposed = false, up = false;                // everyone is loaded, the picture is on

  let chapter: Chapter = o.from, script: Script | null = null, wait: number | (() => boolean) = 0;
  let clock = 0, shot: Shot | null = null, shotAt = 0, dark = 0, free = false, working = false;
  let odd = false, watching = false, hands: { arms: Arms; model: THREE.Object3D } | null = null, typingUntil = 0;
  let next: (() => void) | null = null;            // what the player's program is waiting for

  const tell = () => o.onState({ chapter, film: !!shot });
  const at = (desk: number) => people.find(p => p.desk === desk);
  const isMate = (p: { desk: number }) => o.team && MATES.includes(p.desk);

  /* ---------- the camera ---------- */
  function film(s: Shot) {
    const was = !!shot;
    shot = s;
    shotAt = clock;
    explore.setFrozen(true);
    if (!was) tell();
  }
  /** the camera is somebody else's: the one that dives into your screen (sitting.ts) */
  function cutFilm() {
    shot = null;
    stage.focus();
    camera.fov = FOV;
    camera.updateProjectionMatrix();
    tell();
  }
  const _p = V(0, 0, 0), _l = V(0, 0, 0);
  function shoot(s: Shot) {
    const k = s.t ? (clock - shotAt) / s.t : 0, e = s.ease === false ? Math.min(1, k) : smooth(k);
    _p.copy(s.a); if (s.b) _p.lerp(s.b, e);
    _l.copy(s.la); if (s.lb) _l.lerp(s.lb, e);
    _p.x += Math.sin(clock * 0.7) * 0.004;           // somebody is holding it
    _p.y += Math.sin(clock * 0.9 + 1) * 0.004;
    camera.position.copy(_p);
    camera.lookAt(_l);
    camera.fov = THREE.MathUtils.lerp(s.f, s.fb ?? s.f, e);
    camera.updateProjectionMatrix();
    stage.focus(_p.distanceTo(_l), s.blur ?? 0);
  }

  /* ---------- you ---------- */
  const { pivot } = stage.seat;
  /** at your desk, typing like the others */
  function work() {
    explore.setFrozen(true);
    explore.perform("sit", 60);
    explore.hold(pivot.x, -0.02, pivot.z + 0.04, Math.PI);
    working = true;
  }
  function stand(x: number, z: number, face: number) {
    letGo();
    explore.walkAgain();
    explore.place(x, z, face, { exact: true });
  }
  function letGo() {
    working = false;
    hands?.arms.restore();
    hands = null;
  }

  /* ---------- the room at the start of a chapter ---------- */
  const WORK: Picture[] = ["code", "sheet", "code", "mail", "code"];
  /** the lights over your desk (and your team's) */
  const yours = (x: number, z: number) => Math.abs(x - 0.8) < 0.1 && z > (o.team ? -4 : -1.5);
  /** `before` ADAM; `after`, still at work; `empty` */
  function room(how: "before" | "after" | "empty") {
    typingUntil = 0;
    free = false;
    next = null;
    dark = 0;
    set.door(false, true);
    set.banner(how === "before" ? "up" : "down");
    set.news(how !== "before");
    set.showAll(i => {
      const p = at(i);
      if (how === "empty") return p && isMate(p) ? "code" : "logo";
      return !p ? "off" : how === "before" ? WORK[i % WORK.length] : "code";
    });
    set.lampsOn((x, z) => how !== "empty" || yours(x, z));
    for (const p of people) if (how !== "empty" || isMate(p)) p.sit(desks[p.desk]); else p.hide();
    bot!.face("normal");
    bot!.power(true, true);
    bot!.hide();
  }
  /** over somebody's shoulder, at their screen */
  const over = (desk: number, t: number): Shot => {
    const s = desks[desk].screen;
    return { a: s.clone().add(V(-0.36, 0.33, 1.16)), b: s.clone().add(V(-0.3, 0.27, 0.92)), la: s.clone().add(V(0.02, -0.03, 0)), f: 36, t, ease: false, blur: 0.55 };
  };

  /* ---------- 1: a good place to work ---------- */
  function* happy(): Script {
    room("before");
    work();
    const pair = [at(16), at(17)];
    pair[0]?.stand(2.15, 1.75, facing(2.15, 1.75, 3.0, 1.5));
    pair[1]?.stand(3.0, 1.5, facing(3.0, 1.5, 2.15, 1.75));
    // past two people chatting, to you
    film({ a: V(3.7, 1.6, 3.65), la: V(1.9, 1.2, 0.2), b: V(-0.62, 1.5, 2.05), lb: V(0.04, 0.98, -0.35), f: 46, fb: 40, t: 7.5 });
    yield 1.6;
    pair[1]?.wave(2.4);
    yield 6.2;
    // AlgoBot on his round
    const tom = at(5);
    bot!.place(-1.6, -4.2, 0);
    bot!.walker.go([P(-1.7, -0.55)], 1.15, -1.0);
    film({ a: V(-1.15, 1.42, 3.1), b: V(-1.25, 1.38, 2.75), la: V(-2.15, 0.98, -0.5), f: 40, t: 6, ease: false, blur: 0.15 });
    yield () => bot!.walker.arrived;
    yield 0.35;
    tom?.look(bot!.root.position.clone().setY(1.25));
    yield bot!.play("Wave");
    tom?.look(null);
    yield 0.5;
    // Clara
    film({ a: V(1.12, 1.47, -3.62), b: V(1.2, 1.45, -3.55), la: V(1.66, 1.1, -1.98), f: 38, t: 4, ease: false, blur: 0.3 });
    yield 3;
    go("adam");
  }

  /* ---------- 2: ADAM ---------- */
  /** the aisle in front of the banner */
  const CROWD: [desk: number, x: number, z: number][] = [
    [FIRST, -2.0, -4.5], [16, -1.2, -4.85], [10, -2.1, -5.3], [5, -1.45, -5.6], [14, -1.95, -6.15], [6, -1.15, -6.35],
  ];
  function* adam(): Script {
    room("before");
    stand(-1.62, -3.45, Math.PI);
    const first = at(FIRST)!, tw = set.typewriter;
    set.show(FIRST, "write");
    tw.write(MINE, { cps: 11, blue: false, typed: 150 });
    film(over(FIRST, 9));
    yield 2.6;
    set.showAll(() => "adam");
    set.show(FIRST, "write");
    tw.write(["HELLO.", "I AM ADAM.", "", "I AM HERE TO HELP."], { cps: 13 });
    yield 0.4;
    first.hands("none");
    yield 3.7;
    // everyone gets up to see
    for (const p of people) {
      const c = CROWD.find(c => c[0] === p.desk), d = desks[p.desk], x = c?.[1] ?? d.x, z = c?.[2] ?? d.z + 0.98;
      p.stand(x, z, facing(x, z, 0.3, -8.3));
      p.look(V(0.3, 1.9, -8.3));
    }
    bot!.place(-1.6, -7.2, Math.PI - 0.5);
    film({ a: V(-1.95, 1.78, -1.35), b: V(-1.85, 1.74, -1.85), la: V(-0.4, 1.62, -8.3), f: 40, t: 5, ease: false });
    yield 0.7;
    set.banner("drop");
    yield 0.8;
    for (const [i, p] of people.entries()) { p.hands("clap"); if (i % 2) yield 0.12; }
    yield 2.7;
    bot!.play("Dance", 9);
    film({ a: V(-1.5, 1.62, -11.4), b: V(-1.5, 1.58, -10.9), la: V(-1.62, 1.1, -5.6), f: 34, t: 4.5, ease: false });
    bot!.root.rotation.y = Math.PI + 0.1;
    for (const p of people) p.look(null);
    yield 4.2;
    go("fired");
  }

  /* ---------- 3: one by one ---------- */
  function* fired(): Script {
    room("after");
    stand(-0.12, 1.25, Math.PI);
    const first = at(FIRST)!, d = desks[FIRST], tw = set.typewriter;
    set.show(FIRST, "write");
    tw.write(MINE, { cps: 11, blue: false, typed: 215 });
    film(over(FIRST, 11));
    yield 1.9;
    tw.write(NOTICE, { cps: 19 });
    yield 0.35;
    first.hands("none");
    yield 5;

    // out, with a box
    first.stand(3.35, 1.3, Math.PI);
    first.carry(true);
    first.walker.go(DOORWAY, 1.2);
    bot!.place(2.85, -0.9, 0.35);
    film({ a: V(3.05, 1.5, -5.4), b: V(3.1, 1.47, -5), la: V(3.42, 1.02, -0.8), f: 34, t: 6, ease: false });
    yield 1.1;
    first.look(bot!.root.position.clone().setY(1.3));
    bot!.play("Wave");
    yield 1.1;
    first.look(null);
    yield () => first.root.position.z < -0.6;
    bot!.walker.turnTo(2.2);
    yield () => first.root.position.z < -1.2;
    set.door(true);
    yield () => !first.shown;
    bot!.face("sad");
    yield 0.6;

    // her desk
    film({ ...over(FIRST, 4), blur: 0.4 });
    yield 0.8;
    set.show(FIRST, "logo");
    yield 0.5;
    set.lampOff(d.x, d.z);
    yield 1;

    yield* everyoneElse(people.filter(p => p !== first && !isMate(p)));

    // nobody left to bring the mail to
    bot!.place(-1.6, -4.4, 0);
    bot!.face("sad");
    bot!.walker.go([P(-1.6, -0.6)], 1, 0.9);
    film({ a: V(-1.9, 1.05, 3.7), b: V(-1.95, 1.05, 3.45), la: V(-1.75, 0.95, -0.4), f: 33, t: 12, ease: false, blur: 0.25 });
    yield () => bot!.walker.arrived;
    yield 0.8;
    bot!.walker.turnTo(-0.9);
    yield 1.3;
    set.show(5, "write");
    tw.write(NOTICE, { cps: 34 });
    film({ ...over(5, 5), blur: 0.4 });
    yield 3.2;
    set.show(5, "logo");
    go("you");
  }

  /**
   * They all walk out behind the desks to the stairwell, the ones with the longest way first. As each one goes,
   * their monitor turns from their code to the company's logo and the light over their desk goes out.
   */
  function* everyoneElse(all: typeof people): Script {
    const plan = all.map(p => {
      const k = desks[p.desk], x = k.x + (p.desk % 2 ? 0.46 : -0.46), z = k.z + 0.52, lane = k.z === 0 ? 1.95 : k.z + 1.2;
      p.stand(x, z, facing(x, z, 4.2, -2.35));
      p.look(V(4.2, 1.5, -2.35));
      const path = [P(x, z), P(k.x, lane), P(3.3, lane), ...(k.z === 0 ? [P(3.5, -1)] : []), P(3.75, -2.33), P(5.4, -2.35)];
      return { p, k, path, way: path.reduce((s, q, i) => (i ? s + q.distanceTo(path[i - 1]) : 0), 0), pace: 0 };
    }).sort((a, b) => b.way - a.way);
    // when each one sets off, and how fast, so that they reach the door one at a time
    const starts: number[] = [];
    plan.forEach((_, i) => starts.push(i ? starts[i - 1] + Math.max(0.42, 1.25 * 0.8 ** (i - 1)) : 1));
    let door = 0;
    for (const [i, q] of plan.map((q, i) => [i, q] as const).sort(([i, a], [j, b]) => starts[i] + a.way / 1.55 - starts[j] - b.way / 1.55)) {
      door = Math.max(door + 0.5, starts[i] + q.way / 1.55);
      q.pace = THREE.MathUtils.clamp(q.way / (door - starts[i]), 1, 1.7);
    }
    bot!.place(2.86, 0.3, facing(2.86, 0.3, 4.2, -2.35));         // he watches them go, out of their way
    const t0 = clock, empty = desks.map((_, i) => i).filter(i => !at(i));
    film({ a: V(-1.75, 2.45, 3.78), b: V(-1.6, 2.32, 3.2), la: V(-0.6, 0.72, -4), f: 53, t: 16, ease: false });
    set.door(true);
    for (const [i, { p, k, path, pace }] of plan.entries()) {
      yield () => clock - t0 >= starts[i];
      set.show(p.desk, "logo");
      const spare = empty.find(e => e === p.desk + 1);              // nobody's desk, next to theirs
      if (spare !== undefined) set.show(spare, "logo");
      p.look(null);
      p.carry();
      p.walker.go(path.slice(1), pace);
      set.lampOff(k.x, k.z);
      if (i > 2) set.lampOff(k.x, k.z);
    }
    yield 0.5;
    yield () => !plan.some(q => q.p.shown) || clock - t0 > 17;
    for (const { p } of plan) p.hide();
    set.door(false);
    for (const e of empty) set.show(e, "logo");
    set.lampsOn(yours);
    yield 1.3;
  }

  /* ---------- 4: you ---------- */
  function* alone(): Script {
    room("empty");
    stand(-0.12, 1.25, Math.PI);
    bot!.place(OFF.x, OFF.z, OFF.a);
    bot!.face("sad");
    // he is switched off; from him, in one move, to you
    const off = V(-1.05, 1.32, 3.8), him = V(OFF.x, 0.78, OFF.z);
    film({ a: off, b: off.clone().add(V(-0.06, -0.03, -0.12)), la: him, f: 42, t: 3, ease: false, blur: 0.25 });
    yield 0.8;
    bot!.power(false);
    yield 2.2;
    film({ a: camera.position.clone(), la: him, b: V(-0.75, 1.62, 3.1), lb: V(-0.05, 1.05, 0.2), f: 42, fb: FOV, t: 2.8 });
    yield 3;
    yield () => stage.sit();
    cutFilm();
  }

  const SCRIPTS: Record<Chapter, () => Script> = { happy, adam, fired, you: alone };
  function go(c: Chapter) {
    chapter = c;
    script = SCRIPTS[c]();
    wait = 0;
    tell();
  }

  /* ---------- what the player's Python makes him do, once they sit at the PC ---------- */
  function* perform(call: RobotCall): Script {
    const b = bot!, w = b.walker;
    if (!b.on) {
      b.power(true);
      b.face("surprised");
      yield 1;
      w.turnTo(facing(b.root.position.x, b.root.position.z, CCTV.pos.x, CCTV.pos.z));
      b.face("normal");
      yield 0.9;
    }
    if (call.kind === "goto") {
      w.go([P(-1.2, 2.15), P(0.15, 2.05)], 1.35, Math.PI);         // behind your chair
      yield () => w.arrived;
      yield 0.45;
      yield b.play("Wave");
      yield b.play("ThumbsUp") * 0.7;
      w.go([P(3.2, 1.9), P(3.45, 1.2), ...DOORWAY], 1.75);
      yield () => b.root.position.z < -0.6;
      set.door(true);
      yield () => b.root.position.x > 4.6;
      b.hide();
      set.door(false);
      yield 1.1;
    } else if (call.kind === "face") { b.face(call.name); yield 0.4; }
    else if (call.kind === "say") yield 0.6 + call.text.length * 0.05;
    else if (call.kind === "walk") {
      const p = b.root.position, a = b.root.rotation.y, d = call.steps * 0.5;
      const x = THREE.MathUtils.clamp(p.x + Math.sin(a) * d, -5.5, -1.3), z = THREE.MathUtils.clamp(p.z + Math.cos(a) * d, 1.15, 3.3);
      w.go([P(x, z)], 1, a);
      yield () => w.arrived;
    } else if (call.kind === "turn_left" || call.kind === "turn_right") { w.turnTo(b.root.rotation.y + (call.kind === "turn_left" ? 1 : -1) * Math.PI / 2); yield 0.8; }
    else yield b.play(CLIPS[call.kind] ?? "Yes");
  }
  function* performing(call: RobotCall): Script { yield* perform(call); const done = next; next = null; done?.(); }

  /* ---------- everyone comes in ---------- */
  const ready = (async () => {
    const make = async (s: Seat, i: number) =>
      Object.assign(await createPerson(scene, s.who, s.desk === FIRST || s.desk === 5, { blob, box }, i / o.seats.length, stage.prepare), { desk: s.desk });
    const [b, all] = await Promise.all([createBot(scene, blob, stage.prepare), Promise.all(o.seats.map(make))]);
    await explore.avatarReady;                       // you sit at your desk from the first picture
    if (disposed) { b.dispose(); all.forEach(p => p.dispose()); return; }
    bot = b;
    people = all;
    up = true;
    go(o.from);
  })();
  ready.catch(e => console.error("the prologue could not load its people", e));

  const story: OfficeStory = {
    ready,
    get dark() { return dark; },
    get free() { return free; },
    get feed() { return watching ? 1 / 20 : 0; },
    fed: () => o.onFeed(),
    update(dt) {
      if (!up) return;
      clock += dt;
      for (let i = 0; script && i < 20; i++) {
        if (typeof wait === "number" ? (wait -= i ? 0 : dt) > 0 : !wait()) break;
        const mine: Script = script, r = mine.next();
        if (script !== mine) { wait = 0; continue; }                 // it went on to the next chapter
        if (r.done) { script = null; break; }
        wait = r.value;
      }
      for (const p of people) if (p.shown && p.root.position.x > 4.6) p.hide();     // through the door
      // far from the camera, every second frame is enough
      odd = !odd;
      people.forEach((p, i) => {
        if (p.root.position.distanceToSquared(camera.position) < 36) p.update(dt);
        else if ((i % 2 === 0) === odd) p.update(dt * 2);
      });
      bot!.update(dt);
      set.update(dt);
      if (watching) {
        camera.position.copy(CCTV.pos);
        camera.lookAt(CCTV.look);
        camera.fov = CCTV.fov;
        camera.updateProjectionMatrix();
      } else if (shot) shoot(shot);
      if (watching || working) yourHands(dt);
    },
    dispose() {
      disposed = true;
      bot?.dispose();
      people.forEach(p => p.dispose());
      set.dispose();
      blob.geometry.dispose();
      (blob.material as THREE.MeshBasicMaterial).map?.dispose();
      (blob.material as THREE.Material).dispose();
      box.traverse(m => (m as THREE.Mesh).geometry?.dispose());
    },
  };

  /** at work you type like everyone else; on the camera, when you type */
  function yourHands(dt: number) {
    const model = explore.model;
    if (!model?.parent || !model.getObjectByName("Bip01_L_Hand")) return;
    if (hands?.model !== model) hands = { arms: createArms(model.parent, model), model };
    hands.arms.set(working || clock < typingUntil ? "type" : "none", keysAt(pivot.x, 0));
    hands.arms.restore();
    model.parent.updateMatrixWorld();
    hands.arms.apply(clock, dt);
  }

  return {
    story,
    go,
    /** on to the next chapter */
    skip() { const i = CHAPTERS.indexOf(chapter); if (up && i < CHAPTERS.length - 1) go(CHAPTERS[i + 1]); },
    /** the camera on your screen: on while you sit there and the office is what it shows */
    watch(v: boolean) {
      if (v === watching) return;
      watching = v;
      if (v) return;
      letGo();
      free = true;                                   // from here on you can leave your desk
      camera.fov = FOV;
      camera.updateProjectionMatrix();
    },
    /** the same picture, once, onto a canvas */
    still(to: HTMLCanvasElement) {
      const cam = new THREE.PerspectiveCamera(CCTV.fov, to.width / to.height, camera.near, camera.far);
      cam.position.copy(CCTV.pos);
      cam.lookAt(CCTV.look);
      cam.updateMatrixWorld();
      to.getContext("2d")!.drawImage(stage.snap(cam), 0, 0, to.width, to.height);
    },
    /** you pressed a key */
    typed() { typingUntil = clock + 0.9; },
    /** play one robot call; resolves when he has done it (goto: when he has left the office) */
    send(call: RobotCall) {
      return new Promise<void>(done => { next = done; script = performing(call); wait = 0; });
    },
  };
}
export type Story = ReturnType<typeof createStory>;

const CLIPS: Partial<Record<RobotCall["kind"], string>> = {
  wave: "Wave", dance: "Dance", jump: "Jump", yes: "Yes", no: "No", thumbs_up: "ThumbsUp", punch: "Punch",
};
/** what ADAM writes on the monitor of somebody he replaces */
const NOTICE = ["ADAM AI WILL TAKE", "IT FROM HERE.", "", "YOU ARE FIRED.", "PLEASE LEAVE."];
/** what Clara is working on */
const MINE = `def total(invoices):
    s = 0
    for inv in invoices:
        s += inv.amount
    return s

def late(invoices, today):
    out = []
    for inv in invoices:
        if inv.due < today:
            out.append(inv)
    return out

print(total(load("april.csv")))`.split("\n");
