import * as THREE from "three";
import { asset } from "@/lib/assets";

/** Baked by scripts/bake-textures.mjs into public/assets/textures. */
export type SurfaceName = "carpet" | "fabric" | "ceiling" | "wall" | "tiles" | "brushed";

export interface Surface { map: THREE.Texture; normalMap: THREE.Texture }

/**
 * Loads colour + normal map pairs. `repeat` is how many times the texture tiles across the
 * surface; each repeat is loaded once and shared. Progress goes through `manager`.
 */
export function createSurfaces(renderer: THREE.WebGLRenderer, manager: THREE.LoadingManager) {
  const loader = new THREE.TextureLoader(manager);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const cache = new Map<string, THREE.Texture>();

  function texture(file: string, color: boolean, rx: number, ry: number) {
    const key = `${file}@${rx.toFixed(3)}x${ry.toFixed(3)}`;
    let t = cache.get(key);
    if (!t) {
      t = loader.load(asset(`/assets/textures/${file}`));
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = anisotropy;
      t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      cache.set(key, t);
    }
    return t;
  }

  return {
    /** One picture that isn't tiled: a file under public/assets/textures. */
    picture(file: string) {
      const t = texture(file, true, 1, 1);
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    },
    get(name: SurfaceName, rx = 1, ry = rx): Surface {
      return { map: texture(`${name}.png`, true, rx, ry), normalMap: texture(`${name}_n.png`, false, rx, ry) };
    },
    dispose() {
      for (const t of cache.values()) t.dispose();
      cache.clear();
    },
  };
}

export type Surfaces = ReturnType<typeof createSurfaces>;
