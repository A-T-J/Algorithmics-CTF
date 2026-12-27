import * as THREE from "three";
import { FULLSCREEN_VERTEX, fullscreen, HDR } from "@/lib/three/renderer";
import type { CameraWall, Wing } from "./types";

const SNOW = 0.45;        // seconds of static when the view switches rooms
const FEED = 0.8;         // the cameras render at 80 % of the screen: CCTV is soft anyway
const WARMUP = 0.9;       // seconds the tube takes to switch on
/*
 * How often each part is drawn (s). The cameras are on screen the whole time a student writes code: all
 * four at 60 a second kept a UHD 620 over 80 % busy. Security cameras are choppy anyway.
 */
const TUBE = 1 / 30;      // the picture tube: scan lines, noise, hum
const QUIET = 1 / 12;     // the live camera while nothing moves in its room (while it does: every tube frame)
const ASLEEP = 0.6;       // the other cameras: only their little lights blink
const NEVER = -Infinity;  // not drawn yet, or its picture is gone: draw it now

const FRAGMENT = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D tFeed;
  uniform vec2 uTexel;
  uniform float uTime, uLive, uSolo, uStatic, uPower, uLines, uAspect;

  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float rbox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
  float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  // each CCTV camera: a mild wide-angle barrel inside its cell, corners stay in frame. n cells a side: 2, or 1 for one camera
  vec2 lens(vec2 uv, float n, out vec2 cell, out vec2 local) {
    cell = floor(clamp(uv, 0.0, 0.9999) * n);
    local = uv * n - cell - 0.5;
    vec2 src = 0.5 + local * (1.0 + 0.22 * dot(local, local)) / (1.0 + 0.22 * 0.5);
    return (cell + clamp(src, 0.004, 0.996)) / n;
  }

  void main() {
    vec2 cc = vUv - 0.5;
    vec2 uv = vUv + cc * dot(cc, cc) * 0.05;                                  // curved glass
    float edge = rbox((uv - 0.5) * vec2(uAspect, 1.0), vec2(0.5 * uAspect, 0.5), 0.035);
    float glass = 1.0 - smoothstep(-0.002, 0.002, edge);

    // switch-on: a bright line that opens up
    float sy = mix(0.006, 1.0, smoothstep(0.25, 0.85, uPower));
    float sx = smoothstep(0.0, 0.25, uPower);
    vec2 p = (uv - 0.5) / vec2(max(sx, 0.001), sy) + 0.5;
    float on = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);

    // raster: one sample per scanline; the picture rolls while switching rooms
    float st = uStatic;
    float ly = p.y * uLines, li = floor(ly), dy = fract(ly) - 0.5;
    float jit = (hash(vec2(li, floor(uTime * 30.0))) - 0.5) * (0.0006 + st * 0.02);
    vec2 sp = vec2(p.x + jit, fract((li + 0.5) / uLines + st * st * 0.4));

    vec2 cell, local;
    bool solo = uSolo > -0.5;
    vec2 f = lens(sp, solo ? 1.0 : 2.0, cell, local);
    vec3 col = texture2D(tFeed, f).rgb;
    vec3 halo = 0.25 * (texture2D(tFeed, f + uTexel * vec2(3.0, 2.0)).rgb + texture2D(tFeed, f - uTexel * vec2(3.0, 2.0)).rgb
                      + texture2D(tFeed, f + uTexel * vec2(-3.0, 2.0)).rgb + texture2D(tFeed, f + uTexel * vec2(3.0, -2.0)).rgb);

    // camera: exposure, a little washed out, soft contrast, grain, lens vignette
    col = 1.0 - exp(-col * 0.95);
    col = mix(vec3(lum(col)), col, 0.85);
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
    // the grain changes 30 times a second (TUBE): at 60 the eye averaged twice as many, so it takes less to look the same
    col += (hash(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0) - 0.5) * 0.028;
    col *= 1.0 - 0.45 * pow(clamp(length(local) * 1.3, 0.0, 1.0), 3.0);
    float cam = (cell.y > 0.5 ? 0.0 : 2.0) + cell.x;
    col *= solo || abs(cam - uLive) < 0.5 ? 1.0 : 0.8;

    // electron beam: visible scanlines, bright lines get fatter; glow around bright things
    float w = mix(0.3, 0.55, clamp(lum(col), 0.0, 1.0));
    float beam = exp(-(dy * dy) / (2.0 * w * w));
    vec3 c = col * mix(1.0, beam * 1.45, 0.5);
    c += max(1.0 - exp(-halo * 1.15) - 0.55, 0.0) * 0.35;

    vec2 d = abs(p - 0.5);
    if (!solo) c *= 1.0 - max(step(d.x, 0.002), step(d.y, 0.002 * uAspect));  // seams between cameras
    float snow = hash(vec2(floor(p.x * uLines * uAspect), li) + fract(uTime * 3.7) * 271.0);
    c = mix(c, vec3(snow) * beam, st);
    c *= 0.97 + 0.03 * sin((p.y - uTime * 0.1) * 6.2831);                     // mains hum

    c = pow(max(c, 0.0), vec3(1.0 / 2.2));
    c *= mix(0.62, 1.0, smoothstep(0.85, 0.3, length(cc * vec2(1.0, 0.92))));   // tube shading
    c += vec3(0.025) * smoothstep(0.45, 0.0, length((vUv - vec2(0.78, 0.84)) * vec2(1.0, 1.7)));
    c *= 1.0 + (1.0 - smoothstep(0.6, 1.0, uPower)) * 2.0;
    gl_FragColor = vec4(c * glass * on, 1.0);
  }
