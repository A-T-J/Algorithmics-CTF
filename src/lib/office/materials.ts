import * as THREE from "three";
import { verticalAO } from "@/lib/three/bake";
import { createKit, glow, std } from "@/lib/three/kit";
import { synergyPoster } from "@/lib/three/prints";
import type { Surfaces } from "@/lib/three/surfaces";
import { adamBanner, grain, officePrints, type OfficeFonts } from "./textures";
import { ROOM } from "./world";

const n = (v: number) => new THREE.Vector2(v, v);
const led = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });

/**
 * Everything the office is made of, by role: props pick a role, never a one-off colour, so the
 * whole room reads as one place. `textures` lists what to dispose.
 */
export function createMaterials(S: Surfaces, fonts: OfficeFonts) {
  const W = ROOM.x1 - ROOM.x0, D = ROOM.z1 - ROOM.z0;
  const P = officePrints();
  const adam = adamBanner(fonts), synergy = synergyPoster();
  const aoPanel = verticalAO(0.5, 0), aoWall = verticalAO(0.42, 0.22);
  const rough = grain();                       // soft roughness variation, so no surface is perfectly uniform
  const materials = {
    ...createKit(),

    /* ---- the room ---- */
    carpet:   std({ ...S.get("carpet", W, D), normalScale: n(0.9), color: 0x6c7682, roughness: 1 }),     // 1 m carpet tiles
    fabric:   std({ ...S.get("fabric", 4.5, 3.5), normalScale: n(0.7), color: 0x76869a, roughness: 1, aoMap: aoPanel }),
    wall:     std({ ...S.get("wall", 8, 2.7), normalScale: n(0.5), color: 0xe7e4dd, roughness: 0.92, aoMap: aoWall }),
    ceil:     std({ ...S.get("ceiling", W / 0.6, D / 0.6), normalScale: n(0.8), roughness: 1 }),           // 60 cm tiles
    skirting: std({ color: 0x36383c, roughness: 0.55 }),                         // vinyl cove base along walls and panels
    mullion:  std({ color: 0x3b3e42, roughness: 0.4, metalness: 0.6 }),
    blind:    std({ color: 0xdedbd2, roughness: 0.6 }),

    /* ---- furniture ---- */
    laminate: std({ color: 0xcdc9c0, roughness: 0.55, roughnessMap: rough }),   // desk tops
    edge:     std({ color: 0x77756f, roughness: 0.4 }),                          // PVC edge band on desk tops and shelves
    steel:    std({ color: 0x46484d, roughness: 0.5, metalness: 0.35, roughnessMap: rough, aoMap: aoPanel, aoMapIntensity: 0.6 }), // powder-coated legs, frames, pedestals
    steelLight: std({ color: 0xa5a8ad, roughness: 0.38, metalness: 0.55 }),     // partition caps and trims
    alu:      std({ color: 0xc3c6ca, roughness: 0.25, metalness: 1, roughnessMap: rough }), // polished chair bases, handles
    deskDark: std({ color: 0x55575c, roughness: 0.6, metalness: 0.4, aoMap: aoPanel, aoMapIntensity: 0.8 }),

    /* ---- plastics ---- */
    beige:    std({ color: 0xd8cdb2, roughness: 0.55, roughnessMap: rough }),   // computer plastic
    beige2:   std({ color: 0xb6aa90, roughness: 0.6, roughnessMap: rough }),    // darker parts: bases, vents, trims
    beigeOld: std({ color: 0xcfbf98, roughness: 0.58, roughnessMap: rough }),   // the same plastic, yellowed by the sun
    key:      std({ color: 0xcfc4a8, roughness: 0.5 }),                          // keycaps
    keyDark:  std({ color: 0xa69c82, roughness: 0.5 }),                          // modifier keys
    black:    std({ color: 0x1c1d20, roughness: 0.42, roughnessMap: rough }),   // glossy black plastic: chair shells, phone, mouse
    charcoal: std({ color: 0x303237, roughness: 0.65, roughnessMap: rough }),   // textured dark plastic
    rubber:   std({ color: 0x121212, roughness: 0.85 }),                         // casters, cables, feet, cords
    chairFabric: std({ ...S.get("fabric", 3, 3), normalScale: n(1), color: 0x3b3e45, roughness: 1 }),

    /* ---- paper and packing ---- */
    card:     std({ color: 0xa8814e, roughness: 0.92 }),
    tape:     std({ color: 0xc9b48a, roughness: 0.35 }),

    /* ---- prints ---- */
    banner:   std({ map: adam, roughness: 0.7, emissive: 0xffffff, emissiveMap: adam, emissiveIntensity: 0.25 }),
    synergy:  std({ map: synergy, roughness: 0.6 }),
    sticky:   std({ map: P.sticky, roughness: 0.8 }),
    mug:      std({ map: P.mug, roughness: 0.25 }),
    mugInside:std({ color: 0xf0eee8, roughness: 0.3, side: THREE.BackSide }),
    coffee:   std({ color: 0x1c0f07, roughness: 0.1 }),

    /* ---- light sources: unlit, brighter than white so they bloom ---- */
    saver:    glow(0.9, P.saver),
    sky:      glow(3.2, P.sky),
    ledGreen: led(0.4, 3, 0.8),
    ledAmber: led(3, 1.6, 0.2),

    /* ---- him ---- */
    devBody:  std({ color: 0x8fa4ba, roughness: 0.75 }),
    devJoint: std({ color: 0x2c3038, roughness: 0.6 }),
  };
  return { materials, textures: [...Object.values(P), adam, synergy, aoPanel, aoWall, rough] };
}

export type Materials = ReturnType<typeof createMaterials>["materials"];
