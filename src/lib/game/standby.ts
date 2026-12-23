import { createParking } from "@/lib/standby";
import { createMonitor, type MonitorHandle } from "./monitor";

/*
 * The CTF's security monitor, built on /crew in the background (after the office), so the cameras
 * are ready the moment the CTF mounts on /play. Import this module with import(): it brings three.js.
 */

const parking = createParking<MonitorHandle>();
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** /crew: build the monitor in a hidden layer, paused. Resolves when it is built and compiled. */
export function prepareMonitor(): Promise<void> {
  return parking.park(async host => {
    const m = createMonitor(host, { reducedMotion: reducedMotion(), parked: true });
    m.setActive(false);
    return m;
  }).then(m => m.built);
}

/** /crew is closing: the monitor waits a while for /play, then goes. */
export const releaseMonitor = () => parking.release();

/** The cameras in `host`: the monitor built on /crew if there is one, else a new one. */
export async function openMonitor(host: HTMLElement): Promise<MonitorHandle> {
  const lot = parking.take();
  if (lot) {
    let m: MonitorHandle | null = null;
    try {
      m = await lot.view;
      m.adopt(host);
      await m.built;
      return m;
    } catch {
      m?.dispose();                                 // it failed to build: make one here instead
    } finally {
      lot.done();
    }
  }
  return createMonitor(host, { reducedMotion: reducedMotion() });
}
