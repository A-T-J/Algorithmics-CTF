"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/crt/Button";
import Field from "@/components/crt/Field";
import KeyBar from "@/components/crt/KeyBar";
import Dialog from "@/components/crt/Dialog";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import { useStandby } from "@/components/useStandby";
import { useWarmUp } from "@/components/useWarmUp";
import { describeEvent, lookupEvent, teamMembers, type EventInfo } from "@/lib/events";
import { savePlayer, usePlayer } from "@/lib/storage";

type Step = "code" | "team" | "name";

const MESSAGE: Record<Step, string> = {
  code: "Enter the code your teacher gave you.",
  team: "Enter a team name.",
  name: "Enter your name.",
};

/** /join: event code, then team (team events only), then name (only if nobody is signed in). */
export default function JoinScreen() {
  const router = useRouter();
  useWarmUp();                                     // the game downloads while they type
  useStandby();                                    // and the office for /play keeps building
  const player = usePlayer();
  const [step, setStep] = useState<Step>("code");
  const [values, setValues] = useState<Record<Step, string>>({ code: "", team: "", name: "" });
  const [error, setError] = useState<Step | null>(null);
  const [event, setEvent] = useState<EventInfo | null>(null);
  const inputs = useRef<Partial<Record<Step, HTMLInputElement | null>>>({});

  // the steps this student still has to go through; the event is unknown until the code is accepted
  const stepsFor = (ev: EventInfo | null): Step[] => ["code", ...(ev?.teams ? ["team" as const] : []), ...(player ? [] : ["name" as const])];
  const steps = stepsFor(event);
  // on the code step, look ahead: for a solo event and a signed-in player that press already joins
  const last = step === stepsFor(step === "code" ? lookupEvent(values.code) : event).at(-1);

  useEffect(() => { inputs.current[step]?.focus(); }, [step]);

  function finish(ev: EventInfo, team: string, name: string) {
    savePlayer({ name: player?.name ?? name, team: ev.teams ? team : null, event: ev.code, character: player?.character });
    router.push("/crew");                          // pick who you play, then the office
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const value = values[step].trim();
    if (step !== "code" && value.length < 2) return setError(step);
    const ev = step === "code" ? lookupEvent(value) : event!;   // every code is accepted until there is a backend, empty included
    const next = stepsFor(ev)[steps.indexOf(step) + 1];
    if (!next) return finish(ev, values.team.trim(), values.name.trim());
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

  const accepted = (id: Step) => steps.indexOf(step) > steps.indexOf(id);
  const mates = teamMembers(values.team.trim());

  return (
    <Screen>
      <TitleBar>join an event</TitleBar>
      <main className="grid min-h-0 place-items-center">
        <Dialog name="join">
          <form onSubmit={submit} noValidate aria-label="Join an event">
            <div className="space-y-5">
              {field("code", "Event code", 12, event ? (event.code ? describeEvent(event) || undefined : "open practice") : "Ask your teacher for it.")}
              {event?.teams && field("team", "Team name", 18, accepted("team")
                ? mates ? `You're joining ${mates.join(" and ")}.` : "This starts a new team."
                : "Your teammates type the same name.")}
              {step === "name" && field("name", "Your name", 16)}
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
