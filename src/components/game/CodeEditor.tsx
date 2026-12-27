"use client";

import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { python } from "@codemirror/lang-python";
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useRef } from "react";
import { loadCode, saveCode } from "@/lib/storage";

// green phosphor, like the rest of his screen: text inherits the font, size and glow
const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--color-ph)", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.2" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--color-ph-faint)", border: "none" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 1ch 0 0" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "rgb(109 255 142 / 0.06)" },
  ".cm-activeLineGutter": { color: "var(--color-ph-dim)" },
  ".cm-cursorLayer": { mixBlendMode: "difference" },                  // a lit block that inverts the letter under it
  ".cm-cursor": { border: "none", width: "1ch", backgroundColor: "var(--color-ph)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "rgb(109 255 142 / 0.22)" },
  ".cm-matchingBracket": { backgroundColor: "rgb(109 255 142 / 0.18)" },
});

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.operatorKeyword], color: "var(--color-ph-hi)" },
  { tag: t.comment, color: "var(--color-ph-dim)" },
  { tag: [t.number, t.bool, t.null], color: "var(--color-ph-hi)" },
]);

/** Python's colours on the green screen, for the editor and for code to read (CodeView). */
export const PYTHON_LOOK: Extension = [python(), syntaxHighlighting(highlight), theme];

/**
 * The Python editor. It owns its text after mounting: the saved code (or the starter) is
 * loaded on mount and every change is saved right away (the runner reads it from there).
 * With `keep` the caller holds the text instead, and the editor leaves the focus where it is.
 * Remount it (with a new `key`) to switch files or reset.
 */
export default function CodeEditor({ file, starter, onRun, extensions, keep }: {
  file: string;
  starter: string;
  onRun: () => void;
  /** extra CodeMirror extensions (e.g. completion); read when the editor mounts */
  extensions?: Extension[];
  /** instead of the browser's storage: `load` is read on mount (null = the starter), `save` gets every change */
  keep?: { load: () => string | null; save: (code: string) => void };
}) {
  const host = useRef<HTMLDivElement>(null);
  const onRunRef = useRef(onRun);
  useEffect(() => { onRunRef.current = onRun; });
  const extra = useRef(extensions);
  useEffect(() => { extra.current = extensions; });
  const kept = useRef(keep);
  useEffect(() => { kept.current = keep; });

  useEffect(() => {
    const own = kept.current;                              // the caller's, not the browser's
    const doc = (own ? own.load() : loadCode(file)) ?? starter;
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc,
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(), history(),
          indentUnit.of("    "), indentOnInput(), bracketMatching(),
          PYTHON_LOOK, ...(extra.current ?? []),
          keymap.of([
            { key: "Mod-Enter", run: () => { onRunRef.current(); return true; } },
            // where Escape also leaves the page, the first one only leaves the editor
            ...(own ? [{ key: "Escape", run: (v: EditorView) => { v.contentDOM.blur(); return true; } }] : []),
            indentWithTab, ...defaultKeymap, ...historyKeymap,
          ]),
          EditorView.contentAttributes.of({ "aria-label": `${file}, Python code` }),
          EditorView.updateListener.of(u => {
            if (!u.docChanged) return;
            const code = u.state.doc.toString();
            if (kept.current) kept.current.save(code);
            else saveCode(file, code);
          }),
        ],
      }),
    });
    if (!own) view.focus();
    return () => view.destroy();
  }, [file, starter]);

  return <div ref={host} className="absolute inset-0" />;
}
