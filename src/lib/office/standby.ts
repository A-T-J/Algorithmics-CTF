import { createParking } from "@/lib/standby";
import { createOffice, type OfficeHandle, type OfficeOptions } from "./engine";
import { loadOfficeFonts, officeFonts } from "./fonts";
import type { Crew } from "./player";

/*
 * The office, built in the background on the way to /play (home, join, crew: components/useStandby.ts),
 * so /play opens on a finished room: built, every shader compiled, your avatar loaded. It builds parked
 * (engine.ts: small slices, nothing drawn, no input) in a hidden layer (lib/standby.ts); /play moves it
 * onto the page.
 * Import this module with import(): it brings three.js.
 */

const parking = createParking<OfficeHandle>();
const DEV = process.env.NODE_ENV !== "production";
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Start building the office in the background (once). Resolves when it is built and compiled. */
export function prepareOffice(): Promise<void> {
  return parking.park(async host => {
    const fonts = officeFonts();
    await loadOfficeFonts(fonts);
    return createOffice(host, { fonts, reducedMotion: reducedMotion(), explore: true, interact: true, crew: null, fly: DEV, parked: true });
  }).then(o => o.built);
}

/** /crew: you logged in as them, so their avatar loads into the waiting office now, not on /play. */
export function prepareCrew(crew: Crew) {
  parking.parked?.then(o => o.setCrew(crew), () => {});
}

/** The page that wanted it is closing: the office waits a while for the next one, then goes. */
export const releaseOffice = () => parking.release();

/** What the page brings: its callbacks and overlay. */
export type PageOptions = Pick<OfficeOptions, "overlay" | "onPrompt" | "onSeat" | "onScreen" | "onReady" | "paintPage" | "pageReady">;

/**
 * /play: the office in `host`, walking as `crew`. The waiting one if there is one (it takes the page's
 * options and starts), else a new one, built on the spot.
 */
export async function openOffice(host: HTMLElement, crew: Crew, page: PageOptions): Promise<OfficeHandle> {
  const lot = parking.take();
  if (lot) {
    let office: OfficeHandle | null = null;
    try {
      office = await lot.view;
      if (office.lost) throw new Error("the GPU was reset while it waited");
      office.adopt(host, { ...page, crew });        // still building: it carries on at full speed; setCrew skips who it has
      await office.built;
      return office;
    } catch {
      office?.dispose();                            // it failed: make one here instead
    } finally {
      lot.done();
    }
  }
  const fonts = officeFonts();
  await loadOfficeFonts(fonts);
  return createOffice(host, { fonts, reducedMotion: reducedMotion(), explore: true, interact: true, crew, fly: DEV, ...page });
}
