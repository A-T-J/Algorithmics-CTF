import type { ButtonHTMLAttributes } from "react";

/** A dialog-style button, drawn as < Label >. It lights up (inverse) on hover and keyboard focus. */
export default function Button({ children, className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`whitespace-pre px-[1ch] focus-visible:outline-none enabled:cursor-pointer enabled:hover:inverse enabled:focus-visible:inverse disabled:text-ph-faint ${className}`}
    >
      {"< "}{children}{" >"}
    </button>
  );
}
