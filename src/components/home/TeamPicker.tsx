"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import KeyBar from "@/components/crt/KeyBar";
import { TEAM_MAX, TEAM_NAME, sameName, teamName, type TeamInfo } from "@/lib/events";
import s from "./TeamPicker.module.css";

/** the "new team" card's key; a team's name has 2 characters or more, so it can't be one */
const NEW = "";
/** how long you see yourself sit down before the next screen */
const SEATED_MS = 900;

/* pixel art, 10 x 12: an empty chair, or a person in it, with one of a few hats so a team doesn't look like copies */
const CHAIR = "M3 3h4v1h1v4H2V4h1z M1 8h8v1H1z M2 9h1v3H2z M7 9h1v3H7z";
const PERSON = "M3 2h4v1h1v3H7v1H3V6H2V3h1z M2 8h6v1h1v3H1V9h1z M3 4h1v1H3z M6 4h1v1H6z";   // the last two are holes: eyes
const HATS = [
  "",
  "M3 1h4v1H3z M7 2h2v1H7z",                             // cap
  "M3 1h4v1H3z M1 3h1v3H1z M8 3h1v3H8z",                 // headphones
  "M5 1h1v1H5z M6 0h1v1H6z",                             // antenna
  "M4 0h2v1H4z M3 1h4v1H3z",                             // beanie
  "M3 1h1v1H3z M5 0h1v2H5z M7 1h1v1H7z",                 // spikes
];
/** the same name always wears the same hat */
const hat = (name: string) => HATS[Array.from(name.toLowerCase()).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % HATS.length];

/**
 * The team step of /join: every team is a card with a seat for each player. Typing finds a team by its name or by
 * who is in it, and names a new one. Arrows pick a card, and you already sit in its next free seat; Enter joins.
 * The mouse works as on the crew screen: a click picks, a second click joins.
 */
export default function TeamPicker({ teams: known, loading = false, trouble = null, me, onJoin, onDone, onBack }: {
  /** every team of the event, in the order they were started */
  teams: readonly TeamInfo[];
  /** the list hasn't arrived yet */
  loading?: boolean;
  /** why the list can't be refreshed */
  trouble?: string | null;
  /** the student's name */
  me: string;
  /** puts them in the team, a new one if the name is new */
  onJoin: (team: string) => Promise<{ team: string } | { problem: string }>;
  /** after they are seen sitting down */
  onDone: () => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);      // the card being joined, until the answer comes
  const [joined, setJoined] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const alive = useRef(true);
  const id = useId();

  const typed = teamName(query);
  const needle = typed.toLowerCase();
  const isMe = (p: string) => sameName(p, me);
  // right after joining, the list may not know yet: show it as it now is
  const teams = joined === null ? known : known.some(t => sameName(t.name, joined))
    ? known.map(t => (sameName(t.name, joined) && !t.players.some(isMe) ? { ...t, players: [...t.players, me] } : t))
    : [...known, { name: joined, players: [me] }];
  const busy = asked !== null || joined !== null;
  const mine = teams.find(t => t.players.some(isMe));
  const found = teams.filter(t => !needle || [t.name, ...t.players].some(x => x.toLowerCase().includes(needle)));
  const isFull = (t: TeamInfo) => t.players.length >= TEAM_MAX && t !== mine;
  const open = found.filter(t => !isFull(t));
  const full = found.filter(isFull);
  // the new team comes first, so it is always on screen; a name that is taken can't start another
  const canStart = !teams.some(t => sameName(t.name, typed));
  const keys = [...(canStart ? [NEW] : []), ...open.map(t => t.name)];
  // what Enter takes before any arrow is pressed. With nothing typed it is never somebody else's team,
  // so an Enter too many can't put you in one
  const first = needle ? open[0]?.name ?? (canStart ? NEW : undefined) : mine?.name ?? NEW;
  const selected = joined ?? asked ?? (picked !== null && keys.includes(picked) ? picked : first);
  const nameTaken = full.find(t => sameName(t.name, typed));
  const note = problem ?? trouble ?? (nameTaken ? `${nameTaken.name} is full. Pick another team, or another name.` : null);
  const action = selected === NEW
    ? (typed.length >= TEAM_NAME.min ? `Start ${typed}` : "Start a team")
    : selected ? `Join ${selected}` : "Join";

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, []);
  useEffect(() => { grid.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [selected]);

  async function join(key = selected) {
    if (busy || key === undefined) return;
    const name = key === NEW ? typed : key;
    if (name.length < TEAM_NAME.min) return setProblem(`Type a name for your new team first, ${TEAM_NAME.min} letters or more.`);
    setAsked(key);
    setProblem(null);
    const result = await onJoin(name);
    if (!alive.current) return;                     // sent back a step meanwhile
    setAsked(null);
    if ("problem" in result) return setProblem(result.problem);
    setJoined(result.team);
    timer.current = setTimeout(onDone, SEATED_MS);
  }

  function pick(key: string) {
    setPicked(key);
    setProblem(null);
  }

  function search(value: string) {
    setQuery(value);
    setPicked(null);
    setProblem(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || busy) return;
    if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) join(); return; }
    if (e.key === "Escape" && query) { e.preventDefault(); search(""); return; }      // the key bar goes back otherwise
    const cards = Array.from(grid.current?.children ?? []) as HTMLElement[];
    const columns = cards.filter(c => c.offsetTop === cards[0].offsetTop).length;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const to = keys.indexOf(selected ?? NEW) + by;
    if (to >= 0 && keys.length) pick(keys[Math.min(to, keys.length - 1)]);
  }

  /** what a card needs from here; `order` is its place on the screen */
  function cardProps(key: string, order: number) {
    const on = selected !== undefined && sameName(key, selected);
    return { id: `${id}-${order}`, order, on, me, seated: on && joined !== null, waiting: on && asked !== null };
  }
  /** a click picks, a click on the picked card joins */
  const click = (key: string) => () => {
    if (busy) return;
    if (selected !== undefined && sameName(key, selected)) void join(key);
    else pick(key);
  };

  const start = canStart ? 1 : 0;
  return (
    <>
      <main className={s.main} onMouseUp={() => input.current?.focus()}>
        <div className={s.bar}>
          <label htmlFor={`${id}-q`}>Your team:</label>
          <input
            id={`${id}-q`}
            ref={input}
            className={s.input}
            value={query}
            onChange={e => search(e.target.value)}
            onKeyDown={onKeyDown}
            readOnly={busy}
            maxLength={TEAM_NAME.max}
            placeholder="type here"
            autoComplete="off"
            spellCheck={false}
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-activedescendant={selected === undefined ? undefined : `${id}-${keys.findIndex(k => sameName(k, selected))}`}
            aria-describedby={`${id}-note`}
          />
          <span className={s.count}>{loading ? "" : teams.length === 1 ? "1 team" : `${teams.length} teams`}</span>
        </div>
        <p id={`${id}-note`} aria-live="polite" className={note ? s.problem : s.hint}>
          {note ?? (loading ? "Looking for the teams..." : teams.length
            ? "Find your team by its name or a friend's, or type a name for a new one."
            : "No teams yet. Type a name and press Enter to start the first one.")}
        </p>
        <div ref={grid} id={`${id}-list`} role="listbox" aria-label="Teams" className={s.grid}>
          {canStart && (
            <Card {...cardProps(NEW, 0)} title={typed ? `+ ${typed}` : "+ new team"} size="new" players={[]} dashed
                  hint={typed.length < TEAM_NAME.min ? "type its name above" : undefined} onClick={() => click(NEW)()} />
          )}
          {open.map((t, i) => (
            <Card key={t.name} {...cardProps(t.name, start + i)} title={t.name} size={`${t.players.length}/${TEAM_MAX}`}
                  players={t.players} onClick={() => click(t.name)()} />
          ))}
          {full.map((t, i) => (
            <Card key={t.name} {...cardProps(t.name, start + open.length + i)} title={t.name} size="full" players={t.players} full />
          ))}
        </div>
      </main>
      <KeyBar keys={busy ? [] : [
        { key: "↑↓←→", label: "Pick" },
        { key: "Enter", label: action, onPress: () => join() },
        { key: "Escape", label: query ? "Clear" : "Back", onPress: query ? () => search("") : onBack },
      ]} />
    </>
  );
}

