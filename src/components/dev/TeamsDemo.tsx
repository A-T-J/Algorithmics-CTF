"use client";

import { useState } from "react";
import KeyBar from "@/components/crt/KeyBar";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import TeamPicker from "@/components/home/TeamPicker";
import { TEAM_MAX, sameName, type TeamInfo } from "@/lib/events";

/* made-up teams, to see the picker at every size. They exist only on this page */
const NAMES = [
  "loop legends", "debug squad", "null pointers", "byte me", "syntax terrors", "the if statements", "stack smashers",
  "infinite loopers", "off by one", "print hello", "segfault", "lazy evaluators", "the tuples", "git pushers",
];
const PEOPLE = ["omar", "lina", "maya", "sam", "nora", "yassine", "salma", "adam", "hiba", "reda", "ines", "anas", "rim", "ziad", "aya", "youssef"];

/** `count` teams of mixed sizes, the same ones every time */
const makeTeams = (count: number): TeamInfo[] =>
  Array.from({ length: count }, (_, i) => ({
    name: i < NAMES.length ? NAMES[i] : `${NAMES[i % NAMES.length].slice(0, 14)} ${Math.floor(i / NAMES.length) + 1}`,
    players: Array.from({ length: [2, 3, TEAM_MAX, 1, 5, 4][i % 6] }, (_, k) => {
      const n = i * 7 + k;
      return n < PEOPLE.length ? PEOPLE[n] : `${PEOPLE[n % PEOPLE.length]}${Math.floor(n / PEOPLE.length) + 1}`;
    }),
  }));

const SIZES = [0, 3, 12, 40];

/** /dev/teams: the team step of /join with made-up teams. Nothing is saved. */
export default function TeamsDemo() {
  const [size, setSize] = useState(1);                     // an index into SIZES
  const [teams, setTeams] = useState(() => makeTeams(SIZES[1]));
  const [round, setRound] = useState(0);                   // a new one starts the picker over

  function reset(to: number) {
    setSize(to);
    setTeams(makeTeams(SIZES[to]));
    setRound(r => r + 1);
  }
  const next = () => reset((size + 1) % SIZES.length);

  return (
    <Screen>
      <TitleBar>dev   team picker</TitleBar>
      <div className="grid min-h-0 grid-rows-[1fr_auto_auto] gap-3.5">
        <TeamPicker
          key={round}
          teams={teams}
          me="yasmine"
          onJoin={async name => {
            const found = teams.find(t => sameName(t.name, name));
            if (!found) setTeams([...teams, { name, players: ["yasmine"] }]);
            else setTeams(teams.map(t => (t === found ? { ...t, players: [...t.players, "yasmine"] } : t)));
            return { team: found?.name ?? name };
          }}
          onDone={() => reset(size)}
          onBack={() => reset(size)}
        />
        <KeyBar keys={[{ key: "F2", label: `Made-up teams: ${SIZES[size]} (change)`, onPress: next }]} />
      </div>
    </Screen>
  );
}
