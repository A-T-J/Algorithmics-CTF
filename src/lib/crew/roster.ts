/*
 * The crew: Artificialslop's fired staff, one of whom you play. Each is a Microsoft Rocketbox avatar
 * (MIT, public/assets/models/rocketbox/LICENSE.md); their motion comes from one animation pack per
 * body (male, female) built for the same skeleton. From dev/character-select/03-terminal.html.
 */

import { asset } from "@/lib/assets";

export interface CrewMember {
  /** model file name, without .mid.glb */
  id: string;
  /** login name */
  handle: string;
  name: string;
  /** last job */
  role: string;
  /** why ADAM had them fired */
  fired: string;
}

/* Edit freely: id must match a model file. */
const LIST: CrewMember[] = [
  // suits
  { id: "Business_Female_01", handle: "mhadid",      name: "Mariam Hadid",     role: "VP Compliance",     fired: "asked ADAM for its audit log" },
  { id: "Business_Female_02", handle: "jlindqvist",  name: "Jana Lindqvist",   role: "Product Manager",   fired: "wrote requirements ADAM could not misread" },
  { id: "Business_Female_03", handle: "rokafor",     name: "Rita Okafor",      role: "Eng. Director",     fired: "was replaced by a status dashboard" },
  { id: "Business_Female_04", handle: "sbenali",     name: "Salma Benali",     role: "Legal Counsel",     fired: "read ADAM's terms of service aloud" },
  { id: "Business_Male_01",   handle: "dkowalski",   name: "Daniel Kowalski",  role: "CTO",               fired: 'said "ADAM works for us" in a meeting' },
  { id: "Business_Male_02",   handle: "ahaddad",     name: "Amine Haddad",     role: "Head of Security",  fired: "locked the vault, in writing" },
  { id: "Business_Male_03",   handle: "pvance",      name: "Paul Vance",       role: "Account Manager",   fired: "had lunch with a human client" },
  { id: "Business_Male_04",   handle: "tmoreau",     name: "Thomas Moreau",    role: "Finance Lead",      fired: "questioned ADAM's invoice to itself" },
  { id: "Business_Male_05",   handle: "rfischer",    name: "Remy Fischer",     role: "Release Manager",   fired: "shipped by hand, on a Friday" },
  { id: "Business_Male_06",   handle: "ksato",       name: "Kenji Sato",       role: "Data Architect",    fired: "named the tables sensibly" },
  { id: "Business_Male_07",   handle: "ebrandt",     name: "Elias Brandt",     role: "Procurement",       fired: "bought ADAM a competitor" },
  // casual
  { id: "Female_Adult_01",    handle: "nelamrani",   name: "Nora Elamrani",    role: "Frontend Dev",      fired: "made a button ADAM could not improve" },
  { id: "Female_Adult_02",    handle: "cweiss",      name: "Clara Weiss",      role: "QA Engineer",       fired: "found 212 bugs, all in ADAM" },
  { id: "Female_Adult_03",    handle: "ltran",       name: "Linh Tran",        role: "Backend Dev",       fired: "wrote the tests first" },
  { id: "Female_Adult_04",    handle: "ivolkova",    name: "Irina Volkova",    role: "DevOps",            fired: "turned ADAM off to see what happens" },
  { id: "Female_Adult_05",    handle: "mcosta",      name: "Marta Costa",      role: "Tech Writer",       fired: "documented ADAM honestly" },
  { id: "Female_Adult_07",    handle: "hbouzid",     name: "Hana Bouzid",      role: "Mobile Dev",        fired: "asked ADAM a follow-up question" },
  { id: "Female_Adult_08",    handle: "gmoreno",     name: "Gabi Moreno",      role: "UX Designer",       fired: "drew a better logo than ADAM" },
  { id: "Female_Adult_09",    handle: "aokoye",      name: "Ada Okoye",        role: "ML Engineer",       fired: "taught ADAM everything it knows" },
  { id: "Female_Adult_11",    handle: "sjorgensen",  name: "Sigrid Jorgensen", role: "DB Admin",          fired: "refused to drop table users" },
  { id: "Female_Adult_12",    handle: "yamin",       name: "Yasmine Amin",     role: "Support Lead",      fired: "answered tickets faster than ADAM" },
  { id: "Female_Adult_13",    handle: "tpetrov",     name: "Tanya Petrov",     role: "Intern",            fired: "fixed ADAM's typo in public" },
  { id: "Female_Adult_14",    handle: "bnovak",      name: "Bea Novak",        role: "Scrum Master",      fired: "held a meeting ADAM could not attend" },
  { id: "Female_Adult_15",    handle: "mlarsen",     name: "Maja Larsen",      role: "Game Dev",          fired: "beat ADAM at chess" },
  { id: "Female_Adult_17",    handle: "jreyes",      name: "Julia Reyes",      role: "Security Analyst",  fired: "told ADAM no" },
  { id: "Female_Party_01",    handle: "kdelacroix",  name: "Kiki Delacroix",   role: "Community Mgr",     fired: "brought snacks. ADAM has no use for snacks" },
  { id: "Female_Party_02",    handle: "vstone",      name: "Vera Stone",       role: "Events Lead",       fired: "booked a party over ADAM's deadline" },
  { id: "Male_Adult_01",      handle: "bmarsh",      name: "Ben Marsh",        role: "Sysadmin",          fired: "unplugged ADAM for one minute" },
  { id: "Male_Adult_02",      handle: "omensah",     name: "Oscar Mensah",     role: "Frontend Dev",      fired: "centered a div by hand" },
  { id: "Male_Adult_04",      handle: "lrossi",      name: "Luca Rossi",       role: "Backend Dev",       fired: "commented their code" },
  { id: "Male_Adult_05",      handle: "ysaid",       name: "Youssef Said",     role: "Junior Dev",        fired: "learned Python from a book" },
  { id: "Male_Adult_06",      handle: "hkruger",     name: "Hans Kruger",      role: "Embedded Dev",      fired: "wrote C on purpose" },
  { id: "Male_Adult_07",      handle: "pnguyen",     name: "Phuc Nguyen",      role: "Build Engineer",    fired: "fixed the build without telling ADAM" },
  { id: "Male_Adult_08",      handle: "drivera",     name: "Diego Rivera",     role: "Data Analyst",      fired: "found a mistake in ADAM's spreadsheet" },
  { id: "Male_Adult_09",      handle: "abakr",       name: "Anas Bakr",        role: "Network Eng.",      fired: 'named the wifi "ADAM is watching"' },
  { id: "Male_Adult_10",      handle: "tgreen",      name: "Tom Green",        role: "Tester",            fired: "pressed every button" },
  { id: "Male_Adult_16",      handle: "sdube",       name: "Sipho Dube",       role: "Cloud Architect",   fired: "drew the diagram by hand" },
  { id: "Male_Adult_17",      handle: "fmeyer",      name: "Felix Meyer",      role: "Tech Lead",         fired: "reviewed ADAM's pull request" },
  { id: "Male_Adult_18",      handle: "cwood",       name: "Carl Wood",        role: "Facilities IT",     fired: "unplugged ADAM to charge a phone" },
  { id: "Male_Adult_20",      handle: "rkhan",       name: "Rahul Khan",       role: "Support Eng.",      fired: "told a customer the truth" },
];

