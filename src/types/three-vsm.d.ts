// three's variance shadow map blur shaders (WebGLShadowMap.js), used by lib/three/prepare.ts to compile
// the same program ahead of time; @types/three doesn't describe files under three/src.
declare module "three/src/renderers/shaders/ShaderLib/vsm.glsl.js" {
  export const vertex: string;
  export const fragment: string;
}
