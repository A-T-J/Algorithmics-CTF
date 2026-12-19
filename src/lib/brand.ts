/* Artificialslop's logo, a four-colour aperture. Drawn as SVG in the UI and on canvas in 3D. */

/** One vane, centred on the origin in a 200 x 200 box. The logo is four of them, 90° apart. */
export const VANE = "M -73.87 35.6 A 74 74 0 0 1 23.1 -30.3 A 70 70 0 0 0 -42.8 -69.94 A 82 82 0 0 0 -73.87 35.6 Z";

/** Gradient stops (0, 55 %, 100 %) per vane: red, green, yellow, blue. */
export const VANES = [
  ["#c91c2b", "#ef2e3e", "#ff5a5f"],
  ["#008a42", "#0fb95e", "#3ae07f"],
  ["#ea8f00", "#ffbc0a", "#ffe14d"],
  ["#0047b8", "#0080eb", "#33b5ff"],
];

/** Both gradients run across a vane along these lines. */
export const FILL_LINE = [-75, 20, 15, -55] as const;
export const SHEEN_LINE = [-74, 36, 20, -45] as const;
export const SHEEN = [0.05, 0.16, 0.3];
