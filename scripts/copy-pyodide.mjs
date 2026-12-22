// Copies the Pyodide runtime from node_modules into public/pyodide/<version>/ so the
// worker can load it from our own origin (no CDN). Run: node scripts/copy-pyodide.mjs
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "pyodide");
const { version } = JSON.parse(readFileSync(join(src, "package.json"), "utf8"));
const dest = join(root, "public", "pyodide", version);

// what loadPyodide({ indexURL }) fetches, plus the licence
const FILES = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];
const OPTIONAL = ["LICENSE", "pyodide.mjs.map"];

mkdirSync(dest, { recursive: true });
for (const f of FILES) {
  if (!existsSync(join(src, f))) throw new Error(`node_modules/pyodide/${f} is missing`);
  copyFileSync(join(src, f), join(dest, f));
}
for (const f of OPTIONAL) if (existsSync(join(src, f))) copyFileSync(join(src, f), join(dest, f));
if (!existsSync(join(src, "LICENSE"))) {
  // the npm package ships no LICENSE file; record the licence from package.json
  const { license, homepage } = JSON.parse(readFileSync(join(src, "package.json"), "utf8"));
  writeFileSync(join(dest, "LICENSE"), `Pyodide ${version}\nLicense: ${license} (https://mozilla.org/MPL/2.0/)\nSource: ${homepage}\n`);
}
console.log(`pyodide ${version} -> public/pyodide/${version}/`);
