"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/crt/Button";
import Field from "@/components/crt/Field";
import KeyBar from "@/components/crt/KeyBar";
import Dialog from "@/components/crt/Dialog";
import Screen from "@/components/crt/Screen";
import TitleBar from "@/components/crt/TitleBar";
import TeamPicker from "@/components/home/TeamPicker";
import { usePoll } from "@/components/usePoll";
import { useStandby } from "@/components/useStandby";
import { useWarmUp } from "@/components/useWarmUp";
import { ApiError, errorText, eventState, eventTeams, findEvent, joinEvent, removePlayer, type Me } from "@/lib/api";
import { PRACTICE, describeEvent, fromServer, sameName, type EventInfo } from "@/lib/events";
import { savePlayer, usePlayer } from "@/lib/storage";

type Step = "code" | "name" | "team";
type Typed = "code" | "name";

/**
 * Puts this browser's player in the event and returns who they are there. One browser is one player: if it is in
 * already under another name or team, they leave and join as asked now (and come back if that is refused).
 */
async function enterEvent(event: { id: string; code: string }, name: string, team: string | null): Promise<Me> {
  const was = await eventState(event.id).then(state => state.me, e => {
    if (e instanceof ApiError && e.kind === "refused") return null;          // not in it
    throw e;
  });
  const join = async (as: string, to: string | null) => (await joinEvent(event.code, as, to)).me!;
  if (!was) return join(name, team);
  if (sameName(was.name, name) && (team === null || sameName(was.team ?? "", team))) return was;
  await removePlayer(was.id);
  try {
    return await join(name, team);
  } catch (e) {
    await join(was.name, was.team).catch(() => {});
    throw e;
  }
}

/** /join: the event's code, then your name, then a team (team events only, TeamPicker). */
export default function JoinScreen() {
  const router = useRouter();
  useWarmUp();                                     // the game downloads while they type
  useStandby();                                    // and the office for /play keeps building
  const player = usePlayer();
  const [step, setStep] = useState<Step>("code");
  const [code, setCode] = useState("");
  const [typedName, setName] = useState<string | null>(null);              // null = the name they are signed in with
  const [error, setError] = useState<{ field: Typed; text: string } | null>(null);
  const [event, setEvent] = useState<EventInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const inputs = useRef<Partial<Record<Typed, HTMLInputElement | null>>>({});
  const teams = usePoll(step === "team" ? event?.code ?? null : null, eventTeams, 3000);
  const name = typedName ?? player?.name ?? "";

  useEffect(() => {
    if (step === "team") return;                   // the picker looks after its own
    inputs.current[step]?.focus();
    if (step === "name") inputs.current.name?.select();                    // a name already there is easy to replace
  }, [step]);

  // Next.js keeps this page as it was for the Back button: come back to the first step, not to a finished one
  useLayoutEffect(() => () => {
    setStep("code");
    setEvent(null);
    setError(null);
    setBusy(false);
  }, []);

  function fail(field: Typed, text: string) {
    setError({ field, text });
    setBusy(false);
  }

  function save(ev: EventInfo, who: string, team: string | null) {
    savePlayer({ name: who, team, event: ev.code, eventId: ev.id, character: player?.character });
  }
  const goOn = () => router.push("/crew");         // pick who you play, then the office

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || step === "team") return;
    setError(null);
    try {
      if (step === "code") {
        if (!code) {                               // open practice
          if (player) { save(PRACTICE, player.name, null); return goOn(); }
          setEvent(PRACTICE);
          return setStep("name");
        }
        setBusy(true);
        const found = await findEvent(code);
        if (!found) return fail("code", "No open event with that code.");
        setEvent(fromServer(found));
        setStep("name");
        return setBusy(false);
      }
      const who = name.trim();
      if (who.length < 2) return fail("name", "Enter your name.");
      if (event!.teams) return setStep("team");
      if (!event!.id) { save(event!, who, null); return goOn(); }
      setBusy(true);
      const me = await enterEvent({ id: event!.id, code: event!.code }, who, null);
      save(event!, me.name, null);
      goOn();
    } catch (err) {
      fail(step === "code" ? "code" : "name", errorText(err));
    }
  }

  function back() {
    if (busy) return;
    setError(null);
    if (step === "team") return setStep("name");
    if (step === "name") { setEvent(null); return setStep("code"); }
    router.push("/");
  }

  const field = (id: Typed, label: string, maxLength: number, value: string, help?: string) => (
    <Field
      label={label}
      value={value}
      onChange={e => {
        if (id === "code") setCode(e.target.value.toUpperCase().replace(/\s/g, ""));
        else setName(e.target.value);
        if (error?.field === id) setError(null);
      }}
      readOnly={step !== id || busy}
      maxLength={maxLength}
      autoCapitalize={id === "code" ? "characters" : undefined}
      ref={el => { inputs.current[id] = el; }}
      help={help}
      error={error?.field === id ? error.text : undefined}
    />
  );

  if (step === "team" && event?.id) {
    const { id } = event;
    return (
      <Screen>
        <TitleBar>join an event   {event.code}</TitleBar>
        <TeamPicker
          teams={teams.data ?? []}
          loading={!teams.data}
          trouble={teams.error}
          me={name.trim()}
          onJoin={async team => {
            try {
              const me = await enterEvent({ id, code: event.code }, name.trim(), team);
              save(event, me.name, me.team);
              return { team: me.team ?? team };
            } catch (err) {
              const text = errorText(err);
              if (/name is taken/i.test(text)) { fail("name", text); setStep("name"); }     // join_event's words
              return { problem: text };
            }
          }}
          onDone={goOn}
          onBack={back}
        />
      </Screen>
    );
  }
  // does this press join, or is there more to fill in?
  const joins = step === "code" ? !code && !!player : !event?.teams;
  const action = busy ? "Wait" : joins ? "Join" : "Next";
  return (
    <Screen>
      <TitleBar>join an event</TitleBar>
      <main className="grid min-h-0 place-items-center">
        <Dialog name="join">
          <form onSubmit={submit} noValidate aria-label="Join an event">
            <div className="space-y-5">
              {field("code", "Event code", 12, code,
                event ? (event.id ? describeEvent(event) : "open practice") : busy ? "Looking for it..." : "Ask your teacher for it.")}
              {step === "name" && field("name", "Your name", 16, name)}
            </div>
            <div className="mt-6 flex justify-end">
              <Button type="submit" disabled={busy}>{action}</Button>
            </div>
          </form>
        </Dialog>
      </main>
      <KeyBar keys={[{ key: "Enter", label: action }, { key: "Escape", label: "Back", onPress: back }]} />
    </Screen>
  );
}
