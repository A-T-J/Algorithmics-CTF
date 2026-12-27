import * as THREE from "three";
import { crewMember } from "@/lib/crew/roster";
import type { OfficeStage } from "@/lib/office/engine";
import { createPerson, type Person, type Props } from "@/lib/prologue/person";
import { P } from "@/lib/prologue/walker";

/*
 * Your teammates in the office and the rooms: everyone sees everyone walk. A browser sends where its player has
 * walked since the last message, not where they are many times a second, so a message now and then is enough for a
 * smooth walk (a little late). Somebody who stands still sends nothing.
 */

/** How they talk: the team's channel (lib/team/session.ts). */
export interface MateLink {
  me: { id: string; name: string; character: string };
  /** seconds between two messages of one player: fewer when the event is bigger */
  readonly every: number;
  send(m: MateMessage | MateHello): void;
  /** "up": the channel is there (again) */
  listen(cb: (m: MateMessage | MateHello | "up") => void): () => void;
  /** who is in the team now, me too: somebody who isn't any more goes */
  members(): readonly string[];
}
export interface MateHello { hello: true }
export interface MateMessage {
  id: string;
  name: string;
  /** who they play (lib/crew/roster.ts) */
  who: string;
  /** at their PC */
  sit: boolean;
  /** x, z, x, z ...: the way they went since the last message; the last point is where they are */
  path: number[];
  face: number;
  /** they didn't walk there (the elevator, the alarm) */
  jump?: boolean;
}

const POINT = 0.35;                                // metres between two points of a way
const FAR = 7;                                     // further than this from where we have them: they are put there (the elevator, a lost message)
const NEAREST = [14, 10, 15, 9, 13, 5];            // the desks around yours, for teammates at their PC

/** Their name, over their head. */
function nameTag(name: string) {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  const font = `44px ${getComputedStyle(document.documentElement).getPropertyValue("--font-vt323") || "monospace"}`;
  g.font = font;
  c.width = Math.ceil(g.measureText(name).width) + 28;
  c.height = 56;
  g.font = font;
  g.fillStyle = "rgb(6 16 8 / 0.8)";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#6dff8e";
  g.textBaseline = "middle";
  g.fillText(name, 14, 29);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  tag.scale.set(0.17 * (c.width / c.height), 0.17, 1);
  tag.position.y = 1.98;
  return tag;
}

interface Mate { last: MateMessage; person: Person | null; tag: THREE.Sprite | null; desk: number }

