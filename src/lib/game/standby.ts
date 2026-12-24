import { createParking } from "@/lib/standby";
import { createMonitor, type MonitorHandle } from "./monitor";

/*
 * The CTF's security monitor, built in the background on the way to /play (after the office), so the cameras
 * are ready the moment the CTF mounts on /play. Import this module with import(): it brings three.js.
 */

const parking = createParking<MonitorHandle>();
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Build the monitor in a hidden layer, paused. Resolves when it is built and compiled. */
export function prepareMonitor(): Promise<void> {
  return parking.park(async host => {
    const m = createMonitor(host, { reducedMotion: reducedMotion(), parked: true });
    m.setActive(false);
    return m;
  }).then(m => m.built);
}

/** The page that wanted it is closing: the monitor waits a while for the next one, then goes. */
export const releaseMonitor = () => parking.release();

/** The monitor is built (or being built) and waiting. */
export const monitorWaiting = () => !!parking.parked;

/** The cameras in `host`: the monitor built ahead of time if there is one, else a new one. */
export async function openMonitor(host: HTMLElement): Promise<MonitorHandle> {
  const lot = parking.take();
  if (lot) {
    let m: MonitorHandle | null = null;
    try {
      m = await lot.view;
      if (m.lost) throw new Error("the GPU was reset while it waited");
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
