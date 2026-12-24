import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { NextConfig } from "next";

/**
 * A short content hash for every file under public/assets, inlined into the bundle as
 * process.env.ASSET_VERSIONS. lib/assets.ts appends it to each URL (?v=hash), so the files can be
 * cached for a year: a changed model or texture gets a new URL. Hashed on every config load (~0.2 s).
 */
function assetVersions() {
  const root = join(process.cwd(), "public");
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (!/\.(md|txt)$/i.test(e.name)) out["/" + relative(root, p).split(sep).join("/")] = createHash("sha1").update(readFileSync(p)).digest("hex").slice(0, 10);
    }
  };
  walk(join(root, "assets"));
  return out;
}

const YEAR = "public, max-age=31536000, immutable";

/**
 * Cross-origin isolation, so the page can share the byte that stops a running Python program
 * (lib/heist/runner.ts). "credentialless": images from other sites need no extra header.
 */
const ISOLATE = {
  source: "/:path*",
  headers: [
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
  ],
};

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  env: {
    ASSET_VERSIONS: JSON.stringify(assetVersions()),
  },
  async headers() {
    // in development files change under the same URL, so only production caches hard
    if (process.env.NODE_ENV !== "production") return [ISOLATE];
    return [
      ISOLATE,
      // models and textures asked for through asset(), with their content hash
      { source: "/assets/:path*", has: [{ type: "query", key: "v" }], headers: [{ key: "Cache-Control", value: YEAR }] },
      // the Python runtime lives in a folder named after its version (scripts/copy-pyodide.mjs)
      { source: "/pyodide/:version/:file*", headers: [{ key: "Cache-Control", value: YEAR }] },
      // the service worker is checked for updates on every visit
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