function Card({ id, order, title, size, players, me, on, seated, waiting, full = false, dashed = false, hint, onClick }: {
  id: string;
  order: number;
  title: string;
  /** what is cut into the top right: "3/6", "full" or "new" */
  size: string;
  players: readonly string[];
  me: string;
  on: boolean;
  /** you just joined it */
  seated: boolean;
  /** you asked to join it */
  waiting: boolean;
  full?: boolean;
  dashed?: boolean;
  /** shown instead of the names */
  hint?: string;
  /** missing = it can't be picked */
  onClick?: () => void;
}) {
  const isMe = (p: string) => sameName(p, me);
  // in the picked card you already have the next free seat
  const seats = on && !full && !players.some(isMe) ? [...players, me] : players;
  return (
    <div
      id={id}
      role="option"
      aria-selected={on}
      aria-disabled={full || undefined}
      className={[s.card, on && s.on, dashed && s.new, full && s.full, seated && s.seated].filter(Boolean).join(" ")}
      style={{ "--i": Math.min(order, 12) } as CSSProperties}
      onClick={onClick}
    >
      <div className={s.title}>
        <span className={s.name}>{title}</span>
        <span className={s.size}>{size}</span>
      </div>
      <div className={s.seats}>
        {Array.from({ length: TEAM_MAX }, (_, seat) => {
          const who = seats[seat];
          return (
            <svg key={`${seat}-${who ?? ""}`} viewBox="0 0 10 12" aria-hidden="true"
                 className={[s.seat, who !== undefined && (isMe(who) ? s.you : s.taken)].filter(Boolean).join(" ")}>
              <path d={who === undefined ? CHAIR : `${PERSON} ${hat(who)}`} fillRule="evenodd" />
            </svg>
          );
        })}
      </div>
      <div className={s.names}>
        {seated ? <b>you&apos;re in!</b>
          : waiting ? <b>joining...</b>
          : hint ?? (seats.length
            ? seats.map((p, n) => <span key={p}>{n > 0 && ", "}{isMe(p) ? <b>{p}</b> : p}</span>)
            : "start this team")}
      </div>
    </div>
  );
}
