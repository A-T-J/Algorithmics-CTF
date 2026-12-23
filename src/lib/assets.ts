/*
 * URLs for files in public/assets, with their content hash (?v=...) so they can be cached for a year
 * (next.config.ts: the hashes and the Cache-Control). Ask for every model and texture through asset().
 */

const VERSIONS: Record<string, string> = JSON.parse(process.env.ASSET_VERSIONS || "{}");

/** `/assets/...` with its content hash; a path that isn't there is returned as it is. */
export function asset(path: string) {
  const v = VERSIONS[path];
  return v ? `${path}?v=${v}` : path;
}

/** Every versioned file under a folder, e.g. "/assets/textures/". */
export const assetsIn = (dir: string) => Object.keys(VERSIONS).filter(p => p.startsWith(dir)).map(asset);

/** The Python runtime (scripts/copy-pyodide.mjs): what loadPyodide fetches, biggest last. */
export const PYODIDE_BASE = "/pyodide/314.0.8/";
export const PYODIDE_FILES = ["pyodide.mjs", "pyodide-lock.json", "pyodide.asm.mjs", "python_stdlib.zip", "pyodide.asm.wasm"].map(f => PYODIDE_BASE + f);
