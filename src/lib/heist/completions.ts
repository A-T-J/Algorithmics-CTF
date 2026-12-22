/*
 * CodeMirror completion for `robot.`, `vault.` and (in the elevator) `lock.`, and nothing else,
 * so beginners aren't flooded with Python built-ins. Plus a theme so the popup looks like the screen.
 */
import { autocompletion, snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const move = (label: string, info: string): Completion =>
  ({ label, apply: `${label}()`, type: "method", detail: "()", info });
const prop = (label: string, info: string): Completion => ({ label, type: "property", info });

const ROBOT: Completion[] = [
  move("wave", "Waves at the camera."),
  move("dance", "Dances for 3 seconds."),
  move("jump", "Jumps."),
  move("yes", "Nods."),
  move("no", "Shakes his head."),
  move("thumbs_up", "Thumbs up."),
  move("punch", "Punches straight ahead. Please, not the keypad."),
  move("sit", "Sits down. His next move stands him up."),
  move("fall", "Falls over, then gets up."),
  move("turn_left", "Turns a quarter to the left."),
  move("turn_right", "Turns a quarter to the right."),
  snippetCompletion('say("${}")', { label: "say", type: "method", detail: "(text)", info: "Says something on camera." }),
  snippetCompletion('face("${}")', { label: "face", type: "method", detail: "(name)", info: '"normal", "angry", "sad" or "surprised".' }),
  snippetCompletion("walk(${steps})", { label: "walk", type: "method", detail: "(steps)", info: "Walks that many steps. A negative number walks backwards." }),
];

/** What one lock has: `vault` in one-lock rooms, each `lock` in `vault.LOCKS`. */
const lockOptions = (who: string): Completion[] => [
  snippetCompletion("check(${guess})", {
    label: "check", type: "method", detail: "(guess)",
    info: `AlgoBot types the guess on ${who} keypad. You get back a list with True for every right place.`,
  }),
  prop("LENGTH", "How many places the code has."),
  prop("ALPHABET", "Every character the code can use, as a list."),
  prop("MAX_TRIES", "Tries before the alarm. None means there is no limit."),
  prop("tries", "How many tries you have used so far."),
];

const VAULT_ONE = lockOptions("the");
const LOCK = lockOptions("this lock's");
const LOCKS = prop("LOCKS", "A list of locks, one per floor. Each has its own check(), LENGTH, ALPHABET and MAX_TRIES.");
const WORDS = prop("WORDS", "Every word ADAM uses, most used first.");

const QUIET = new Set(["Comment", "String", "FormatString"]);

/** Completion for the game objects only. `multi`: the elevator (`vault.LOCKS`, `lock.`). `words`: clue rooms (`vault.WORDS`). */
export function heistCompletions(opts: { multi: boolean; words: boolean }): Extension {
  const vault = [...(opts.multi ? [LOCKS] : VAULT_ONE), ...(opts.words ? [WORDS] : [])];   // the elevator's vault only has LOCKS
  const pattern = opts.multi ? /\b(robot|vault|lock)\.\w*$/ : /\b(robot|vault)\.\w*$/;

  const source = (ctx: CompletionContext): CompletionResult | null => {
    const word = ctx.matchBefore(pattern);
    if (!word) return null;
    if (QUIET.has(syntaxTree(ctx.state).resolveInner(ctx.pos, -1).name)) return null;
    const dot = word.text.indexOf(".");
    const obj = word.text.slice(0, dot);
    const options = obj === "robot" ? ROBOT : obj === "vault" ? vault : LOCK;
    return { from: word.from + dot + 1, options, validFor: /^\w*$/ };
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
