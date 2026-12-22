import { useId } from "react";

/**
 * A radio group drawn like a dialog radiolist: (*) picked, ( ) not.
 * Arrow keys move the pick (native radios); Enter submits the form, as in a text field.
 */
export default function Options<T extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="text-ph-dim">{label}</legend>
      <div className="mt-1 flex flex-wrap gap-x-[2ch]">
        {options.map(o => {
          const on = o.value === value;
          return (
            <label key={o.value} className={`-mx-[0.5ch] cursor-pointer px-[0.5ch] whitespace-pre hover:text-ph-hi has-focus-visible:inverse ${on ? "text-ph" : "text-ph-dim"}`}>
              <input
                type="radio"
                name={name}
                checked={on}
                onChange={() => onChange(o.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
                className="sr-only"
              />
              <span aria-hidden="true">{on ? "(*) " : "( ) "}</span>{o.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