export function createMates(stage: OfficeStage, props: Props, link: MateLink) {
  const { explore, staffed } = stage;
  // in the scene and not in the office's own part of it: they walk into the rooms too
  const world = { hall: stage.scene as unknown as THREE.Group, prepare: stage.prepare, warm: stage.warm };
  const mates = new Map<string, Mate>();
  let disposed = false;

  /* ---------- them ---------- */
  async function arrive(id: string, m: Mate) {
    const who = crewMember(m.last.who);
    for (let tries = 0; tries < 4 && !disposed && mates.get(id) === m; tries++) {
      try {
        const p = await createPerson(world, who, false, props, mates.size / 7);
        if (disposed || mates.get(id) !== m) return p.dispose();
        m.tag = nameTag(m.last.name);
        await stage.prepare(m.tag);
        if (disposed || mates.get(id) !== m) { drop(m.tag); return p.dispose(); }
        p.root.add(m.tag);
        m.person = p;
        put(m);
        return;
      } catch (e) {
        if (tries === 3) console.warn("a teammate could not be drawn", e);
        await new Promise(r => setTimeout(r, 3000));
      }
    }
  }
  /** at once where they are */
  function put({ person, last: { path, face, sit }, desk }: Mate) {
    if (!person) return;
    if (sit) person.sit(staffed.desks[desk]);
    else person.stand(path.at(-2)!, path.at(-1)!, face);
    person.root.visible = true;
  }
  function drop(tag: THREE.Sprite) {
    tag.material.map?.dispose();
    tag.material.dispose();
  }
  function leave(id: string) {
    const m = mates.get(id);
    mates.delete(id);
    if (m?.tag) drop(m.tag);
    m?.person?.dispose();
  }

  function hear(m: MateMessage) {
    if (m.id === link.me.id || !Array.isArray(m.path) || m.path.length < 2 || !m.path.every(Number.isFinite)) return;
    const known = mates.get(m.id);
    if (!known) {
      const taken = new Set([...mates.values()].map(x => x.desk)), desk = NEAREST.find(d => !taken.has(d)) ?? NEAREST[0];
      const mate: Mate = { last: m, person: null, tag: null, desk };
      mates.set(m.id, mate);
      void arrive(m.id, mate);
      return;
    }
    const was = known.last, { person } = known;
    known.last = m;
    if (!person) return;
    const at = person.root.position, way = [];
    for (let i = 0; i < m.path.length; i += 2) way.push(P(m.path[i], m.path[i + 1]));
    if (m.sit || was.sit || m.jump || Math.hypot(way[0].x - at.x, way[0].z - at.z) > FAR) return put(known);
    // there when the next message comes, however far it is
    let far = at.distanceTo(way[0]);
    for (let i = 1; i < way.length; i++) far += way[i].distanceTo(way[i - 1]);
    if (far < 0.05) person.walker.turnTo(m.face);
    else person.walker.go(way, Math.min(4, Math.max(1.1, far / link.every)), m.face);
  }

  /* ---------- me ---------- */
  let way: number[] = [], jump = false, sitting = false, clock = 0, sent = -99, moved = false, still = true, face = 0;
  const from = new THREE.Vector3(NaN, 0, NaN), here = new THREE.Vector3();
  const round = (n: number) => Math.round(n * 100) / 100;
  function tell() {
    const p = explore.state.position;
    way.push(round(p.x), round(p.z));
    link.send({ id: link.me.id, name: link.me.name, who: link.me.character, sit: sitting, path: way.slice(-80), face: round(face), ...(jump && { jump }) });
    way = [];
    jump = false;
    sent = clock;
  }

  const off = link.listen(m => {
    if (disposed) return;
    if (m === "up") { link.send({ hello: true }); if (moved) sent = -99, still = false; return; }
    if ("hello" in m) { if (moved) { still = false; sent = Math.min(sent, clock - link.every + Math.random()); } return; }
    hear(m);
  });

  link.send({ hello: true });                      // the channel may have been up for a while

  let check = 0;
  return {
    /** once a frame, while you walk or sit. `seated`: at your PC */
    update(dt: number, seated: boolean) {
      clock += dt;
      const p = explore.state.position;
      if (Number.isNaN(from.x)) { from.copy(p); here.copy(p); }
      if (!moved && (seated || p.distanceTo(from) > 0.3)) moved = true;        // until then we all stand on the same spot
      if (p.distanceTo(here) > 2) { way = []; jump = true; }                  // in one frame
      if (p.distanceTo(here) > POINT) {
        face = Math.atan2(p.x - here.x, p.z - here.z);
        here.copy(p);
        way.push(round(p.x), round(p.z));
        still = false;
      }
      if (seated !== sitting) { sitting = seated; still = false; }
      if (moved && !still && clock - sent > link.every) { tell(); still = p.distanceTo(here) < 0.02 || explore.state.speed < 0.1; }

      if ((check += dt) > 2) {
        check = 0;
        const team = link.members();
        for (const id of [...mates.keys()]) if (!team.includes(id)) leave(id);
      }
      for (const { person } of mates.values()) person?.update(dt);
    },
    dispose() {
      disposed = true;
      off();
      for (const id of [...mates.keys()]) leave(id);
    },
  };
}
export type Mates = ReturnType<typeof createMates>;
