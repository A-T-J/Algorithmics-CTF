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
import { useWarmUp } from "@/components/useWarmUp";
import { GROUPS, TEAM_SIZES, createEvent, describeEvent, modeLabel, type EventInfo, type Group } from "@/lib/events";
import { clearHosted, saveHosted, useHosted } from "@/lib/storage";

const GROUP_OPTIONS = GROUPS.map(g => ({ value: g, label: g }));
const SIZE_OPTIONS = TEAM_SIZES.map(n => ({ value: n, label: modeLabel(n) }));

/** A teacher creates an event for one class and shows its code. */
export default function HostScreen() {
  const router = useRouter();
  useWarmUp();
  const hosted = useHosted();
  const home = () => router.push("/");

  return (
    <Screen>
      <TitleBar>host an event</TitleBar>
      <main className="grid min-h-0 place-items-center">{hosted ? <HostedEvent event={hosted} /> : <HostForm />}</main>
      <KeyBar keys={hosted
        ? [{ key: "Escape", label: "Home", onPress: home }]
        : [{ key: "Enter", label: "Create" }, { key: "Escape", label: "Back", onPress: home }]} />
    </Screen>
  );
}

function HostForm() {
  const [group, setGroup] = useState<Group>(GROUPS[0]);
  const [teamSize, setTeamSize] = useState(1);
  const [minutes, setMinutes] = useState("60");
  const [error, setError] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => { form.current?.querySelector("input")?.focus(); }, []);   // Options has no autofocus

  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(minutes);
    if (!/^\d+$/.test(minutes.trim()) || n < 5 || n > 600) return setError(true);
    saveHosted(createEvent({ group, teamSize, minutes: n }));
  }

  return (
    <Dialog name="new event">
      <form ref={form} noValidate aria-label="New event" onSubmit={submit} className="space-y-5">
        <Options label="Group" options={GROUP_OPTIONS} value={group} onChange={setGroup} />
        <Options label="Players" options={SIZE_OPTIONS} value={teamSize} onChange={setTeamSize} />
        <Field
          label="Length in minutes"
          inputMode="numeric"
          maxLength={3}
          value={minutes}
          onChange={e => { setMinutes(e.target.value); setError(false); }}
          help="How long students can join and play."
          error={error && "Enter a number of minutes, 5 to 600."}
        />
        <div className="mt-6 flex justify-end"><Button type="submit">Create event</Button></div>
      </form>
    </Dialog>
  );
}

function HostedEvent({ event }: { event: EventInfo }) {
  const [armed, setArmed] = useState(false);

  // ending throws the event away, so it asks once more
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  // TODO: the player list and the scoreboard come with the backend
  return (
    <Dialog name="event">
      <p className="text-ph-dim">Event code</p>
      <p className="mt-2 text-display tracking-[0.1em]">{event.code}</p>
      <p className="mt-3 text-ph-dim">{describeEvent(event)}</p>
      <p className="mt-6">Students pick Join on the home screen and type this code.</p>
      <div className="mt-8 flex justify-end">
        <Button onClick={() => (armed ? clearHosted() : setArmed(true))}>{armed ? "Press again to end" : "End event"}</Button>
      </div>
    </Dialog>
  );
}
