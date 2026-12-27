"use client";

import { useState } from "react";
import Panel from "@/components/crt/Panel";
import { modules } from "@/lib/heist/modules";

const Folder = ({ open }: { open: boolean }) => (
  <svg viewBox="0 0 24 18" aria-hidden="true" className="h-[0.8em] w-auto flex-none" fill={open ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
    <path d="M1 17V1h8l2 3h12v13z" />
  </svg>
);

/** The modules players can import, as folders: open one to see what is in it. */
export default function ModulesPanel(room: { rows: boolean; words: boolean; rooms?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <Panel name="modules" active>
      <ul className="absolute inset-x-[2ch] top-5 bottom-2.5 overflow-auto">
        {modules(room).map(m => {
          const shown = m.name === open;
          return (
            <li key={m.name} className="mb-3">
              <button
                type="button"
                aria-expanded={shown}
                onClick={() => setOpen(shown ? null : m.name)}
                className={`flex cursor-pointer items-center gap-[1ch] hover:text-ph-hi focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ph ${shown ? "text-ph-hi" : ""}`}
              >
                <Folder open={shown} />
                {m.name}
                <span className="text-ph-dim">{m.about}</span>
              </button>
              {shown && (
                <div className="mt-1 ml-[3ch]">
                  <p><span className="text-ph-dim">first, at the top of your code: </span>import {m.name}</p>
                  {m.parts.map(p => (
                    <div key={p.title ?? p.of} className="mt-2">
                      {p.title && <h3 className="font-normal text-ph-hi">{p.title}</h3>}
                      <dl className="grid grid-cols-[24ch_1fr] gap-x-[2ch]">
                        {p.members.map(f => (
                          <div key={f.name} className="contents">
                            <dt>{p.of}.{f.name}{f.args}</dt>
                            <dd className="text-ph-dim">{f.info}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
