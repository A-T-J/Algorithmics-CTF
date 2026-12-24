/// <reference lib="webworker" />
import { paintCity } from "./city";

/* Paints the city outside the windows off the page's thread (walls.ts, cityPixels). One picture, then done. */
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<number>) => {
  const pixels = paintCity(e.data);
  scope.postMessage(pixels, [pixels.buffer]);
};
