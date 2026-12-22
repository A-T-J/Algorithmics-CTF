"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

export interface MenuItem {
  tag: string;
  text: string;
  href: string;
}

/** A `dialog --menu` list: one lit row, arrows move it, a tag's first letter follows its link. */
export default function Menu({ label, items }: { label: string; items: readonly MenuItem[] }) {
  const [sel, setSel] = useState(0);
  const rows = useRef<(HTMLAnchorElement | null)[]>([]);

  const select = (i: number) => {
    setSel(i);
    rows.current[i]?.focus();
  };

  useEffect(() => rows.current[0]?.focus(), []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const n = items.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      select((sel + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else {
      rows.current[items.findIndex(it => it.tag[0].toLowerCase() === e.key.toLowerCase())]?.click();
    }
  };

  return (
    <nav aria-label={label} onKeyDown={onKeyDown}>
      <ul>
        {items.map((it, i) => (
          <li key={it.href}>
            <Link
              href={it.href}
              ref={el => { rows.current[i] = el; }}
              tabIndex={i === sel ? 0 : -1}
              onMouseEnter={() => select(i)}
              className={`block px-[1ch] py-0.5 whitespace-pre focus-visible:outline-none ${i === sel ? "inverse" : ""}`}
            >
              <span className="inline-block w-[6ch]">{it.tag}</span>
              <span className={i === sel ? "" : "text-ph-dim"}>{it.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
