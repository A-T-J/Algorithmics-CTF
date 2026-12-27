"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/crt/Button";
import Field from "@/components/crt/Field";
import KeyBar from "@/components/crt/KeyBar";
import Dialog from "@/components/crt/Dialog";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import TeamPicker from "@/components/home/TeamPicker";
import { useStandby } from "@/components/useStandby";
import { useWarmUp } from "@/components/useWarmUp";
import { describeEvent, joinTeam, lookupEvent, parseTeams, teamsKey, type EventInfo } from "@/lib/events";
import { savePlayer, usePlayer } from "@/lib/storage";

type Step = "code" | "name" | "team";

const MESSAGE = {
  code: "Enter the code your teacher gave you.",
  name: "Enter your name.",
};

// another tab of this browser joining a team
const onStorage = (changed: () => void) => {
  addEventListener("storage", changed);
  return () => removeEventListener("storage", changed);
};

/** /join: event code, then name (only if nobody is signed in), then a team (team events only, TeamPicker). */
export default function JoinScreen() {
  const router = useRouter();
  useWarmUp();                                     // the game downloads while they type
  useStandby();                                    // and the office for /play keeps building
  const player = usePlayer();
  const [step, setStep] = useState<Step>("code");
  const [values, setValues] = useState({ code: "", name: "" });
  const [error, setError] = useState<Step | null>(null);
  const [event, setEvent] = useState<EventInfo | null>(null);
  const inputs = useRef<Partial<Record<Step, HTMLInputElement | null>>>({});
  const stored = useSyncExternalStore(onStorage, () => (event ? localStorage.getItem(teamsKey(event.code)) : null), () => null);
  const teams = useMemo(() => parseTeams(stored), [stored]);

  // the steps this student still has to go through; the event is unknown until the code is accepted
  const stepsFor = (ev: EventInfo | null): Step[] => ["code", ...(player ? [] : ["name" as const]), ...(ev?.teams ? ["team" as const] : [])];
  const steps = stepsFor(event);
  // on the code step, look ahead: for a solo event and a signed-in player that press already joins
  const last = step === stepsFor(step === "code" ? lookupEvent(values.code) : event).at(-1);
  const who = player?.name ?? values.name.trim();

  useEffect(() => { inputs.current[step]?.focus(); }, [step]);

  function save(ev: EventInfo, team: string | null) {
    savePlayer({ name: who, team, event: ev.code, character: player?.character });
  }
  const goOn = () => router.push("/crew");         // pick who you play, then the office

  function submit(e: FormEvent) {
    e.preventDefault();
    if (step === "team") return;
    const value = values[step].trim();
    if (step !== "code" && value.length < 2) return setError(step);
    const ev = step === "code" ? lookupEvent(value) : event!;   // every code is accepted until there is a backend, empty included
    const next = stepsFor(ev)[steps.indexOf(step) + 1];
    if (!next) { save(ev, null); return goOn(); }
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

  function change(id: "code" | "name", value: string) {
    setValues(v => ({ ...v, [id]: id === "code" ? value.toUpperCase().replace(/\s/g, "") : value }));
    if (error === id) setError(null);
  }

  const field = (id: "code" | "name", label: string, maxLength: number, help?: string) => (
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

  if (step === "team" && event) {
    return (
      <Screen>
        <TitleBar>join an event   {event.code}</TitleBar>
        <TeamPicker
          teams={teams}
          me={who}
          onJoin={team => {
            const result = joinTeam(event.code, team, who);
            if ("team" in result) save(event, result.team);
            return result;
          }}
          onDone={goOn}
          onBack={back}
        />
      </Screen>
    );
  }
  return (
    <Screen>
      <TitleBar>join an event</TitleBar>
      <main className="grid min-h-0 place-items-center">
        <Dialog name="join">
          <form onSubmit={submit} noValidate aria-label="Join an event">
            <div className="space-y-5">
              {field("code", "Event code", 12, event ? (event.code ? describeEvent(event) || undefined : "open practice") : "Ask your teacher for it.")}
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
