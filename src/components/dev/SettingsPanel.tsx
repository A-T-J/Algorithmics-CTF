"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Button from "@/components/crt/Button";
import Panel from "@/components/crt/Panel";
import {
  DEFAULT, KEY_GROUPS, LIMITS, deleteSetup, describe, keysOf, maths, sampleCode, saveSetup, settingsLabel, shapeWarning,
  type KeyGroup, type RoomSettings, type SavedSetup, type Settings,
} from "@/lib/heist/settings";

const YES_NO = [{ value: "yes", label: "yes" }, { value: "no", label: "no" }] as const;
const CODES = [{ value: "random", label: "random, new every Run" }, { value: "own", label: "my own:" }] as const;
const GROUPS = Object.keys(KEY_GROUPS) as KeyGroup[];
const LABEL = "w-[17ch] shrink-0 text-ph-dim";
const TEXT_BOX = "border-2 border-ph-faint bg-transparent px-[0.5ch] text-ph caret-ph outline-none placeholder:text-ph-faint focus:border-ph";
const PICK = "-mx-[0.5ch] cursor-pointer px-[0.5ch] whitespace-pre hover:text-ph-hi has-focus-visible:inverse";

/** One line of radios, drawn like the Options list: (*) picked, ( ) not. */
function Choice<T extends string>({ label, options, value, onChange, disabled, note }: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  note?: string;
}) {
  const name = useId();
  return (
    <fieldset className="flex gap-[1ch]" disabled={disabled}>
      <legend className="sr-only">{label}</legend>
      <span aria-hidden="true" className={LABEL}>{label}</span>
      {disabled ? <span className="text-ph-faint">{note}</span> : (
        <span className="flex flex-wrap gap-x-[2ch]">
          {options.map(o => {
            const on = o.value === value;
            return (
              <label key={o.value} className={`${PICK} ${on ? "text-ph" : "text-ph-dim"}`}>
                <input type="radio" name={name} checked={on} onChange={() => onChange(o.value)} className="sr-only" />
                <span aria-hidden="true">{on ? "(*) " : "( ) "}</span>{o.label}
              </label>
            );
          })}
        </span>
      )}
    </fieldset>
  );
}

/** A small number box. Empty means "none" when `empty` is given; values are clamped to the range. */
function Num({ label, value, onChange, min, max, empty, after }: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min: number;
  max: number;
  empty?: string;
  after?: ReactNode;
}) {
  const id = useId();
  const [text, setText] = useState(value == null ? "" : String(value));
  const [synced, setSynced] = useState(value);
  if (value !== synced) { setSynced(value); setText(value == null ? "" : String(value)); }

  return (
    <div className="flex items-baseline gap-[1ch]">
      <label htmlFor={id} className={LABEL}>{label}</label>
      <input
        id={id} inputMode="numeric" maxLength={3} size={4} value={text}
        placeholder={empty ? "none" : undefined} spellCheck={false} autoComplete="off"
        onChange={e => {
          const t = e.target.value.replace(/\D/g, "");
          setText(t);
          if (t) onChange(Math.min(max, Math.max(min, Number(t))));
          else if (empty != null) onChange(null);
        }}
        onBlur={() => setText(value == null ? "" : String(value))}
        className={TEXT_BOX}
      />
      <span className="text-ph-dim">{empty ? `${min}-${max}, empty = ${empty}` : `${min}-${max}`}</span>
      {after}
    </div>
  );
}

/** Your saved setups: load one by clicking it, delete it, or save the current rooms under a name. */
function Setups({ settings, saved, onLoad }: { settings: Settings; saved: SavedSetup[]; onLoad: (s: Settings) => void }) {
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
        <span className="text-ph-dim">now: {settingsLabel(settings, saved)}</span>
      </form>
    </div>
  );
}

