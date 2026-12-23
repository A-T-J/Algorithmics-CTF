import type { OfficeFonts } from "./textures";

/** The CSS font families (next/font, app/layout.tsx) the office paints into its textures. */
export function officeFonts(): OfficeFonts {
  const css = getComputedStyle(document.documentElement);
  const family = (name: string) => css.getPropertyValue(name).trim() || "monospace";
  return { sans: family("--font-inter"), mono: family("--font-vt323"), marker: family("--font-marker"), hand: family("--font-hand") };
}

/** Text is painted into textures, so these fonts must be in before the office is built. */
export function loadOfficeFonts(f: OfficeFonts) {
  return Promise.all([`800 40px ${f.sans}`, `40px ${f.marker}`, `40px ${f.hand}`, `30px ${f.mono}`].map(s => document.fonts.load(s).catch(() => [])));
}
