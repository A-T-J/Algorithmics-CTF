import * as THREE from "three";

/** A texture painted with the 2D canvas API. */
export function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = canvas(w, h);
  draw(c.getContext("2d")!, w, h);
  return textureOf(c);
}

/** The same for a sheet of many prints, painted a few at a time: `draw` yields between them (for drain(), lib/slice.ts). */
export function* paintSheet(w: number, h: number, draw: (g: CanvasRenderingContext2D) => Generator<void>) {
  const c = canvas(w, h);
  yield* draw(c.getContext("2d")!);
  return textureOf(c);
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function textureOf(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
