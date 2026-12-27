import * as THREE from "three";
import { disposeAvatar, loadClips, loadGltf, tidyAvatar } from "@/lib/crew/avatar";
import { avatarUrl, type Recruit } from "@/lib/crew/roster";
import type { OfficeStage } from "@/lib/office/engine";
import type { Materials } from "@/lib/office/materials";
import { officeChair } from "@/lib/office/props/chair";
import { overworkedDesk } from "@/lib/office/props/clutter";
import { crt, curvedScreen, SCREEN_LOCAL, SCREEN_SIZE } from "@/lib/office/props/crt";
import { DESK_TOP, loneDesk } from "@/lib/office/props/cubicle";
import { HOME_KEYS, keyboard, mouse } from "@/lib/office/props/input";
import type { OfficeFonts } from "@/lib/office/textures";
import { KEYBOARD, type Kits, MOUSE_PAD } from "@/lib/office/world";
import { armOf, solveArm, turn } from "@/lib/prologue/arms";
import { box, Builder, V } from "@/lib/three/builder";
import { glow, std } from "@/lib/three/kit";
import { paint } from "@/lib/three/paint";

/*
 * What is in the vault: ADAM. Not a machine, but one very tired employee at a desk, answering everybody by hand.
 * The desk is an office desk without its walls (the cubicle's frame: he sits at +z and faces -z), turned so that you
 * see his face, his hands and the light of his screen from the round door.
 */

/** the desk's place in room 4's frame, and which way he faces there */
const AT = { x: -1.48, z: -3.25, face: 0.85 };
/** his chair, pulled in to the desk (its front edge is at 0) */
const SEAT = 0.32;

/* ---------- the desk ---------- */

/** What he is answering right now. */
function chat(f: OfficeFonts) {
  return paint(512, 388, (g, w, h) => {
    g.fillStyle = "#07120b"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#1c5c34"; g.fillRect(0, 0, w, 62);
    g.font = `700 32px ${f.mono}`; g.fillStyle = "#d9ffe5"; g.fillText("4,112 WAITING", 28, 42);
    g.font = `400 34px ${f.mono}`; g.fillStyle = "#58d68a";
    g.fillText("> are you a real", 28, 146);
    g.fillText("  person?", 28, 190);
    g.fillStyle = "#c9ffdb"; g.fillText("ADAM is typing...", 28, 300);
  });
}

/** The soft shadow under the desk and the chair, which the vault's floor has none of. */
function shade() {
  const w = 2.6, d = 2.2;
  const map = paint(208, 176, g => {
    g.filter = "blur(9px)";
    g.fillStyle = "rgba(0,0,0,0.62)"; g.fillRect(40, 38, 128, 60);          // 80 px to the metre; the desk's front edge is at 98
    g.beginPath(); g.arc(104, 98 + SEAT * 80, 25, 0, Math.PI * 2); g.fill();
  });
  const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  return { mat, geo: new THREE.PlaneGeometry(w, d), z: d / 2 - 98 / 80 };
}

/** His desk, into the vault (Wing.vault). What it paints is for the caller to throw away. */
export function adamsDesk(vault: THREE.Group, M: Materials, K: Kits, fonts: OfficeFonts) {
  const place = new THREE.Group(), b = new Builder();
  place.name = "adam";
  place.position.set(AT.x, 0, AT.z);
  place.rotation.y = AT.face + Math.PI;
  vault.add(place);

  const name = paint(512, 128, (g, w, h) => {
    g.fillStyle = "#10203d"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `800 92px ${fonts.sans}`; g.fillText("ADAM", w / 2, h / 2 + 6);
  });
  const text = chat(fonts), under = shade();
  const plate = std({ map: name, roughness: 0.5 }), screen = glow(1.5, text);

  loneDesk(b, M);
  // the monitor to one side, or it would hide his face from the door
  b.at(-0.21, DESK_TOP, -0.45, 0.3, () => {
    crt(b, M, K.crt, { detail: "bg", body: M.beigeOld, screen: null });
    b.put(curvedScreen(SCREEN_SIZE.w, SCREEN_SIZE.h, 0.01), screen, SCREEN_LOCAL.x, SCREEN_LOCAL.y, SCREEN_LOCAL.z);
  });
  b.at(KEYBOARD.x, KEYBOARD.y, KEYBOARD.z, 0, () => keyboard(b, M, { detail: "hero" }));
  b.at(MOUSE_PAD.x, MOUSE_PAD.y, MOUSE_PAD.z, 0, () => mouse(b, M, K.input, { detail: "bg", ry: -0.1 }));
  officeChair(b, M, 0, SEAT, 0, { detail: "bg", seed: 4 });
  overworkedDesk(b, M, K.clutter);
  // his name, on the back of the desk: the first thing you read
  b.put(box(0.64, 0.16, 0.012), M.charcoal, 0, 0.6, -0.757);
  b.put(new THREE.PlaneGeometry(0.62, 0.145), plate, 0, 0.6, -0.7645, Math.PI);
  b.put(under.geo, under.mat, 0, 0.003, under.z, 0, -Math.PI / 2);
  b.bake(place);
  place.traverse(o => { o.castShadow = o.receiveShadow = false; });
  return { materials: [plate, screen, under.mat] as THREE.Material[], textures: [name, text, under.mat.map!] };
}

/* ---------- him ---------- */

const smooth = (k: number) => THREE.MathUtils.smoothstep(k, 0, 1);
/** he nods off for this long, then wakes with a start; seconds */
const DOZE = { from: 2.5, to: 9, wake: 0.22, every: 12.5 };
/** he looks up at whoever is this close, m */
const NOTICE = 2.3;

