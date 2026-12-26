"use client";

import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { useEffect, useRef } from "react";
import { PYTHON_LOOK } from "./CodeEditor";

/** Python to read, not to write, drawn like the editor. It follows `code`. */
export default function CodeView({ label, code }: { label: string; code: string }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(code);

  useEffect(() => {
    latest.current = code;
    const v = view.current;
    if (!v) return;
    // only what is different, so the text stays where it is scrolled to
    const old = v.state.doc.toString(), most = Math.min(old.length, code.length);
    let from = 0, end = 0;
    while (from < most && old[from] === code[from]) from++;
    while (end < most - from && old[old.length - 1 - end] === code[code.length - 1 - end]) end++;
    v.dispatch({ changes: { from, to: old.length - end, insert: code.slice(from, code.length - end) } });
  }, [code]);

  useEffect(() => {
    const v = view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: latest.current,
        extensions: [
          lineNumbers(), PYTHON_LOOK, EditorView.lineWrapping, EditorState.readOnly.of(true), EditorView.editable.of(false),
          EditorView.contentAttributes.of({ "aria-label": label }),
        ],
      }),
    });
    return () => { v.destroy(); view.current = null; };
  }, [label]);

  return <div ref={host} className="absolute inset-0" />;
}
