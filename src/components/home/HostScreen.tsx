"use client";

import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/crt/Button";
import Field from "@/components/crt/Field";
import KeyBar from "@/components/crt/KeyBar";
import Options from "@/components/crt/Options";
import Dialog from "@/components/crt/Dialog";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import TeacherSignIn from "@/components/home/TeacherSignIn";
import RoomList from "@/components/rooms/RoomList";
import { useAccountSetups } from "@/components/home/useAccountSetups";
import Scoreboard from "@/components/game/Scoreboard";
import { useClock } from "@/components/game/useClock";
import { usePoll } from "@/components/usePoll";
import { useWarmUp } from "@/components/useWarmUp";
import { ApiError, createEvent, endEvent, errorText, eventState, hostedEvents, signOut, startEvent, teacher, type EventState } from "@/lib/api";
import { TEAM_SIZES, dayAndTime, describeEvent, fromServer, modeLabel, type EventInfo } from "@/lib/events";
import { buildRooms, validRooms, type RoomSettings } from "@/lib/heist/settings";
import { clearHosted, saveHosted, useHosted } from "@/lib/storage";

// it brings the cameras and the code editor, which the first step can do without
const RoomsSetup = lazy(() => import("@/components/rooms/RoomsSetup"));

const SIZE_OPTIONS = TEAM_SIZES.map(n => ({ value: n, label: modeLabel(n) }));
/** shown while the rooms differ from the default: students' games don't ask the server for them yet */

interface Basics { teamSize: number; minutes: string }

/** A teacher hosts an event for one class: who plays and for how long, then the rooms, then the code to give out. */
export default function HostScreen() {
  const router = useRouter();
  useWarmUp();
  const stored = useHosted();
  const hosted = stored?.id ? { ...stored, id: stored.id } : null;      // without an id, nobody could join it
  const [username, setUsername] = useState<string | null | undefined>();   // undefined = still looking, null = logged out
  const setupsProblem = useAccountSetups(username ?? null);
  const [basics, setBasics] = useState<Basics>({ teamSize: 1, minutes: "60" });
  const [rooms, setRooms] = useState(false);                           // on to the second step
  const [making, setMaking] = useState<{ error: string | null } | null>(null);
  const home = () => router.push("/");

  useEffect(() => {
    let gone = false;
    teacher().then(name => { if (!gone) setUsername(name); }, () => { if (!gone) setUsername(null); });
    return () => { gone = true; };
  }, []);

  async function create(setup: RoomSettings[]) {
    setRooms(false);
    setMaking({ error: null });
    try {
      const made = await createEvent({
        teamSize: basics.teamSize,
        minutes: Number(basics.minutes),
        rooms: buildRooms(setup).filter((_, i) => setup[i].on),
      });
      saveHosted(fromServer(made, setup));             // the clock waits for Start
      setMaking(null);
    } catch (e) {
      setMaking({ error: errorText(e) });
    }
  }

  async function logOut() {
    await signOut().catch(() => {});
    clearHosted();                                 // it stays in their list of events
    setRooms(false);
    setUsername(null);
  }

  if (username === null) return <TeacherSignIn onSignedIn={setUsername} onBack={home} />;

  if (username && rooms && !hosted) {
    return (
      <Suspense fallback={<Screen><TitleBar>host an event</TitleBar><main /></Screen>}>
        <RoomsSetup onBack={() => setRooms(false)} onCreate={create} />
      </Suspense>
    );
  }
  const retry = () => { setMaking(null); setRooms(true); };
  const account = username && !making ? [{ key: "F2", label: `Log out ${username}`, onPress: () => void logOut() }] : [];
  return (
    <Screen>
      <TitleBar>host an event</TitleBar>
      <main className="grid min-h-0 place-items-center">
        {username === undefined ? <p className="text-ph-dim">One moment...</p>
          : making ? (
            <Dialog name="new event">
              <p role="status">{making.error ?? "Making the event..."}</p>
              {making.error && <div className="mt-6 flex justify-end"><Button onClick={retry}>Back to the rooms</Button></div>}
            </Dialog>
          )
          : hosted ? <HostedEvent event={hosted} />
          : (
            <div className="space-y-7">
              <HostForm value={basics} onChange={setBasics} onNext={() => setRooms(true)} />
              <MyEvents username={username} setupsProblem={setupsProblem} />
            </div>
          )}
      </main>
      <KeyBar keys={hosted || making
        ? [{ key: "Escape", label: "Home", onPress: home }, ...account]
        : [{ key: "Enter", label: "Next" }, { key: "Escape", label: "Back", onPress: home }, ...account]} />
    </Screen>
  );
}

function HostForm({ value, onChange, onNext }: { value: Basics; onChange: (v: Basics) => void; onNext: () => void }) {
  const [error, setError] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => { form.current?.querySelector("input")?.focus(); }, []);   // Options has no autofocus

  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(value.minutes);
    if (!/^\d+$/.test(value.minutes.trim()) || n < 5 || n > 600) return setError(true);
    onNext();
  }

  return (
    <Dialog name="new event">
      <form ref={form} noValidate aria-label="New event" onSubmit={submit} className="space-y-5">
        <Options label="Players" options={SIZE_OPTIONS} value={value.teamSize} onChange={teamSize => onChange({ ...value, teamSize })} />
        <Field
          label="Length in minutes"
          inputMode="numeric"
          maxLength={3}
          value={value.minutes}
          onChange={e => { onChange({ ...value, minutes: e.target.value }); setError(false); }}
          help="The clock starts when you press Start."
          error={error && "Enter a number of minutes, 5 to 600."}
        />
        <div className="mt-6 flex justify-end"><Button type="submit">Next: the rooms</Button></div>
      </form>
    </Dialog>
  );
}