/** `who` lends him the body. Resolves once he sits there, ready to draw. */
export async function createAdam({ scene, vault, prepare, warm }: Pick<OfficeStage, "scene" | "vault" | "prepare" | "warm">, who: Recruit) {
  const [gltf, pack] = await Promise.all([loadGltf(avatarUrl(who.id)), loadClips(who.female)]);
  const place = vault.getObjectByName("adam")!, model = gltf.scene, root = new THREE.Group();
  tidyAvatar(model);
  model.traverse(o => { o.castShadow = o.receiveShadow = false; });
  await prepare(model);
  root.add(model);
  root.position.y = -50;                             // drawn once, where nobody sees it
  scene.add(root);
  try { await warm(root); } catch (e) { scene.remove(root); disposeAvatar(model); throw e; }
  place.add(root);
  root.position.set(0, -0.02, SEAT - 0.04);
  root.rotation.y = Math.PI;

  // sat down for good: the last frame of the clip, and everything else is added to it
  const mixer = new THREE.AnimationMixer(model), sit = pack.find(a => a.name === "sit_down_chair")!;
  const hips = sit.tracks.find(t => t.name === "Bip01_Pelvis.position");
  mixer.clipAction(sit).play();
  mixer.setTime(sit.duration - 0.01);
  const bone = (n: string) => model.getObjectByName(`Bip01_${n}`) as THREE.Bone;
  if (hips) { bone("Pelvis").position.x = hips.values[0]; bone("Pelvis").position.z = hips.values[2]; }      // where he started: in place
  root.updateWorldMatrix(true, true);

  const spine = [bone("Spine"), bone("Spine1"), bone("Spine2")], neck = bone("Neck"), head = bone("Head");
  const left = armOf(model, "L"), right = armOf(model, "R");
  const posed = [...spine, neck, head, left.upper, left.fore, left.hand, right.upper, right.fore, right.hand];
  const rest = posed.map(b => b.quaternion.clone());

  /** a spot by his head (his left, up, ahead; metres), kept on the head */
  const onHead = (x: number, y: number, z: number) => {
    const p = root.worldToLocal(head.getWorldPosition(V(0, 0, 0))).add(V(x, y, z));
    return head.worldToLocal(root.localToWorld(p));
  };
  const cheek = onHead(0.075, -0.06, 0.055), temple = onHead(0.085, 0.05, 0.07);
  const lids = ["LEyeBlinkTop", "REyeBlinkTop"].map(n => bone(n)).filter(Boolean).map(b => {
    const p = b.getWorldPosition(V(0, 0, 0)), shut = b.parent!.worldToLocal(p.clone().add(V(0, -0.009, 0)));
    return { b, open: b.position.clone(), down: shut.sub(b.parent!.worldToLocal(p)) };
  });

  const X = V(0, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 0), wrist = V(0, 0, 0), tip = V(0, 0, 0), pole = V(0, 0, 0), at = V(0, 0, 0);
  const keys = KEYBOARD.clone().add(HOME_KEYS.right);
  let t = 0, awake = 0, yaw = 0;

  return {
    who,
    /** `you`: where the player stands, in the world */
    update(dt: number, you: THREE.Vector3) {
      t += dt;
      posed.forEach((b, i) => b.quaternion.copy(rest[i]));
      root.updateWorldMatrix(true, false);
      X.set(1, 0, 0).transformDirection(root.matrixWorld);         // turning round it: nodding
      Z.set(0, 0, 1).transformDirection(root.matrixWorld);         // round this one: the head to a shoulder
      root.worldToLocal(at.copy(you));
      const seen = Math.hypot(at.x, at.z) < NOTICE, k = 1 - Math.exp(-dt * 3);
      awake += ((seen ? 1 : 0) - awake) * k;
      yaw += ((seen ? THREE.MathUtils.clamp(Math.atan2(at.x, at.z), -0.9, 0.5) : 0) - yaw) * k;

      const p = t % DOZE.every;
      const asleep = (1 - awake) * (p < DOZE.to ? smooth((p - DOZE.from) / (DOZE.to - DOZE.from)) : 1 - smooth((p - DOZE.to) / DOZE.wake));
      const breath = Math.sin(t * 1.25) * 0.012;

      for (const s of spine) turn(s, X, 0.235 + 0.01 * asleep + breath / 3);
      turn(neck, Y, yaw * 0.4);
      turn(head, Y, yaw * 0.6);
      turn(neck, X, -0.12 + 0.18 * asleep - 0.12 * awake);
      turn(head, X, -0.1 + 0.22 * asleep - 0.14 * awake);
      turn(head, Z, -0.2);
      for (const l of lids) l.b.position.copy(l.open).add(at.copy(l.down).multiplyScalar(0.2 + 0.8 * asleep));

      // the left hand holds the head up, its elbow on the desk
      head.updateWorldMatrix(true, false);
      solveArm(left, head.localToWorld(wrist.copy(cheek)), head.localToWorld(tip.copy(temple)), pole.set(0.35, -1, 0.5).transformDirection(root.matrixWorld));
      // the right one types, one key at a time, until he drops off
      const busy = 1 - smooth(asleep * 4), press = Math.max(0, Math.sin(t * 5.2) * Math.sin(t * 1.9)) * busy;
      tip.copy(keys).add(at.set(Math.sin(t * 1.1) * 0.03 * busy, 0.016 - 0.014 * press - 0.004 * (1 - busy), 0));
      wrist.copy(tip).add(at.set(0.01, 0.04, 0.135));
      solveArm(right, place.localToWorld(wrist), place.localToWorld(tip), pole.set(-0.5, -1, -0.3).transformDirection(root.matrixWorld));
    },
    dispose() {
      mixer.stopAllAction();
      place.remove(root);
      disposeAvatar(model);
    },
  };
}
export type Adam = Awaited<ReturnType<typeof createAdam>>;
