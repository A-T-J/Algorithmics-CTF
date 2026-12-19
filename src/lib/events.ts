// Events and teams. There is no backend yet, so every event code is accepted.
// Codes that start with S1 or L2 return example details so the sign-in screen can show them.

export interface EventInfo {
  code: string;
  /** "Senior 1" or "Level 2"; unknown until the backend exists */
  group?: string;
  /** true when students play in teams */
  teams: boolean;
  /** shown to the student, e.g. "solo" or "teams of 3" */
  mode?: string;
  /** shown to the student, e.g. "open until Sat 20 Dec, 18:00" */
  until?: string;
}

export function lookupEvent(code: string): EventInfo {
  const c = code.trim().toUpperCase();
  if (c.startsWith("L2")) return { code: c, group: "Level 2", teams: true, mode: "teams of 3", until: "open until Sun 21 Dec, 12:00" };
  if (c.startsWith("S1")) return { code: c, group: "Senior 1", teams: false, mode: "solo", until: "open until Sat 20 Dec, 18:00" };
  return { code: c, teams: false };
}

const EXAMPLE_TEAMS: Record<string, string[]> = { "loop legends": ["omar", "lina"] };

/** Who is already in this team, or null if the team is new. */
export function teamMembers(team: string): string[] | null {
  return EXAMPLE_TEAMS[team.trim().toLowerCase()] ?? null;
}

export function describeEvent(e: EventInfo): string {
  return [e.group, e.mode, e.until].filter(Boolean).join(" · ");
}
