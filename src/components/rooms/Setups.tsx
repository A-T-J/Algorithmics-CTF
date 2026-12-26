"use client";

import { useState } from "react";
import Button from "@/components/crt/Button";
import { DEFAULT, deleteSetup, saveSetup, settingsLabel, type SavedSetup, type Settings } from "@/lib/heist/settings";
import { TEXT_BOX } from "./RoomOptions";

const LABEL = "w-[10ch] shrink-0 text-ph-dim";

/** Your saved setups: load one by clicking it, delete it, or save the current rooms under a name. Give it the setup's name as `key`. */
export default function Setups({ settings, saved, onLoad }: { settings: Settings; saved: SavedSetup[]; onLoad: (s: Settings) => void }) {
  const [name, setName] = useState(settings.name ?? "");
  const [armed, setArmed] = useState<string | null>(null);
  const clean = name.trim().slice(0, 24);

  function save() {
    if (!clean) return;
    saveSetup(saved, clean, settings.rooms);
    onLoad({ name: clean, rooms: settings.rooms });
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline gap-x-[2ch]">
        <span className={LABEL}>my setups</span>
        {saved.length === 0 && <span className="text-ph-faint">none saved yet</span>}
        {saved.map(p => (
          <span key={p.name} className="whitespace-pre">
            <button
              type="button" onClick={() => onLoad({ name: p.name, rooms: p.rooms })}
              className={`cursor-pointer px-[0.5ch] hover:text-ph-hi focus-visible:outline-2 focus-visible:outline-ph ${p.name === settings.name ? "inverse shadow-none" : ""}`}
            >
              {p.name}
            </button>
            <button
              type="button" aria-label={`Delete ${p.name}`}
              onClick={() => { if (armed === p.name) { deleteSetup(saved, p.name); setArmed(null); } else setArmed(p.name); }}
              className="cursor-pointer text-ph-dim hover:text-ph-hi focus-visible:outline-2 focus-visible:outline-ph"
            >
              {armed === p.name ? " [sure?]" : " [x]"}
            </button>
          </span>
        ))}
        <Button onClick={() => onLoad(DEFAULT)}>Default</Button>
      </div>
      <form className="flex items-baseline gap-[1ch]" onSubmit={e => { e.preventDefault(); save(); }}>
        <label htmlFor="setup-name" className={LABEL}>save as</label>
        <input
          id="setup-name" value={name} maxLength={24} size={26} placeholder="e.g. week 3, hard"
          spellCheck={false} autoComplete="off" onChange={e => setName(e.target.value)} className={TEXT_BOX}
        />
        <Button type="submit" disabled={!clean}>{saved.some(p => p.name === clean) ? "Replace" : "Save"}</Button>
      </form>
      <p className="text-ph-dim">now: {settingsLabel(settings, saved)}</p>
    </div>
  );
}