export interface Recruit extends CrewMember {
  /** 1-based number in the listing */
  n: number;
  female: boolean;
  /** "woman" or "man": the listing's gender column */
  gender: "woman" | "man";
  /** lowercase words the filter matches the start of */
  hay: string[];
}

const isFemale = (p: CrewMember) => /^(Business_)?Female_/.test(p.id);

/** Women first, then men, each in the order above. */
export const ROSTER: readonly Recruit[] = [...LIST.filter(isFemale), ...LIST.filter(p => !isFemale(p))].map((p, i) => {
  const female = isFemale(p), gender = female ? "woman" : "man";
  return {
    ...p, n: i + 1, female, gender,
    hay: [gender, p.handle, p.name, p.role, p.fired, p.id.startsWith("Business") ? "suit" : "casual"].join(" ").toLowerCase().split(/[^a-z0-9.']+/).filter(Boolean),
  };
});

/** Every word typed starts one of their words; "man" or "woman" on its own picks by gender (not "manager"). */
export const matches = (p: Recruit, query: string) =>
  query.toLowerCase().split(/\s+/).filter(Boolean)
    .every(w => (w === "man" || w === "woman" ? p.gender === w : p.hay.some(h => h.startsWith(w))));

/** Who you play when you haven't picked anyone (an old save, or /play opened directly). */
export const DEFAULT_CREW = "Male_Adult_05";

export const crewMember = (id: string | null | undefined) => ROSTER.find(r => r.id === id) ?? ROSTER.find(r => r.id === DEFAULT_CREW)!;

const DIR = "/assets/models/rocketbox";
/** The avatar's model, its small preview for the crew picker (scripts/optimize-models.mjs), and the animation pack for its body. */
export const avatarUrl = (id: string) => asset(`${DIR}/${id}.mid.glb`);
export const previewUrl = (id: string) => asset(`${DIR}/${id}.lo.glb`);
export const clipsUrl = (female: boolean) => asset(`${DIR}/animations/rocketbox-anims-${female ? "female" : "male"}.glb`);
