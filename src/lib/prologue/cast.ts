import { avatarUrl, previewUrl, ROSTER, type Recruit } from "@/lib/crew/roster";

/** Who sits at each of the 19 other desks (world.ts's order: four columns from the left, front to back); "" is out today. */
const SEATS = [
  "Business_Male_04", "Female_Adult_14", "", "Male_Adult_08", "",
  "Male_Adult_10", "Female_Adult_08", "Male_Adult_16", "Female_Adult_01", "",
  "Female_Adult_03", "Male_Adult_06", "Female_Adult_12", "",
  "Male_Adult_02", "Female_Adult_02", "Business_Female_03", "Male_Adult_09", "",
];
/** they take the seat of whoever you play */
const SPARE = { woman: "Female_Adult_17", man: "Male_Adult_04" } as const;
const byId = (id: string) => ROSTER.find(r => r.id === id)!;

/** The body ADAM turns out to have, in the vault (game/adam.ts): somebody who is not in the film, and not you. */
export const adamFor = (me: string) => byId(me === "Business_Male_02" ? "Business_Male_06" : "Business_Male_02");

export interface Seat { who: Recruit; desk: number }

/** The first to go: next to the door. */
export const FIRST = 15;
/** the models of the film's people, to download ahead (lib/preload.ts): the two in close-ups are the sharp ones */
export const castUrls = () => SEATS.flatMap((id, desk) => (id ? [(desk === FIRST || desk === 5 ? avatarUrl : previewUrl)(id)] : []));
/** Two people beside your desk, who work with you in a team event: they stay. */
export const MATES = [14, 10];

export function casting(me: string) {
  const seats: Seat[] = SEATS.flatMap((id, desk) => {
    if (!id) return [];
    const who = byId(id);
    return [{ who: id === me ? byId(SPARE[who.gender]) : who, desk }];
  });
  // the name plates: whoever sits there, and people from the rest of the list at the empty desks
  const used = new Set([me, ...seats.map(s => s.who.id)]), rest = ROSTER.filter(r => !used.has(r.id));
  const staff = SEATS.map((_, desk): [string, string] => {
    const p = seats.find(s => s.desk === desk)?.who ?? rest.shift()!;
    return [p.name, p.role];
  });
  return { seats, staff };
}
