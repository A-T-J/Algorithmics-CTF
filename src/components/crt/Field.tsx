import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from "react";

/**
 * A labelled text input with one line under it: help, or the error when there is one.
 * The box is as wide as what fits in it (size, else maxLength), like a dialog form. Read-only fields (steps done) go dim.
 */
export default function Field({ label, help, error, ref, className = "", ...input }: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  help?: ReactNode;
  error?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const note = error || help;
  const chars = input.size ?? input.maxLength;
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-ph-dim">{label}</label>
      <input
        id={id}
        ref={ref}
        spellCheck={false}
        autoComplete="off"
        {...input}
        size={chars && chars + 1}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        className={`mt-1 ${chars ? "" : "w-full"} border-2 border-ph-faint bg-transparent px-[1ch] py-0.5 text-ph caret-ph outline-none placeholder:text-ph-faint focus:border-ph read-only:text-ph-dim aria-invalid:border-ph`}
      />
      {note && (
        <p id={`${id}-note`} aria-live="polite" className={`mt-1 ${error ? "text-ph-hi" : "text-ph-dim"}`}>{note}</p>
      )}
    </div>
  );
}
