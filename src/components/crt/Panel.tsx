import type { ReactNode } from "react";

/** A terminal pane: a box with its name cut into the top border. */
export default function Panel({ name, active = false, className = "", children }: {
  name: ReactNode;
  active?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`relative min-h-0 border-2 ${active ? "border-ph-dim" : "border-ph-faint"} ${className}`}>
      <h2 className={`absolute -top-[0.65em] left-[1.5ch] z-10 bg-crt px-[1ch] font-normal ${active ? "text-ph" : "text-ph-dim"}`}>{name}</h2>
      {children}
    </section>
  );
}
