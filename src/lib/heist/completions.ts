/*
 * CodeMirror completion for `algobot.` and `lock.`, and for their names after `import`. Nothing else,
 * so beginners aren't flooded with Python built-ins. Plus a theme so the popup looks like the screen.
 */
import { acceptCompletion, autocompletion, snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { Member, Module } from "./modules";

const completion = ({ name: label, args: detail, snippet, info, first }: Member): Completion => {
  const boost = first ? 1 : 0;
  return !detail ? { label, type: "property", info, boost }
    : snippet ? snippetCompletion(`${label}(${snippet})`, { label, type: "method", detail, info, boost })
    : { label, apply: `${label}()`, type: "method", detail, info, boost };
};

const QUIET = new Set(["Comment", "String", "FormatString"]);

/** `import `, `import algobot, ` or `from `, and the start of a name */
const IMPORT = /^\s*(?:import\s+(?:\w+\s*,\s*)*|from\s+)\w*$/;

/** The whole name is there and nothing is left to add: the popup closes, so Enter starts a new line. */
const typed = (word: string, options: Completion[]) =>
  options.some(o => o.label === word && !o.detail) && !options.some(o => o.label !== word && o.label.startsWith(word));

/** Completion for these modules only. Enter or Tab picks, Escape closes. */
export function heistCompletions(modules: Module[]): Extension {
  const names: Completion[] = modules.map(m => ({ label: m.name, type: "namespace", info: m.about }));
  const members = new Map<string, Completion[]>();
  for (const p of modules.flatMap(m => m.parts)) members.set(p.of, [...(members.get(p.of) ?? []), ...p.members.map(completion)]);
  const pattern = new RegExp(`\\b(${[...members.keys()].join("|")})\\.\\w*$`);

  const source = (ctx: CompletionContext): CompletionResult | null => {
    const dotted = ctx.matchBefore(pattern);
    if (!dotted && !ctx.matchBefore(IMPORT)) return null;
    if (QUIET.has(syntaxTree(ctx.state).resolveInner(ctx.pos, -1).name)) return null;
    const options = dotted ? members.get(dotted.text.slice(0, dotted.text.indexOf(".")))! : names;
    const word = ctx.matchBefore(/\w+$/)?.text ?? "";
    if (typed(word, options)) return null;
    return { from: ctx.pos - word.length, options, validFor: text => /^\w*$/.test(text) && !typed(text, options) };
  };

  return [
    autocompletion({ override: [source], icons: false, activateOnTyping: true }),
    Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),     // with no popup, Tab still indents
    theme,
  ];
}

/** The popup on the green CRT: dark glass, phosphor text, a dim frame, the selected line in inverse video. */
const theme: Extension = EditorView.theme({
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