`;

/**
 * Artificialslop's security monitor: four cameras on one old colour CRT. Each room of the wing is drawn from
 * its camera into a quarter of one multisampled target (or, picked on its own, into all of it); one full-screen
 * pass turns that into the tube. The renderer is given (it may be the one that draws the office), so it is left
 * as it was found.
 */
export function createCameras(renderer: THREE.WebGLRenderer, o: {
  scene: THREE.Scene;
  wing: Wing;
  /** something moves in the live room, so draw it at every tube frame */
  busy: () => boolean;
  /** set the scene up for this room's camera (what is visible, the lights; `alarm` 0 to 1 is how red); null: put it back */
  view: (room: number | null, alarm: number) => void;
  reducedMotion: boolean;
}): CameraWall & { readonly feed: THREE.WebGLRenderTarget; readonly pass: { readonly scene: THREE.Scene; readonly camera: THREE.Camera } } {
  const { scene, wing } = o;
  const feed = new THREE.WebGLRenderTarget(4, 4, { ...HDR, samples: 4 });
  feed.scissorTest = true;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tFeed: { value: feed.texture }, uTexel: { value: new THREE.Vector2() },
      uTime: { value: 0 }, uLive: { value: 0 }, uSolo: { value: -1 }, uStatic: { value: 0 }, uPower: { value: 0 },
      uLines: { value: 240 }, uAspect: { value: 1.5 },
    },
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const pass = fullscreen(material);
  const U = material.uniforms;

  let live = -1, solo = -1, alarmed = false, switched = false, staticUntil = 0, tubeAt = NEVER;   // solo -1: all four
  let startedAt: number | null = null;              // the first draw: the tube switches on then
  const drawnAt = [NEVER, NEVER, NEVER, NEVER];     // when each camera was last drawn
  // how the doors camera `i` sees stood then: its room's own, and the one it was entered by (shared with room i - 1)
  const doors = (i: number) => [wing.opened(i), i ? wing.opened(i - 1) : 0];
  const seen = [0, 1, 2, 3].map(() => [0, 0]);

  function draw(_dt: number, now: number, force = false) {
    if (!force && now - tubeAt < TUBE - 0.008) return;             // half a frame early: every second one on a 60 Hz screen
    tubeAt = now;
    startedAt ??= now;
    if (switched) staticUntil = now + SNOW;
    switched = false;
    if (force) {
      staticUntil = 0;
      startedAt = Math.min(startedAt, now - WARMUP);
    }
    const t = now - startedAt;                                     // from 0: the shader loses its grain on big numbers
    U.uTime.value = t;
    U.uStatic.value = Math.max(0, Math.min(1, (staticUntil - now) / SNOW));
    U.uPower.value = o.reducedMotion ? 1 : Math.min(1, t / WARMUP);

    const watched = solo < 0 ? [0, 1, 2, 3] : [solo];
    let resting = -1;                                // one sleeping camera a frame at most, the stalest
    for (const i of watched) if (i !== live && now - drawnAt[i] > ASLEEP && (resting < 0 || drawnAt[i] < drawnAt[resting])) resting = i;
    const due = watched.filter(i => force || drawnAt[i] === NEVER || i === resting
      || doors(i).some((open, k) => open !== seen[i][k])             // a door it sees has moved
      || (i === solo && o.busy())                                    // alone on the screen: he may be in view through a door
      || (i === live && (alarmed || o.busy() || now - drawnAt[i] >= QUIET - 0.008)));

    const target = renderer.getRenderTarget(), autoClear = renderer.autoClear;
    renderer.autoClear = true;                       // the scissor keeps the clearing to one quarter
    const n = solo < 0 ? 2 : 1;                      // cameras a side of the feed
    const w = Math.floor(feed.width / n), h = Math.floor(feed.height / n);
    const pulse = (0.75 + 0.45 * Math.max(0, Math.sin(t * 7))) / 1.2;
    for (const i of due) {                           // the other quarters of the feed keep their last picture
      drawnAt[i] = now;
      seen[i] = doors(i);
      const x = solo < 0 ? (i % 2) * w : 0, y = solo < 0 && i < 2 ? h : 0;
      feed.viewport.set(x, y, w, h);
      feed.scissor.set(x, y, w, h);
      renderer.setRenderTarget(feed);
      o.view(i, alarmed && i === live ? pulse : 0);
      renderer.render(scene, wing.rooms[i].camera);
    }
    if (due.length) o.view(null, 0);
    renderer.setRenderTarget(null);
    renderer.render(pass.scene, pass.camera);
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
  }

  return {
    feed,
    pass,
    materials: [material],
    textures: [],                                    // the feed is drawn into, there is nothing to upload
    get live() { return live; },
    show(room) {
      if (room === live) return;
      if (live >= 0 && startedAt !== null && !o.reducedMotion) switched = true;     // the static starts at the next draw
      live = room;
      drawnAt.fill(NEVER);
      U.uLive.value = room;
    },
    pick(room) {
      const next = room ?? -1;
      if (next === solo) return;
      if (startedAt !== null && !o.reducedMotion) switched = true;
      solo = next;
      drawnAt.fill(NEVER);                           // the feed is cut up another way now
      U.uSolo.value = next;
    },
    alarm(on) { alarmed = on; },
    resize(width, height, ratio) {
      if (!width || !height) return;
      feed.setSize(Math.round(width * ratio * FEED), Math.round(height * ratio * FEED));
      U.uTexel.value.set(1 / feed.width, 1 / feed.height);
      U.uLines.value = Math.round(height / 2.5);
      U.uAspect.value = width / height;
      for (const { camera } of wing.rooms) { camera.aspect = width / height; camera.updateProjectionMatrix(); }
      drawnAt.fill(NEVER);                           // resizing emptied the feed
    },
    draw,
    dispose() {
      material.dispose();
      pass.dispose();
      feed.dispose();
    },
  };
}
