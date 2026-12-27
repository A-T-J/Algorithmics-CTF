"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/crt/Button";
import Field from "@/components/crt/Field";
import KeyBar from "@/components/crt/KeyBar";
import Options from "@/components/crt/Options";
import Dialog from "@/components/crt/Dialog";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import { useStandby } from "@/components/useStandby";
import { useWarmUp } from "@/components/useWarmUp";
import { TEAM_MAX, describeEvent, eventTeams, joinTeam, lookupEvent, type EventInfo, type TeamInfo } from "@/lib/events";
import { savePlayer, usePlayer } from "@/lib/storage";

type Step = "code" | "name" | "team";

/** the team picker's value meaning "type a new team name" (team names are at least 2 characters) */
const NEW_TEAM = "";

const MESSAGE: Record<Step, string> = {
  code: "Enter the code your teacher gave you.",
  name: "Enter your name.",
  team: "Enter a team name.",
};

const names = (players: string[]) =>
  players.length < 2 ? players.join("") : `${players.slice(0, -1).join(", ")} and ${players.at(-1)}`;

/** /join: event code, then name (only if nobody is signed in), then a team from the event's list (team events only). */
export default function JoinScreen() {
  const router = useRouter();
  useWarmUp();                                     // the game downloads while they type
  useStandby();                                    // and the office for /play keeps building
  const player = usePlayer();
  const [step, setStep] = useState<Step>("code");
  const [values, setValues] = useState<Record<Step, string>>({ code: "", name: "", team: "" });
  const [error, setError] = useState<Step | null>(null);
  const [event, setEvent] = useState<EventInfo | null>(null);
  const [teams, setTeams] = useState<TeamInfo[]>([]);
  const [pick, setPick] = useState<string>(NEW_TEAM);       // a team's name, or NEW_TEAM for a new one
  const form = useRef<HTMLFormElement>(null);
  const inputs = useRef<Partial<Record<Step, HTMLInputElement | null>>>({});

  // the steps this student still has to go through; the event is unknown until the code is accepted
  const stepsFor = (ev: EventInfo | null): Step[] => ["code", ...(player ? [] : ["name" as const]), ...(ev?.teams ? ["team" as const] : [])];
  const steps = stepsFor(event);
  // on the code step, look ahead: for a solo event and a signed-in player that press already joins
  const last = step === stepsFor(step === "code" ? lookupEvent(values.code) : event).at(-1);

  useEffect(() => {
    if (step === "team" && pick !== NEW_TEAM) form.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
    else inputs.current[step]?.focus();
  }, [step, pick]);

  function finish(ev: EventInfo, team: string, name: string) {
    const who = player?.name ?? name;
    if (ev.teams) joinTeam(ev.code, team, who);
    savePlayer({ name: who, team: ev.teams ? team : null, event: ev.code, character: player?.character });
    router.push("/crew");                          // pick who you play, then the office
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (step === "team") {
      const team = pick === NEW_TEAM ? values.team.trim() : pick;
      if (team.length < 2) return setError("team");
      return finish(event!, team, values.name.trim());
    }
    const value = values[step].trim();
    if (step !== "code" && value.length < 2) return setError(step);
    const ev = step === "code" ? lookupEvent(value) : event!;   // every code is accepted until there is a backend, empty included
    const next = stepsFor(ev)[steps.indexOf(step) + 1];
    if (!next) return finish(ev, "", values.name.trim());
    if (next === "team") {
      const open = eventTeams(ev.code);            // teams with room for one more
      setTeams(open);
      setPick(open[0]?.name ?? NEW_TEAM);
    }
    setEvent(ev);
    setStep(next);
  }

  function back() {
    const prev = steps[steps.indexOf(step) - 1];
    if (!prev) return router.push("/");
    setError(null);
    if (prev === "code") setEvent(null);
    setStep(prev);
  }

  function change(id: Step, value: string) {
    setValues(v => ({ ...v, [id]: id === "code" ? value.toUpperCase().replace(/\s/g, "") : value }));
    if (error === id) setError(null);
  }

  const field = (id: Step, label: string, maxLength: number, help?: string) => (
    <Field
      label={label}
      value={values[id]}
      onChange={e => change(id, e.target.value)}
      readOnly={step !== id}
      maxLength={maxLength}
      autoCapitalize={id === "code" ? "characters" : undefined}
      ref={el => { inputs.current[id] = el; }}
      help={help}
      error={error === id ? MESSAGE[id] : undefined}
    />
  );

  const accepted = (id: Step) => steps.includes(id) && steps.indexOf(step) > steps.indexOf(id);
  const chosen = teams.find(t => t.name === pick);
  const teamOptions = [
    ...teams.map(t => ({ value: t.name, label: `${t.name} (${t.players.length}/${TEAM_MAX})` })),
    { value: NEW_TEAM, label: "new team" },
  ];

  return (
    <Screen>
      <TitleBar>join an event</TitleBar>
      <main className="grid min-h-0 place-items-center">
        <Dialog name="join">
          <form ref={form} onSubmit={submit} noValidate aria-label="Join an event">
            <div className="space-y-5">
              {field("code", "Event code", 12, event ? (event.code ? describeEvent(event) || undefined : "open practice") : "Ask your teacher for it.")}
              {(step === "name" || accepted("name")) && field("name", "Your name", 16)}
              {event?.teams && step === "team" && (
                <div>
                  <Options label="Team" options={teamOptions} value={pick} onChange={setPick} />
                  {pick === NEW_TEAM ? (
                    <Field
                      className="mt-2"
                      label="New team name"
                      value={values.team}
                      onChange={e => change("team", e.target.value)}
                      maxLength={18}
                      ref={el => { inputs.current.team = el; }}
                      help={`Up to ${TEAM_MAX} players can join a team.`}
                      error={error === "team" ? MESSAGE.team : undefined}
                    />
                  ) : chosen && (
                    <p className="mt-1 text-ph-dim">
                      You&apos;re joining {names(chosen.players)} ({chosen.players.length}/{TEAM_MAX}).
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="mt-6 flex justify-end">
              <Button type="submit">{last ? "Join" : "Next"}</Button>
            </div>
          </form>
        </Dialog>
      </main>
      <KeyBar keys={[{ key: "Enter", label: last ? "Join" : "Next" }, { key: "Escape", label: "Back", onPress: back }]} />
    </Screen>
  );
}
