import { casting } from "@/lib/prologue/cast";
import { createStory, type Story, type StoryPage } from "@/lib/prologue/story";
import { createParking } from "@/lib/standby";
import { loadPlayer } from "@/lib/storage";
import { createOffice, type OfficeHandle, type OfficeOptions } from "./engine";
import { loadOfficeFonts, officeFonts } from "./fonts";
import type { Crew } from "./player";

/*
 * The office, built in the background on the way to /play (home, join, crew: components/useStandby.ts),
 * so /play opens on a finished room: built, every shader compiled, your avatar and the people of the prologue
 * (lib/prologue) in it. It builds parked (engine.ts: small slices, nothing drawn, no input) in a hidden layer
 * (lib/standby.ts); /play moves it onto the page. It is the only office there is: the film plays in it, and
 * when that is over you walk around in it.
 * Import this module with import(): it brings three.js.
 */

/** The office and the story in it. */
export interface Place {
  office: OfficeHandle;
  /** null until the office is built */
  story(): Story | null;
  /** what the story reads when it starts */
  page: StoryPage;
  dispose(): void;
}

const parking = createParking<Place>();
const DEV = process.env.NODE_ENV !== "production";
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `crew` null: not picked yet. The desks are given out as if it was who they played last, until prepareCrew. */
async function build(host: HTMLElement, crew: Crew | null, page: StoryPage, options: Partial<OfficeOptions>): Promise<Place> {
  const fonts = officeFonts();
  await loadOfficeFonts(fonts);
  const guess = crew?.id ?? loadPlayer()?.character ?? "", { staff } = casting(guess);
  let story: Story | null = null;
  const office = createOffice(host, {
    fonts, reducedMotion: reducedMotion(), explore: true, interact: true, crew, fly: DEV, ...options,
    story: { staff, play: (stage, me) => (story = createStory(stage, me ?? guess, staff, page)).story },
  });
  return { office, page, story: () => story, dispose: () => office.dispose() };
}

/** Start building the office in the background (once). Resolves when it is built and compiled, with everyone in it. */
export async function prepareOffice(): Promise<void> {
  const p = await parking.park(host => build(host, null, { from: "happy", team: false }, { parked: true }));
  await p.office.built;
  await p.story()?.story.ready;
}

/** /crew: you logged in as them, so their avatar loads into the waiting office now, not on /play. */
export function prepareCrew(crew: Crew) {
  parking.parked?.then(p => p.office.setCrew(crew), () => {});
}

/** The page that wanted it is closing: the office waits a while for the next one, then goes. */
export const releaseOffice = () => parking.release();

/** What the page brings: its callbacks and overlay. */
export type PageOptions = Pick<OfficeOptions, "overlay" | "onPrompt" | "onLock" | "onCooler" | "onSeat" | "onScreen" | "onRise" | "onReady" | "paintPage" | "pageReady">;

/**
 * /play: the office in `host`, walking as `crew`, the story from `page.from`. The waiting one if there is one
 * (it takes the page's options and starts), else a new one, built on the spot.
 */
export async function openOffice(host: HTMLElement, crew: Crew, options: PageOptions, page: StoryPage): Promise<Place> {
  const lot = parking.take();
  if (lot) {
    let place: Place | null = null;
    try {
      place = await lot.view;
      if (place.office.lost) throw new Error("the GPU was reset while it waited");
      Object.assign(place.page, page);
      place.office.adopt(host, { ...options, crew });   // still building: it carries on at full speed; setCrew skips who it has
      await place.office.built;
      return place;
    } catch {
      place?.dispose();                             // it failed: make one here instead
    } finally {
      lot.done();
    }
  }
  return build(host, crew, page, options);
}