/** Every event this teacher hosted, newest first. One that is still on can be opened again, on any laptop. */
function MyEvents({ username, setupsProblem }: { username: string; setupsProblem: string | null }) {
  const { data: events, error } = usePoll(username, hostedEvents, 15_000);
  return (
    <Dialog name={`${username}'s events`}>
      {!events ? <p className="text-ph-dim">{error ?? "..."}</p>
        : !events.length ? <p className="text-ph-dim">None yet. They stay here after they end.</p>
        : (
          <ul className="max-h-[6lh] overflow-y-auto">
            {events.map(e => (
              <li key={e.id} className="flex gap-[2ch] whitespace-pre">
                <span>{e.code}</span>
                <span className="w-[17ch] text-ph-dim">{dayAndTime(e.createdAt)}</span>
                <span className="w-[4ch] text-ph-dim">{e.teamSize > 1 ? "team" : "solo"}</span>
                <span className="flex-1">{e.players} {e.players === 1 ? "player" : "players"}</span>
                <Button onClick={() => saveHosted(fromServer(e))}>{e.secondsLeft === 0 ? "Scores" : "Open"}</Button>
              </li>
            ))}
          </ul>
        )}
      {setupsProblem && <p role="alert" className="mt-2 text-ph-hi">Your saved setups are only in this browser. {setupsProblem}</p>}
    </Dialog>
  );
}

/** "3 players in 2 teams: byte me (2), the pythons (1)", or the players' names in a solo event. */
function whoIsIn({ board }: EventState, teams: boolean) {
  const players = board.reduce((n, t) => n + t.players.length, 0);
  if (!players) return "Nobody has joined yet.";
  const count = `${players} ${players === 1 ? "player" : "players"}`;
  if (!teams) return `${count}: ${board.map(t => t.name).join(", ")}`;
  return `${count} in ${board.length} ${board.length === 1 ? "team" : "teams"}: ${board.map(t => `${t.name} (${t.players.length})`).join(", ")}`;
}

function HostedEvent({ event }: { event: EventInfo & { id: string } }) {
  const [armed, setArmed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [started, setStarted] = useState(false);       // pressed here; the next poll says so too
  const [ended, setEnded] = useState(false);
  const state = usePoll(event.id, eventState, 4000);
  const now = state.data?.event, over = ended || now?.secondsLeft === 0, waiting = !!now && !now.startedAt;
  // the server's seconds, counted down here until it answers again
  const [endsAt, setEndsAt] = useState<number | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setEndsAt(now?.secondsLeft == null ? null : performance.now() + now.secondsLeft * 1000), 0);
    return () => clearTimeout(t);
  }, [now]);
  const clock = useClock(endsAt);

  // ending stops everyone at once, so it asks once more
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  async function end() {
    setArmed(false);
    try {
      await endEvent(event.id);
      setEnded(true);                              // it stays, for everyone to see the scores
    } catch (e) {
      if (e instanceof ApiError && e.kind === "refused") return clearHosted();   // not ours to end: just forget it
      setProblem(errorText(e));
    }
  }

  async function start() {
    try {
      const e = await startEvent(event.id);
      setProblem(null);
      setEndsAt(performance.now() + (e.secondsLeft ?? 0) * 1000);
      setStarted(true);
    } catch (e) { setProblem(errorText(e)); }
  }

  return (
    <Dialog name="event">
      <p className="text-ph-dim">Event code</p>
      <p className="mt-2 text-display tracking-[0.1em]">{event.code}</p>
      <p className="mt-3 text-ph-dim">{over ? "This event is over." : waiting && !started ? `${event.mode}, ${now.minutes} minutes. Not started yet.` : clock ? `${clock.text} left` : describeEvent(event)}</p>
      {!over && <p className="mt-4">Students pick Join on the home screen and type this code.</p>}
      <p role="status" className="mt-2 line-clamp-3">{state.data ? whoIsIn(state.data, event.teams) : state.error ?? "..."}</p>
      {state.data && !waiting && state.data.board.length > 0 && (
        <div className="mt-4 max-h-[12lh] w-[64ch] max-w-full overflow-y-auto"><Scoreboard board={state.data.board} rooms={state.data.rooms} /></div>
      )}
      {validRooms(event.rooms) && (
        <div className="mt-4">
          <p className="text-ph-dim">Rooms</p>
          <RoomList rooms={event.rooms} />
        </div>
      )}
      {problem && <p role="alert" className="mt-2 text-ph-hi">{problem}</p>}
      <div className="mt-6 flex justify-end gap-[2ch]">
        {waiting && !started && <Button onClick={() => void start()}>Start the clock</Button>}
        {over ? <Button onClick={clearHosted}>Close</Button>
          : <Button onClick={() => (armed ? void end() : setArmed(true))}>{armed ? "Press again to end" : "End event"}</Button>}
      </div>
    </Dialog>
  );
}
