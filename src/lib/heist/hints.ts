/*
 * One plain-English line under the real Python traceback, in the game's voice: deadpan, simple, kind.
 * The real message comes first (Level 2 is learning to read it); this only says what to try next.
 * Matched on the error type and its message. null = no hint (a RobotError is mostly a finished sentence already).
 */
import type { RunError } from "./protocol";

/** Python type names, in words a beginner knows. */
const KIND: Record<string, string> = {
  int: "a whole number", float: "a number", str: "text", list: "a list", bool: "True or False",
  NoneType: "None", dict: "a dictionary", tuple: "a tuple", range: "a range",
  function: "a function", builtin_function_or_method: "a function", method: "a function",
};
const kind = (t: string) => KIND[t] ?? `a ${t}`;
const isNum = (t: string) => t === "int" || t === "float";
const NONE_TIP = "A function without return gives back None.";

export function hintFor(err: RunError): string | null {
  const { type, message: msg } = err;
  const at = err.line ? `Line ${err.line}` : "This line";
  let m: RegExpMatchArray | null;

  switch (type) {
    case "RobotError":
      // the ones that need more than the message says: these only work after the import, and before the lock
      if ((m = msg.match(/^AlgoBot isn't at this lock.*goto\("(room\d)"\)/)))
        return `Put  import algobot  at the top. Before the first lock.check(), write algobot.goto("${m[1]}") and then algobot.connect_to_lock().`;
      if (/^AlgoBot isn't connected to this lock/.test(msg))
        return "Put  import algobot  at the top, and algobot.connect_to_lock() before the first lock.check().";
      return null;

    case "NameError":
      if ((m = msg.match(/name '(\w+)' is not defined/))) {
        const name = m[1];
        if (/^(algobot|robot)$/i.test(name)) return "Put import algobot at the top of your program, then write algobot.dance().";
        if (/^(goto|connect_to_lock|disconnect_from_lock)$/.test(name)) return `That is something AlgoBot does. Write algobot.${name}(${name === "goto" ? '"room1"' : ""}), with import algobot at the top.`;
        if (/^(lock|vault)$/i.test(name)) return "Put import lock at the top of your program, then write lock.check(guess).";
        if (/^(cameras?|cam|crt|screen)$/i.test(name)) return 'Put import camera at the top of your program, then write camera.show("all").';
        if (/^(true|false|none)$/.test(name)) return `Python writes it with a capital letter: ${name[0].toUpperCase()}${name.slice(1)}.`;
        return `AlgoBot doesn't know the word "${name}". Check the spelling; Python also cares about capital letters. Text needs quotes around it.`;
      }
      return "AlgoBot doesn't know this name. Check the spelling and the capital letters.";

    case "UnboundLocalError":
      if ((m = msg.match(/local variable '(\w+)'/))) return `${m[1]} is used in this function before it gets a value. Give it one first.`;
      return null;

    case "IndentationError":
      if ((m = msg.match(/expected an indented block(?: after '?(\w+)'? statement)?/)))
        return `${at} must be pushed in by 4 spaces, because the ${m[1] ? `${m[1]} line` : "line"} above it ends with a colon.`;
      if (/unexpected indent/.test(msg)) return `${at} is pushed in, but nothing above asks for it. Line it up with the line above.`;
      if (/unindent does not match/.test(msg)) return `${at} steps back, but not to where any line above starts. Use 4 spaces for each step in.`;
      return "Check the spaces at the start of this line. Each step in is 4 spaces.";

    case "TabError":
      return "This line mixes tabs and spaces. Use spaces only, 4 for each step in.";

    case "SyntaxError":
      if (/expected ':'/.test(msg)) return "Lines that start with for, if, elif, else, while or def end with a colon.";
      if (/unterminated (triple-quoted )?string/.test(msg)) return "A text on this line starts with a quote but never ends. Close it with the same quote.";
      if ((m = msg.match(/'([([{])' was never closed/))) return `This ${m[1]} never closes. Every ${m[1]} needs a ${{ "(": ")", "[": "]", "{": "}" }[m[1]]} to match.`;
      if ((m = msg.match(/unmatched '([)\]}])'/))) return `This ${m[1]} closes something that was never opened. Count your brackets.`;
      if (/forgot a comma/.test(msg)) return "Two things sit side by side with nothing between them. Items in a list or in brackets need a comma.";
      if (/Maybe you meant '=='/.test(msg)) return "One = stores a value. To compare two values, use two: ==.";
      if (/invalid syntax/.test(msg)) return "Python can't read this line. Look for a missing bracket, quote or colon, here or on the line above.";
      return null;

    case "TypeError":
      if ((m = msg.match(/can only concatenate str \(not "(\w+)"\) to str/)))
        return isNum(m[1])
          ? "You tried to glue text and a number with +. Turn the number into text first: str(5)."
          : `You tried to glue text and ${kind(m[1])} with +. Only text can be glued to text.`;
      if ((m = msg.match(/unsupported operand type\(s\) for (.+?): '(\w+)' and '(\w+)'/))) {
        const [, op, a, b] = m;
        if ((isNum(a) && b === "str") || (a === "str" && isNum(b)))
          return `${op} can't mix text and a number. Turn one into the other first: str(5) or int("5").`;
        if (a === "NoneType" || b === "NoneType") return `One side of ${op} is None. ${NONE_TIP}`;
        return `${op} doesn't work on ${kind(a)} and ${kind(b)}.`;
      }
      if ((m = msg.match(/'(\w+)' object is not iterable/)))
        return m[1] === "int"
          ? "A for loop can't go through a number. To repeat something n times, use range(n)."
          : `A for loop can't go through ${kind(m[1])}.`;
      if ((m = msg.match(/'(\w+)' object is not subscriptable/))) {
        if (m[1] === "NoneType") return `You used [ ] on None. ${NONE_TIP}`;
        if (KIND[m[1]] === "a function") return "Functions use round brackets: len(x), not len[x].";
        return `You used [ ] on ${kind(m[1])}. Only text and lists have items you can pick with [ ].`;
      }
      if (/'str' object does not support item assignment/.test(msg))
        return "Text can't be changed one character at a time. Use a list instead: guess = list(guess). check() takes a list too.";
      if ((m = msg.match(/(\w+)\(\) takes (\d+) positional arguments? but (\d+) (?:were|was) given/)))
        return `${m[1]}() takes ${m[2]} value${m[2] === "1" ? "" : "s"} in its brackets, but you gave it ${m[3]}.`;
      if ((m = msg.match(/(\w+)\(\) missing \d+ required positional arguments?: (.+)/)))
        return `${m[1]}() needs more values in its brackets. You left out ${m[2]}.`;
      if ((m = msg.match(/'(\w+)' object is not callable/))) {
        if (m[1] === "list") return "You put ( ) after a list. To pick an item, use square brackets: guess[0].";
        if (m[1] === "str") return "You put ( ) after some text. To pick a character, use square brackets: word[0].";
        if (isNum(m[1])) return "You put ( ) right after a number. To multiply, write *: 2 * (3 + 4).";
        return `You put ( ) after ${kind(m[1])}, which isn't a function.`;
      }
      if ((m = msg.match(/object of type '(\w+)' has no len\(\)/)))
        return `len() counts what is in text or a list. It can't count ${kind(m[1])}.`;
      return null;

    case "IndexError":
      if (/assignment index out of range/.test(msg)) return "That item doesn't exist yet. A list doesn't grow by itself: add to it with append().";
      if ((m = msg.match(/(list|string|tuple) index out of range/)))
        return `You asked for an item that isn't in the ${m[1] === "string" ? "text" : m[1]}. Counting starts at 0, so the last one is len(x) - 1.`;
      return null;

    case "ValueError":
      if ((m = msg.match(/^The lock has (\d+) characters; your guess has (\d+)/)) && Number(m[2]) > Number(m[1]))
        return "Your guess is too long. append() makes a list longer; code[0] = letter changes what is already in it.";
      if ((m = msg.match(/^The lock has (\d+) characters/)))
        return `Your guess needs exactly ${m[1]} characters: append to it while len(guess) < lock.length.`;
      if ((m = msg.match(/^The lock has (\d+) rows/)))
        return `Your guess needs exactly ${m[1]} rows: append a row to it while len(guess) < lock.number_of_rows.`;
      if ((m = msg.match(/^Every row has (\d+) characters/)))
        return `Every row needs exactly ${m[1]} characters: append to it while len(row) < lock.length.`;
      if ((m = msg.match(/invalid literal for int\(\) with base 10: (.+)/)))
        return `int() only turns digits into a number, and ${m[1]} isn't only digits.`;
      return null;

    case "AttributeError":
      if ((m = msg.match(/'(\w+)' object has no attribute '(\w+)'/))) {
        const [, t, attr] = m;
        if (t === "list" && attr === "join") return `join belongs to text, not lists. Write "".join(guess).`;
        if (t === "str" && attr === "append") return "Text can't append. Use a list, or glue text together with +.";
        if (t === "NoneType") return `This value is None, so it has no ${attr}. ${NONE_TIP}`;
        if (t === "Lock") return `The lock has no ${attr}. Type help(lock) to see what it has.`;
        return `${kind(t)[0].toUpperCase()}${kind(t).slice(1)} has no ${attr}. Check the spelling, and check this value is the kind you think.`;
      }
      return null;

    case "ZeroDivisionError":
      return "You divided by 0, which nobody can do. Check the number after the / or %.";

    case "KeyError":
      return `The dictionary has no key ${msg || "like that"}. Check the spelling, or add the key first.`;

    case "RecursionError":
      return "A function keeps calling itself and never stops. Give it a way out.";

    case "AlarmTriggered":
      return "Too many tries for this lock. Try the same character everywhere at once?";

    case "TooManySteps":
      return "Your program took too many steps. Is there a while loop that never stops?";

    case "RuntimeError":
      if (/input|keyboard/i.test(msg)) return `Nobody can type answers during a run. Write the value in your code: name = "Ada".`;
      return null;
  }
  return null;
}
