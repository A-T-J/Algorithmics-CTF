/*
 * CodeMirror completion for `algobot.`, `lock.` and (in the elevator) `floor.`, and nothing else,
 * so beginners aren't flooded with Python built-ins. Plus a theme so the popup looks like the screen.
 */
import { autocompletion, snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { modules, type Member } from "./modules";

const completion = ({ name: label, args: detail, snippet, info }: Member): Completion =>
  !detail ? { label, type: "property", info }
    : snippet ? snippetCompletion(`${label}(${snippet})`, { label, type: "method", detail, info })
    : { label, apply: `${label}()`, type: "method", detail, info };

const QUIET = new Set(["Comment", "String", "FormatString"]);

/** Completion for the game's modules only. `multi`: the elevator (`lock.LOCKS`, `floor.`). `words`: clue rooms (`lock.WORDS`). */
export function heistCompletions(opts: { multi: boolean; words: boolean }): Extension {
  const options = new Map<string, Completion[]>();
  for (const p of modules(opts).flatMap(m => m.parts)) options.set(p.of, [...(options.get(p.of) ?? []), ...p.members.map(completion)]);
  const pattern = new RegExp(`\\b(${[...options.keys()].join("|")})\\.\\w*$`);

  const source = (ctx: CompletionContext): CompletionResult | null => {
    const word = ctx.matchBefore(pattern);
    if (!word) return null;
    if (QUIET.has(syntaxTree(ctx.state).resolveInner(ctx.pos, -1).name)) return null;
    const dot = word.text.indexOf(".");
    return { from: word.from + dot + 1, options: options.get(word.text.slice(0, dot))!, validFor: /^\w*$/ };
  };

  return autocompletion({ override: [source], icons: false, activateOnTyping: true });
}

/** The popup on the green CRT: dark glass, phosphor text, a dim frame, the selected line in inverse video. */
export const completionTheme: Extension = EditorView.theme({
  ".cm-tooltip.cm-tooltip-autocomplete, .cm-tooltip.cm-completionInfo": {
    backgroundColor: "var(--color-crt)",
    color: "var(--color-ph)",
    border: "1px solid var(--color-ph-dim)",
    borderRadius: "0",
    fontFamily: "inherit",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "inherit", minWidth: "16ch", maxHeight: "12em" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "0 1ch", lineHeight: "1.2" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--color-ph)",
    color: "var(--color-crt)",
    textShadow: "none",
  },
  ".cm-completionDetail": { fontStyle: "normal", marginLeft: "0", color: "var(--color-ph-dim)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected] .cm-completionDetail": { color: "var(--color-crt)" },
  ".cm-completionMatchedText": { textDecoration: "none", color: "var(--color-ph-hi)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected] .cm-completionMatchedText": { color: "var(--color-crt)" },
  ".cm-tooltip.cm-completionInfo": { padding: "0 1ch", maxWidth: "36ch" },
  ".cm-snippetField": { backgroundColor: "rgb(109 255 142 / 0.18)" },
  ".cm-snippetFieldPosition": { borderLeftColor: "var(--color-ph-dim)" },
});
