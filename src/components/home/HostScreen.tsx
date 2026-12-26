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
import RoomList from "@/components/rooms/RoomList";
import { useWarmUp } from "@/components/useWarmUp";
import { TEAM_SIZES, createEvent, describeEvent, modeLabel, type EventInfo } from "@/lib/events";
import { isDefault, validRooms } from "@/lib/heist/settings";
import { clearHosted, saveHosted, useHosted } from "@/lib/storage";

// it brings the cameras and the code editor, which the first step can do without
const RoomsSetup = lazy(() => import("@/components/rooms/RoomsSetup"));

const SIZE_OPTIONS = TEAM_SIZES.map(n => ({ value: n, label: modeLabel(n) }));
/** shown while the rooms differ from the default: without a server the change stays on this laptop */
const LOCAL_ONLY = "No server yet: only games in this browser get these rooms.";

interface Basics { teamSize: number; minutes: string }

/** A teacher hosts an event for one class: who plays and for how long, then the rooms, then the code to give out. */
export default function HostScreen() {
  const router = useRouter();
  useWarmUp();
  const hosted = useHosted();
  const [basics, setBasics] = useState<Basics>({ teamSize: 1, minutes: "60" });
  const [rooms, setRooms] = useState(false);              // on to the second step
  const home = () => router.push("/");

  if (rooms && !hosted) {
    return (
      <Suspense fallback={<Screen><TitleBar>host an event</TitleBar><main /></Screen>}>
        <RoomsSetup
          onBack={() => setRooms(false)}
          onCreate={setup => {
            saveHosted(createEvent({ teamSize: basics.teamSize, minutes: Number(basics.minutes), rooms: setup }));
            setRooms(false);
          }}
        />
      </Suspense>
    );
  }
  return (
    <Screen>
      <TitleBar>host an event</TitleBar>
      <main className="grid min-h-0 place-items-center">
        {hosted ? <HostedEvent event={hosted} /> : <HostForm value={basics} onChange={setBasics} onNext={() => setRooms(true)} />}
      </main>
      <KeyBar keys={hosted
        ? [{ key: "Escape", label: "Home", onPress: home }]
        : [{ key: "Enter", label: "Next" }, { key: "Escape", label: "Back", onPress: home }]} />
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
          help="How long students can join and play."
          error={error && "Enter a number of minutes, 5 to 600."}
        />
        <div className="mt-6 flex justify-end"><Button type="submit">Next: the rooms</Button></div>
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
      <p className="mt-4">Students pick Join on the home screen and type this code.</p>
      {validRooms(event.rooms) && (
        <div className="mt-4">
          <p className="text-ph-dim">Rooms</p>
          <RoomList rooms={event.rooms} />
          {!isDefault(event.rooms) && <p className="mt-1 text-ph-dim">{LOCAL_ONLY}</p>}
        </div>
      )}
      <div className="mt-6 flex justify-end">
        <Button onClick={() => (armed ? clearHosted() : setArmed(true))}>{armed ? "Press again to end" : "End event"}</Button>
      </div>
    </Dialog>
  );
}
