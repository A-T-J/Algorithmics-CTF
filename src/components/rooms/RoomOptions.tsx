"use client";

import { useId, useState, type ReactNode } from "react";
import { codeKind, GROUPS, KEY_GROUPS, keysOf, LIMITS, pickCode, type CodeKind, type KeyGroup, type RoomSettings } from "@/lib/heist/settings";

const LABEL = "w-[6ch] shrink-0 text-ph-dim";
export const TEXT_BOX = "border-2 border-ph-faint bg-transparent px-[0.5ch] text-ph caret-ph outline-none placeholder:text-ph-faint focus:border-ph";
const CODES: readonly { kind: CodeKind; label: string }[] = [
  { kind: "random", label: "random, new every Run" },
  { kind: "own", label: "my own, same every Run" },
  { kind: "fibonacci", label: "fibonacci sequence" },
  { kind: "counting", label: "counting, 1 2 3 4 5" },
  { kind: "word", label: "secret word, letters only" },
];

/** One thing to pick, drawn like the Options list: (*) or [x] picked. */
function Pick({ type, name, on, disabled, onChange, children }: {
  type: "radio" | "checkbox";
  name?: string;
  on: boolean;
  disabled?: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  const look = disabled ? "text-ph-faint" : `cursor-pointer hover:text-ph-hi ${on ? "text-ph" : "text-ph-dim"}`;
  const mark = type === "radio" ? (on ? "(*) " : "( ) ") : (on ? "[x] " : "[ ] ");
  return (
    <label className={`-mx-[0.5ch] px-[0.5ch] whitespace-pre has-focus-visible:inverse ${look}`}>
      <input type={type} name={name} checked={on} disabled={disabled} onChange={onChange} className="sr-only" />
      <span aria-hidden="true">{mark}</span>{children}
    </label>
  );
}

/** What you type as your own code, cut to the biggest lock there can be. */
const ownCode = (text: string) => text.replace(/[\t\r]/g, "").split("\n").slice(0, LIMITS.rows[1]).map(l => l.slice(0, LIMITS.length[1])).join("\n");

/** A small number box, clamped to its range. With `none` it can be empty, which means no limit. */
function Num({ label, value, range: [min, max], none = false, onChange }: {
  label: string;
  value: number | null;
  range: readonly [number, number];
  none?: boolean;
  onChange: (v: number | null) => void;
}) {
  const shown = value == null ? "" : String(value);
  const [text, setText] = useState(shown);
  const [synced, setSynced] = useState(value);
  if (value !== synced) { setSynced(value); setText(shown); }

  return (
    <input
      aria-label={label} inputMode="numeric" maxLength={3} size={4} value={text} placeholder={none ? "none" : undefined}
      title={`${min} to ${max}${none ? ", or empty" : ""}`} spellCheck={false} autoComplete="off"
      onChange={e => {
        const t = e.target.value.replace(/\D/g, "");
        setText(t);
        if (t) onChange(Math.min(max, Math.max(min, Number(t))));
        else if (none) onChange(null);
      }}
      onBlur={() => setText(shown)}
      className={TEXT_BOX}
    />
  );
}

/** Everything about one room, chosen by hand. A change applies at once. */
export default function RoomOptions({ room: s, usual, last, onChange }: {
  room: RoomSettings;
  /** the same room by default */
  usual: RoomSettings;
  /** it is the only room left, so it can't be skipped */
  last: boolean;
  onChange: (patch: Partial<RoomSettings>) => void;
}) {
  const id = useId();
  const kind = codeKind(s), limits = kind === "counting" ? LIMITS.counting : LIMITS;

  function toggle(g: KeyGroup) {
    const keys = GROUPS.filter(k => (k === g) !== s.keys.includes(k));   // in the list's order, so equal setups compare equal
    if (keys.length) onChange({ keys });               // at least one kind of key stays on
  }

  return (
    <div className="space-y-1">
      <div className="flex gap-[3ch]">
        <Pick type="checkbox" on={!s.on} disabled={last} onChange={() => onChange({ on: !s.on })}>skip this room</Pick>
        {s.on && <Pick type="checkbox" on={s.sticky} onChange={() => onChange({ sticky: !s.sticky })}>right ones stay lit</Pick>}
      </div>

      {s.on && (
        <>
          <fieldset className="flex gap-[1ch]">
            <legend className="sr-only">code</legend>
            <span aria-hidden="true" className={LABEL}>code</span>
            <span className="flex flex-wrap gap-x-[2ch]">
              {CODES.map(c => (
                <Pick
                  key={c.kind} type="radio" name={id} on={kind === c.kind}
                  onChange={() => onChange(pickCode(s, c.kind, usual))}
                >
                  {c.label}
                </Pick>
              ))}
            </span>
          </fieldset>

          {kind === "own" && (
            <div className="flex gap-[1ch]">
              <span aria-hidden="true" className={LABEL}>lock</span>
              <textarea
                aria-label="Your code, one line for each row of the lock" value={s.code ?? ""} rows={Math.min(4, (s.code ?? "").split("\n").length + 1)}
                placeholder="one line = one row of the lock" spellCheck={false} autoComplete="off"
                onChange={e => onChange({ code: ownCode(e.target.value) })}
                className={`${TEXT_BOX} block min-w-0 flex-1 resize-none`}
              />
            </div>
          )}

          {kind === "word" && (
            <div className="flex items-baseline gap-[1ch]">
              <label htmlFor={`${id}-word`} className={LABEL}>word</label>
              <input
                id={`${id}-word`} value={s.code ?? ""} maxLength={LIMITS.length[1]} size={24} placeholder="letters only, no spaces"
                spellCheck={false} autoComplete="off" onChange={e => onChange({ code: e.target.value })}
                className={TEXT_BOX}
              />
            </div>
          )}

          {kind === "random" && (
            <fieldset className="flex gap-[1ch]">
              <legend className="sr-only">keys the code can use</legend>
              <span aria-hidden="true" className={LABEL}>keys</span>
              <span className="flex flex-wrap gap-x-[2ch]">
                {GROUPS.map(g => <Pick key={g} type="checkbox" on={s.keys.includes(g)} onChange={() => toggle(g)}>{KEY_GROUPS[g].label}</Pick>)}
                <span className="text-ph-dim">= {keysOf(s).length}</span>
              </span>
            </fieldset>
          )}

          {kind !== "own" && kind !== "word" && (
            <div className="flex items-baseline gap-[1ch] text-ph-dim">
              <span aria-hidden="true" className={LABEL}>lock</span>
              <Num label="Rows" value={s.rows} range={limits.rows} onChange={v => onChange({ rows: v ?? 1 })} />
              {s.rows === 1 ? "row of" : "rows of"}
              <Num label="Characters in each row" value={s.length} range={limits.length} onChange={v => onChange({ length: v ?? 1 })} />
              {s.length === 1 ? "character" : "characters"}
            </div>
          )}

          <div className="flex items-baseline gap-[1ch] text-ph-dim">
            <span aria-hidden="true" className={LABEL}>alarm</span>
            after
            <Num label="Tries before the alarm" value={s.tries} range={LIMITS.tries} none onChange={tries => onChange({ tries })} />
            tries{s.tries != null && ", empty = no alarm"}
          </div>

          <div className="flex items-baseline gap-[1ch]">
            <label htmlFor={`${id}-note`} className={LABEL}>note</label>
            <input
              id={`${id}-note`} value={s.note} maxLength={LIMITS.note} placeholder="a clue or a joke for the students (optional)"
              spellCheck={false} autoComplete="off" onChange={e => onChange({ note: e.target.value })}
              className={`${TEXT_BOX} min-w-0 flex-1`}
            />
          </div>
        </>
      )}
    </div>
  );
}
