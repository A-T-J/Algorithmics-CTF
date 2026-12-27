"use client";

import { useEffect, useRef, useState } from "react";
import Button from "@/components/crt/Button";
import Panel from "@/components/crt/Panel";
import { DEFAULT, type SavedSetup, type Settings } from "@/lib/heist/settings";
import { explain, problem } from "@/lib/heist/solution";
import RoomOptions from "./RoomOptions";
import RoomSteps from "./RoomSteps";
import Setups from "./Setups";

/** The dev demo's settings, over its page: the saved setups and every room's options. Changes apply at once and are kept in this browser. */
export default function SettingsPanel({ settings, saved, onChange, room, onClose }: {
  settings: Settings;
  saved: SavedSetup[];
  onChange: (s: Settings) => void;
  room: number;
  onClose: () => void;
}) {
  const [tab, setTab] = useState(room);
  const box = useRef<HTMLDivElement>(null);
  const s = settings.rooms[tab];
  const wrong = problem(s);

  useEffect(() => { box.current?.querySelector<HTMLElement>("button, input")?.focus(); }, []);

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Room settings"
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      className="absolute inset-0 z-20 grid place-items-center bg-crt/80"
    >
      <Panel name="room settings" active className="flex max-h-full w-[84ch] max-w-full flex-col bg-crt pt-4 pb-3">
        <div className="min-h-0 space-y-3 overflow-auto px-[2ch]">
          <Setups key={settings.name ?? ""} settings={settings} saved={saved} onLoad={onChange} />
          <RoomSteps rooms={settings.rooms} current={tab} onPick={setTab} />
          <RoomOptions
            key={tab} room={s} usual={DEFAULT.rooms[tab]} last={s.on && settings.rooms.filter(r => r.on).length === 1}
            onChange={patch => onChange({ ...settings, rooms: settings.rooms.map((r, i) => (i === tab ? { ...r, ...patch } : r)) })}
          />
          <div>
            <p>{explain(s)}</p>
            {wrong && <p className="text-ph-hi">! {wrong}</p>}
          </div>
          <div className="flex justify-end"><Button onClick={onClose}>Done</Button></div>
        </div>
      </Panel>
    </div>
  );
}
