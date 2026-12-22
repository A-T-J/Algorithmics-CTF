import type { ReactNode } from "react";

/**
 * The fired dev's green CRT. Every page after sign-in is drawn on it, in one font at one size.
 * Its children are three rows: a TitleBar, the page, a KeyBar.
 */
export default function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="h-dvh bg-black p-2.5 font-terminal text-[22px] leading-[1.2] text-ph phosphor selection:bg-ph selection:text-crt short:text-[20px]">
      <div className="relative grid h-full grid-rows-[auto_1fr_auto] gap-3.5 overflow-hidden rounded-[18px] bg-crt px-4 py-3">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5] scanlines" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[6] bg-[radial-gradient(ellipse_at_50%_45%,transparent_62%,rgb(0_0_0/.55)_100%)]" />
        {children}
      </div>
    </div>
  );
}