/** Everything about the rooms, chosen by hand. Changes apply at once and are kept in this browser. */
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
  const random = s.code == null;
  const math = maths(s);
  const shape = shapeWarning(settings, tab);
  const names = ["front door", "laser hall", "elevator", "adam's vault"];
  const onCount = settings.rooms.filter(r => r.on).length;

  useEffect(() => { box.current?.querySelector<HTMLElement>("button, input")?.focus(); }, []);

  function set(patch: Partial<RoomSettings>) {
    onChange({ ...settings, rooms: settings.rooms.map((r, i) => (i === tab ? { ...r, ...patch } : r)) });
  }
  function toggle(g: KeyGroup) {
    const keys = s.keys.includes(g) ? s.keys.filter(k => k !== g) : [...s.keys, g];
    if (keys.length) set({ keys });                    // at least one kind of key stays on
  }

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Settings"
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      className="absolute inset-0 z-[9] grid place-items-center bg-crt/80"
    >
      <Panel name="settings" active className="flex max-h-full w-[118ch] max-w-full flex-col bg-crt pt-4 pb-3">
        <div className="min-h-0 overflow-auto px-[2ch]">
          <Setups key={settings.name ?? ""} settings={settings} saved={saved} onLoad={onChange} />

          <nav aria-label="Room to edit" className="mt-3 flex gap-[1ch] border-b-2 border-ph-faint pb-1">
            {names.map((n, i) => (
              <button
                key={n}
                type="button"
                aria-current={i === tab || undefined}
                onClick={() => setTab(i)}
                className={`cursor-pointer px-[1ch] focus-visible:outline-2 focus-visible:outline-ph ${i === tab ? "inverse shadow-none" : settings.rooms[i].on ? "text-ph-dim hover:text-ph" : "text-ph-faint line-through hover:text-ph-dim"}`}
              >
                {i + 1} {n}
              </button>
            ))}
          </nav>

          <div className="mt-2 space-y-1">
            <Choice
              label="in the game" options={YES_NO} value={s.on ? "yes" : "no"}
              onChange={v => set({ on: v === "yes" })}
              disabled={s.on && onCount === 1} note="yes (the last room can't be turned off)"
            />
            <div className="flex items-center gap-[1ch]">
              <Choice
                label="the code" options={CODES} value={random ? "random" : "own"}
                onChange={v => set({ code: v === "random" ? null : sampleCode(s) })}
              />
              {!random && (
                <input
                  aria-label="Your code" value={s.code ?? ""} maxLength={LIMITS.code} size={LIMITS.code}
                  spellCheck={false} autoComplete="off"
                  onChange={e => set({ code: e.target.value.replace(/[\t\r\n]/g, "") })}
                  className={TEXT_BOX}
                />
              )}
            </div>
            {random && (
              <>
                <fieldset className="flex gap-[1ch]">
                  <legend className="sr-only">allowed keys</legend>
                  <span aria-hidden="true" className={LABEL}>allowed keys</span>
                  <span className="flex flex-wrap gap-x-[2ch]">
                    {GROUPS.map(g => {
                      const on = s.keys.includes(g);
                      return (
                        <label key={g} className={`${PICK} ${on ? "text-ph" : "text-ph-dim"}`}>
                          <input type="checkbox" checked={on} onChange={() => toggle(g)} className="sr-only" />
                          <span aria-hidden="true">{on ? "[x] " : "[ ] "}</span>{KEY_GROUPS[g].label}
                        </label>
                      );
                    })}
                    <span className="text-ph-dim">= {keysOf(s).length} keys</span>
                  </span>
                </fieldset>
                <Num label="places" value={s.length} onChange={v => set({ length: v ?? 1 })} min={LIMITS.length[0]} max={LIMITS.length[1]} />
              </>
            )}
            <Num label="tries per lock" value={s.tries} onChange={tries => set({ tries })} min={LIMITS.tries[0]} max={LIMITS.tries[1]} empty="no alarm" />
            <Num
              label="locks" value={s.locks} onChange={v => set({ locks: v ?? 1 })} min={LIMITS.locks[0]} max={LIMITS.locks[1]}
              after={<span className="ml-[2ch] text-ph-dim">more than 1 = a floor each, like the elevator</span>}
            />
            <Choice label="sticky places" options={YES_NO} value={s.sticky ? "yes" : "no"} onChange={v => set({ sticky: v === "yes" })} />
            <div className="flex items-baseline gap-[1ch]">
              <label htmlFor="room-note" className={LABEL}>note on screen</label>
              <input
                id="room-note" value={s.note} maxLength={LIMITS.note} size={60} placeholder="a clue or a joke (optional)"
                spellCheck={false} autoComplete="off" onChange={e => set({ note: e.target.value })} className={TEXT_BOX}
              />
            </div>
          </div>

          <div className="mt-3 border-t-2 border-ph-faint pt-2">
            {math.lines.map(l => <p key={l}>{l}</p>)}
            {math.warn && <p className="text-ph-hi">! {math.warn}</p>}
            {shape && <p className="text-ph-hi">! {shape}</p>}
            <p className="mt-1 text-ph-dim">on screen: {describe(s)}</p>
          </div>

          <div className="mt-3 flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
