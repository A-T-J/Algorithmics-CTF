import * as THREE from "three";
import { precompile } from "@/lib/three/prepare";
import { FULLSCREEN_VERTEX, fullscreen } from "@/lib/three/renderer";

/*
 * The office's post chain, all full-screen passes:
 *   1. ao      — ambient occlusion at half resolution, from the depth buffer (Alchemy estimator).
 *                Contact shading is what makes things sit on each other; the scene has no other source of it.
 *   2. blur ×2 — depth-aware blur that removes the AO noise without bleeding across edges.
 *   3. final   — AO, depth of field, bloom from the colour mip chain, tone mapping, vignette, grain;
 *                then crossfades to his terminal on a curved CRT (uMix) at the end of the zoom.
 */

const DEPTH = /* glsl */`
  uniform sampler2D tDepth;
  uniform float uNear, uFar;
  // distance along the view axis (positive), from the depth buffer
  float viewZ(vec2 uv) {
    float d = textureLod(tDepth, uv, 0.0).r;
    return uNear * uFar / ((uFar - uNear) * d - uFar) * -1.0;
  }
`;

function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({ uniforms, vertexShader: FULLSCREEN_VERTEX, fragmentShader, depthTest: false, depthWrite: false });
}

export function createPost(hdr: THREE.Texture, depth: THREE.Texture, desk: THREE.Texture) {
  const half = (): THREE.WebGLRenderTarget =>
    new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const aoTarget = half(), blurTarget = half();
  const shared = { tDepth: { value: depth }, uNear: { value: 0.02 }, uFar: { value: 60 } };

  /* ---------- 1. ambient occlusion ---------- */
  const ao = pass(/* glsl */`
    varying vec2 vUv;
    ${DEPTH}
    uniform sampler2D tHdr;
    uniform vec4 uProj;                 // projection m00, m11, m02, m12 (the last two are the lens shift)
    uniform vec2 uTexel, uRes;          // full-res texel, half-res size
    uniform float uRadius, uBias, uStrength;
    const int N = 12;

    // view-space position from depth: undo the perspective divide along this pixel's ray
    vec3 viewPos(vec2 uv) {
      float d = viewZ(uv);
      return vec3(d * (uv * 2.0 - 1.0 + uProj.zw) / uProj.xy, -d);
    }

    void main() {
      vec3 P = viewPos(vUv);
      if (-P.z > uFar * 0.9) { gl_FragColor = vec4(1.0, -P.z, 0.0, 1.0); return; }
      // normal from the depth buffer: on each axis take the neighbour on the same surface
      vec3 r = viewPos(vUv + vec2(uTexel.x, 0.0)) - P, l = P - viewPos(vUv - vec2(uTexel.x, 0.0));
      vec3 t = viewPos(vUv + vec2(0.0, uTexel.y)) - P, b = P - viewPos(vUv - vec2(0.0, uTexel.y));
      vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));

      float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float scale = uProj.y * 0.5 * uRes.y / -P.z;                      // half-res pixels per metre, here
      float px = min(uRadius * scale, 48.0), R = px / scale;            // close up, 48 pixels are only a few cm: shade by those
      float occ = 0.0;
      for (int i = 0; i < N; i++) {
        float a = (float(i) + noise) / float(N);
        float ang = (a * 7.0 + noise) * 6.2831853;
        vec2 uv = vUv + vec2(cos(ang), sin(ang)) * sqrt(a) * px / uRes;
        vec3 v = viewPos(uv) - P;
        float vv = dot(v, v);
        occ += max(0.0, dot(v, n) + P.z * uBias) / (vv + 0.003) * max(0.0, 1.0 - vv / (R * R));
      }
      occ *= R / uRadius;                                               // the estimator grows as 1 / distance
      float a = max(0.0, 1.0 - uStrength * occ / float(N));
      // light sources take no occlusion, and what is right next to them is lit by them
      a = mix(a, 1.0, smoothstep(1.4, 2.6, dot(textureLod(tHdr, vUv, 1.0).rgb, vec3(0.2126, 0.7152, 0.0722))));
      gl_FragColor = vec4(a, -P.z, 0.0, 1.0);
    }
  `, {
    ...shared,
    tHdr: { value: hdr }, uProj: { value: new THREE.Vector4() }, uTexel: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() },
    uRadius: { value: 0.35 }, uBias: { value: 0.006 }, uStrength: { value: 1.6 },
  });

  /* ---------- 2. depth-aware blur, run horizontally then vertically ---------- */
  const blur = pass(/* glsl */`
    varying vec2 vUv;
    uniform sampler2D tAO;
    uniform vec2 uStep;
    void main() {
      vec2 c = texture(tAO, vUv).rg;
      float sum = 0.0, wsum = 0.0;
      for (int i = -4; i <= 4; i++) {
        vec2 s = textureLod(tAO, vUv + uStep * float(i), 0.0).rg;
        float w = exp(-float(i * i) / 18.0) * exp(-abs(s.g - c.g) / (0.02 + 0.03 * c.g) * 2.0);
        sum += s.r * w; wsum += w;
      }
      gl_FragColor = vec4(sum / wsum, c.g, 0.0, 1.0);
    }
  `, { tAO: { value: null }, uStep: { value: new THREE.Vector2() } });

  /* ---------- 3. final ---------- */
  const final = pass(/* glsl */`
    varying vec2 vUv;
    ${DEPTH}
    uniform sampler2D tHdr, tAO, tDesk;
    uniform vec2 uAORes;
    uniform float uTime, uMix, uFade, uAspect, uLines, uExposure;
    uniform float uFocus, uAperture, uAO;
    uniform vec3 uTint;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float rbox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

    // Khronos PBR Neutral: keeps the company's colours (and white paper) true, unlike ACES
    vec3 neutral(vec3 c) {
      const float start = 0.76, desat = 0.15;
      float x = min(c.r, min(c.g, c.b));
      c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
      float peak = max(c.r, max(c.g, c.b));
      if (peak < start) return c;
      float d = 1.0 - start, np = 1.0 - d * d / (peak + d - start);
      c *= np / peak;
      return mix(c, vec3(np), 1.0 - 1.0 / (desat * (peak - np) + 1.0));
    }
    vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

    // upsample the half-res AO, preferring texels at this pixel's depth (no halos at edges)
    float occlusion(float z) {
      vec2 p = vUv * uAORes - 0.5, f = fract(p), base = (floor(p) + 0.5) / uAORes;
      float sum = 0.0, wsum = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 o = vec2(i & 1, i >> 1);
        vec2 s = textureLod(tAO, base + o / uAORes, 0.0).rg;
        float w = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y) / (0.001 + abs(s.g - z));
        sum += s.r * w; wsum += w;
      }
      return sum / wsum;
    }

    vec3 office(vec2 uv) {
      float z = viewZ(uv);
      // depth of field: blur radius in pixels grows with distance from the focus plane. One sample
      // from a low mip shows its blocks, so out-of-focus pixels average four, one mip sharper.
      float coc = clamp(uAperture * abs(z - uFocus) / z, 0.0, 6.0);
      vec2 d = uv - 0.5;
      vec3 c;
      if (coc < 1.0) c = textureLod(tHdr, uv, 0.0).rgb;
      else {
        float lod = max(0.0, log2(coc) - 1.5);
        vec2 o = coc * 0.25 / uAORes;                  // half the blur radius, in uv (uAORes is half the frame)
        c = 0.25 * (textureLod(tHdr, uv + vec2(o.x, o.y * 0.4), lod).rgb + textureLod(tHdr, uv - vec2(o.x, o.y * 0.4), lod).rgb
                  + textureLod(tHdr, uv + vec2(-o.x * 0.4, o.y), lod).rgb + textureLod(tHdr, uv + vec2(o.x * 0.4, -o.y), lod).rgb);
      }
      c *= mix(1.0, occlusion(z), uAO);                // the AO pass already left light sources unoccluded
      vec3 b1 = textureLod(tHdr, uv, 3.0).rgb, b2 = textureLod(tHdr, uv, 5.0).rgb, b3 = textureLod(tHdr, uv, 6.5).rgb;
      c += max(b1 - 1.0, 0.0) * 0.12 + max(b2 - 0.8, 0.0) * 0.16 + max(b3 - 0.6, 0.0) * 0.12;
      c = srgb(neutral(c * uExposure));
      c *= 1.0 - 0.28 * pow(length(d * vec2(1.0, 0.8)) * 1.3, 2.6);
      c += (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.022;
      return c;
    }

    vec3 tube(vec2 vUv) {
      vec2 cc = vUv - 0.5;
      vec2 uv = vUv + cc * dot(cc, cc) * 0.07;
      float edge = rbox((uv - 0.5) * vec2(uAspect, 1.0), vec2(0.5 * uAspect, 0.5), 0.05);
      float glass = 1.0 - smoothstep(-0.002, 0.002, edge);
      float ly = uv.y * uLines, li = floor(ly), dy = fract(ly) - 0.5;
      vec2 su = vec2(uv.x + (hash(vec2(li, floor(uTime * 30.0))) - 0.5) * 0.0006, uv.y);
      float l = textureLod(tDesk, su, 0.0).r;
      float halo = textureLod(tDesk, su, 3.0).r * 0.26;
      l += (hash(vec2(floor(uv.x * uLines * uAspect), li) + fract(uTime * 7.31) * 113.0) - 0.5) * 0.05;
      l = max(l, 0.0);
      float w = mix(0.2, 0.52, clamp(l, 0.0, 1.0));
      float I = l * exp(-(dy * dy) / (2.0 * w * w)) * 1.3 + halo;
      I *= 0.95 + 0.05 * sin((uv.y - uTime * 0.12) * 6.2831);
      vec3 c = uTint * I;
      c = mix(c, vec3(I), smoothstep(0.85, 1.9, I) * 0.5);
      c += uTint * 0.016;
      c *= mix(0.5, 1.0, smoothstep(0.82, 0.28, length(cc * vec2(1.0, 0.92))));
      c *= smoothstep(0.0, 0.04, -edge) * 0.35 + 0.65;
      c += vec3(0.035) * smoothstep(0.45, 0.0, length((vUv - vec2(0.8, 0.86)) * vec2(1.0, 1.8)));
      return c * glass;
    }

    void main() {
      vec3 c = uMix < 1.0 ? office(vUv) : vec3(0.0);
      if (uMix > 0.0) c = mix(c, tube(vUv), uMix);
      gl_FragColor = vec4(c * (1.0 - uFade), 1.0);
    }
  `, {
    ...shared,
    tHdr: { value: hdr }, tAO: { value: aoTarget.texture }, tDesk: { value: desk },
    uAORes: { value: new THREE.Vector2() },
    uTime: { value: 0 }, uMix: { value: 0 }, uFade: { value: 1 }, uAspect: { value: 2 }, uLines: { value: 300 },
    uExposure: { value: 1 }, uFocus: { value: 3.3 }, uAperture: { value: 3 }, uAO: { value: 1 },
    uTint: { value: new THREE.Vector3(0.43, 1, 0.56) },
  });

  const quad = fullscreen(final);
  const mesh = quad.scene.children[0] as THREE.Mesh;
  const draw = (renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
    mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quad.scene, quad.camera);
  };

  return {
    uniforms: final.uniforms,
    aoUniforms: ao.uniforms,

    setSize(w: number, h: number) {
      const hw = Math.max(1, Math.round(w / 2)), hh = Math.max(1, Math.round(h / 2));
      aoTarget.setSize(hw, hh);
      blurTarget.setSize(hw, hh);
      ao.uniforms.uTexel.value.set(1 / w, 1 / h);
      ao.uniforms.uRes.value.set(hw, hh);
      final.uniforms.uAORes.value.set(hw, hh);
    },

    setCamera(camera: THREE.PerspectiveCamera) {
      const e = camera.projectionMatrix.elements;
      ao.uniforms.uProj.value.set(e[0], e[5], e[8], e[9]);
      shared.uNear.value = camera.near;
      shared.uFar.value = camera.far;
    },

    /** compile the three passes without blocking, each for the target it draws into (see prepare.ts) */
    compile(renderer: THREE.WebGLRenderer) {
      const jobs = ([[ao, aoTarget], [blur, blurTarget], [final, null]] as const).map(([m, target]) => {
        mesh.material = m;
        return precompile(renderer, quad.scene, quad.camera, target);
      });
      return Promise.all(jobs);
    },

    /** AO + blur (skipped once his terminal covers the screen), then the final picture to the canvas */
    render(renderer: THREE.WebGLRenderer, withAO: boolean, time?: (name: string) => void) {
      if (withAO) {
        time?.("ao");
        draw(renderer, ao, aoTarget);
        time?.("blur");
        blur.uniforms.tAO.value = aoTarget.texture;
        blur.uniforms.uStep.value.set(1 / aoTarget.width, 0);
        draw(renderer, blur, blurTarget);
        blur.uniforms.tAO.value = blurTarget.texture;
        blur.uniforms.uStep.value.set(0, 1 / aoTarget.height);
        draw(renderer, blur, aoTarget);                  // the blurred result ends up back in aoTarget, which final reads
      }
      time?.("final");
      draw(renderer, final, null);
    },

    dispose() {
      for (const m of [ao, blur, final]) m.dispose();
      aoTarget.dispose();
      blurTarget.dispose();
      quad.dispose();
    },
  };
}
