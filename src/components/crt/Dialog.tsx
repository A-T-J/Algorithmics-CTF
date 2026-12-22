import type { ReactNode } from "react";
import Panel from "./Panel";

/** A form box in the middle of the screen. Every dialog has the same width and padding. */
export default function Dialog({ name, children }: { name: string; children: ReactNode }) {
  return <Panel name={name} active className="w-[64ch] px-[2ch] pt-5 pb-4">{children}</Panel>;
}
