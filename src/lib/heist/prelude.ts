/*
 * The heist runtime, both halves:
 *  - PRELUDE: the Python that runs once at worker start-up (the lock and algobot modules, sandbox, run_student).
 *  - createHeistRun(): the JavaScript half of one run. It makes the secrets and counts the tries
 *    in a closure, and its `api` is what Python sees as the `_heist` module.
 * No runtime imports, so the worker and a plain Node test can both load this file.
 */
import type { Face, Gesture, LockSpec, RobotCall, RunEvent, RunSpec } from "./protocol";

export const MAX_CHECKS = 20_000;
export const MAX_ROBOT_CALLS = 200;
export const MAX_JUMPS = 5_000_000;

const GESTURES: readonly Gesture[] = ["wave", "dance", "jump", "yes", "no", "thumbs_up", "punch", "sit", "fall", "turn_left", "turn_right"];
const FACES: readonly Face[] = ["normal", "angry", "sad", "surprised"];

/** A uniform random index in [0, n), from crypto.getRandomValues with rejection sampling. */
export function randomIndex(n: number): number {
  if (!(n >= 1)) throw new Error("randomIndex: empty range");
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

/** A fresh secret for one lock, as an array of characters (code points). */
export function makeSecret(lock: LockSpec, pick: (n: number) => number = randomIndex): string[] {
  if (lock.secret.kind === "pool") {
    const pool = lock.secret.pool;
    if (!pool.length) throw new Error("lock has an empty sentence pool");
    return Array.from(pool[pick(pool.length)]);
  }
  const cs = Array.from(lock.secret.charset);
  const out: string[] = [];
  for (let i = 0; i < lock.length; i++) out.push(cs[pick(cs.length)]);
  return out;
}

/** What Python's `_heist` module exposes. Only plain strings and numbers cross the bridge. */
export interface HeistApi {
  /** JSON: { multi, words, locks: [{ length, alphabet, maxTries }] } */
  info(): string;
  /** "1011..." one digit per place, or "alarm:N", "limit" or "len" */
  check(lock: number, guess: string): string;
  tries(lock: number): number;
  robot(kind: string, arg?: unknown): void;
}

export interface HeistOutcome {
  allOpen: boolean;
  /** the alarm went off (even if Python swallowed the exception) */
  dead: boolean;
  /** checks that cost a try */
  checks: number;
}

export interface HeistRun {
  api: HeistApi;
  outcome(): HeistOutcome;
}

/** One run's vault: secrets and counters live only in this closure. */
export function createHeistRun(spec: RunSpec, emit: (e: RunEvent) => void, pick: (n: number) => number = randomIndex): HeistRun {
  const locks = spec.locks.map((l) => {
    const chars = makeSecret(l, pick);
    return { chars, max: l.maxTries, tries: 0, open: false, found: chars.map(() => false) };
  });
  let dead = false;
  let deadTries = 0;
  let checks = 0;
  let robotCalls = 0;

  const api: HeistApi = {
    info() {
      return JSON.stringify({
        multi: spec.multi,
        words: spec.words ?? null,
        rooms: spec.rooms ?? null,
        locks: spec.locks.map((l, i) => ({ length: locks[i].chars.length, alphabet: l.alphabet, maxTries: l.maxTries })),
      });
    },
    check(n, guess) {
      const L = locks[n];
      if (!L) return "len";
      if (dead) return `alarm:${deadTries}`;
      if (L.open) return "1".repeat(L.chars.length);
      const g = Array.from(String(guess));
      if (g.length !== L.chars.length) return "len";
      if (checks >= MAX_CHECKS) return "limit";
      if (L.max !== null && L.tries + 1 > L.max) {
        dead = true;
        deadTries = L.tries;
        emit({ k: "alarm", lock: n, tries: L.tries });
        return `alarm:${deadTries}`;
      }
      L.tries++;
      checks++;
      const right = g.map((c, i) => c === L.chars[i]);
      let opened: boolean;
      if (spec.sticky) {
        right.forEach((r, i) => { if (r) L.found[i] = true; });
        opened = L.found.every(Boolean);
      } else {
        opened = right.every(Boolean);
      }
      if (opened) L.open = true;
      emit({ k: "check", lock: n, guess: g.join(""), right, tries: L.tries, opened });
      return right.map((r) => (r ? "1" : "0")).join("");
    },
    tries(n) {
      return locks[n]?.tries ?? 0;
    },
    robot(kind, arg) {
      if (robotCalls >= MAX_ROBOT_CALLS) return;
      let call: RobotCall;
      if (kind === "say") call = { kind: "say", text: String(arg ?? "").slice(0, 120) };
      else if (kind === "face" && (FACES as readonly string[]).includes(String(arg))) call = { kind: "face", name: String(arg) as Face };
      else if (kind === "goto" && spec.rooms?.includes(String(arg))) call = { kind: "goto", room: String(arg) };
      else if (kind === "walk" && Number.isInteger(arg) && Math.abs(arg as number) <= 20) call = { kind: "walk", steps: arg as number };
      else if ((GESTURES as readonly string[]).includes(kind)) call = { kind: kind as Gesture };
      else return;
      robotCalls++;
      emit({ k: "robot", call });
    },
  };

  return {
    api,
    outcome: () => ({ allOpen: locks.length > 0 && locks.every((l) => l.open), dead, checks }),
  };
}

/** The Python prelude. Runs once per worker; run_student(src, file) runs one program. */
export const PRELUDE: string = String.raw`
import sys, types, json, linecache, traceback, builtins, difflib, signal, time
import pyodide_js
import _heist


class AlarmTriggered(BaseException):
    """The alarm went off. A BaseException, so 'except Exception' can't catch it."""


class TooManySteps(BaseException):
    """A runaway loop."""


class Stopped(BaseException):
    """The page's Stop key, or its 15 s watchdog."""


class RobotError(Exception):
    """A friendly mistake: shown as 'Line N: message' with no traceback."""


for _c in (AlarmTriggered, TooManySteps, RobotError):
    _c.__module__ = "builtins"

_STEPS_MSG = ("Stopped: your loop went round 5,000,000 times without finishing. "
              "Does something inside the loop change, so the loop can end?")
_LIMIT_MSG = ("Stopped: your program checked the vault 20,000 times without finishing. "
              "Does something inside the loop change, so the loop can end?")
_ALARM_MSG = "ALARM! The alarm went off after {} tries. Fix your code and press F5."
_IMPORT_MSG = "AlgoBot only packed algobot, lock, random, string, math and time."
_INPUT_MSG = ("AlgoBot can't hear you: there's no keyboard inside the vault. "
              "Put the value in a variable instead.")

_run = {"file": "", "alarm": None, "live": False, "stopped": False, "rooms": None}
# set once the alarm, the check limit or a Stop trips: every later loop step raises it again,
# so a bare except inside a loop cannot keep the program going
_halt = []


def _flush():
    try:
        sys.stdout.flush()
    except Exception:
        pass


def _student_line():
    f = sys._getframe(1)
    while f is not None:
        if f.f_code.co_filename == _run["file"]:
            return f.f_lineno
        f = f.f_back
    return None


# ---------------------------------------------------------------- the vault

_LOCK_NAMES = ["LENGTH", "ALPHABET", "MAX_TRIES", "tries", "check", "WORDS"]


class Lock:
    """A keypad. Type help(lock) to see how it works."""
    __slots__ = ("_n", "LENGTH", "ALPHABET", "MAX_TRIES", "WORDS")
    __name__ = "lock"

    def __init__(self, n, info, words):
        s = object.__setattr__
        s(self, "_n", n)
        s(self, "LENGTH", info["length"])
        s(self, "ALPHABET", list(info["alphabet"]))
        s(self, "MAX_TRIES", info["maxTries"])
        if words is not None:
            s(self, "WORDS", list(words))

    @property
    def tries(self):
        return _heist.tries(self._n)

    def check(self, guess=None, *extra, **kw):
        _flush()
        if extra or kw:
            raise TypeError('lock.check() takes one guess, like lock.check("AB12").')
        if isinstance(guess, str):
            text = guess
        elif isinstance(guess, (list, tuple)) and all(isinstance(c, str) and len(c) == 1 for c in guess):
            text = "".join(guess)
        else:
            raise TypeError('lock.check() wants text like "AB12", or a list of single characters.')
        n = self.LENGTH
        if len(text) != n:
            raise ValueError(f"The keypad has {n} places; your guess has {len(text)}.")
        r = _heist.check(self._n, text)
        if r.startswith("alarm"):
            msg = _ALARM_MSG.format(r.split(":")[1])
            if _run["alarm"] is None:
                _run["alarm"] = (_student_line(), msg)
                _halt.append((AlarmTriggered, msg))
            raise AlarmTriggered(msg)
        if r == "limit":
            if not _halt:
                _halt.append((TooManySteps, _LIMIT_MSG))
            raise TooManySteps(_LIMIT_MSG)
        if r == "len":
            raise ValueError(f"The keypad has {n} places; your guess has {len(text)}.")
        return [c == "1" for c in r]

    def __setattr__(self, name, value):
        raise AttributeError("The lock's settings can't be changed from Python.")

    def __getattr__(self, name):
        if name == "WORDS":
            raise AttributeError("This lock has no WORDS list.")
        close = difflib.get_close_matches(name, _LOCK_NAMES, n=1, cutoff=0.6)
        hint = f" Did you mean lock.{close[0]}?" if close else " Type help(lock) to see what it has."
        raise AttributeError(f'The lock has no "{name}".{hint}')

    def __dir__(self):
        return [x for x in _LOCK_NAMES if x != "WORDS" or hasattr(self, "WORDS")]

    @property
    def __all__(self):
        return [x for x in dir(self) if x != "tries"]  # for "from lock import *": a copied number would never change

    def __repr__(self):
        return f"<keypad: {self.LENGTH} places, type help(lock) to see how it works>"

    __str__ = __repr__


class Vault:
    """The lock module of a room with several locks, in lock.LOCKS."""
    __slots__ = ("LOCKS", "WORDS")
    __name__ = "lock"

    def __init__(self, locks, words):
        object.__setattr__(self, "LOCKS", locks)
        if words is not None:
            object.__setattr__(self, "WORDS", list(words))

    def __setattr__(self, name, value):
        raise AttributeError("The lock's settings can't be changed from Python.")

    def __getattr__(self, name):
        if name == "WORDS":
            raise AttributeError("This lock has no WORDS list.")
        if name in _LOCK_NAMES:
            raise AttributeError(f"This room has {len(self.LOCKS)} locks, so lock has no {name} of its own. "
                                 f"Use lock.LOCKS[0].{name}, one lock at a time.")
        raise AttributeError(f'The lock has no "{name}". Type help(lock) to see what it has.')

    def __dir__(self):
        return ["LOCKS"] + (["WORDS"] if hasattr(self, "WORDS") else [])

    @property
    def __all__(self):
        return dir(self)

    def __repr__(self):
        return f"<lock: {len(self.LOCKS)} locks, type help(lock) to see how it works>"

    __str__ = __repr__


def _make_vault(info):
    words = info["words"]
    locks = [Lock(i, l, words) for i, l in enumerate(info["locks"])]
    if info["multi"]:
        return Vault(locks, words)
    return locks[0]


def _vault_manual(v):
    if isinstance(v, Vault):
        lines = [
            f"This room has {len(v.LOCKS)} locks, one per floor, in lock.LOCKS.",
            "  floor = lock.LOCKS[0]",
            "  floor.LENGTH      places on its keypad",
            "  floor.ALPHABET    the characters it can use",
            "  floor.MAX_TRIES   tries before the alarm",
            "  floor.tries       tries used so far",
            "  floor.check(guess)",
            "      one True/False per place,",
            "      like [True, False, True]",
        ]
    else:
        mt = "no limit" if v.MAX_TRIES is None else v.MAX_TRIES
        lines = [
            "The lock's keypad:",
            f"  lock.LENGTH      places on the keypad: {v.LENGTH}",
            f"  lock.ALPHABET    characters it can use: {len(v.ALPHABET)}",
            f"  lock.MAX_TRIES   tries before the alarm: {mt}",
            "  lock.tries       tries used so far",
            "  lock.check(guess)",
            "      one True/False per place,",
            "      like [True, False, True]",
        ]
    if hasattr(v, "WORDS"):
        lines.append("  lock.WORDS       words ADAM uses, most used first")
    return "\n".join(lines)


# ---------------------------------------------------------------- the robot

_GESTURES = ["wave", "dance", "jump", "yes", "no", "thumbs_up", "punch", "sit", "fall",
             "turn_left", "turn_right"]
_FACES = ["normal", "angry", "sad", "surprised"]
_ROBOT_NAMES = _GESTURES + ["say", "face", "walk"]

_ROBOT_MANUAL = "\n".join([
    "Useful:",
    "  algobot.walk(3)        steps, from -20 to 20",
    "  algobot.turn_left()    algobot.turn_right()",
    "Just for fun:",
    "  algobot.wave()         algobot.dance()",
    "  algobot.jump()         algobot.sit()",
    "  algobot.yes()          algobot.no()",
    "  algobot.thumbs_up()    algobot.punch()",
    "  algobot.fall()",
    '  algobot.say("Hi!")     a speech bubble',
    '  algobot.face("sad")    normal, angry, sad, surprised',
])


def _send(kind, arg=None):
    _flush()
    _heist.robot(kind, arg)


def _gesture(name):
    def move(self, *args, **kwargs):
        if args or kwargs:
            raise RobotError(f"algobot.{name}() doesn't need anything in the brackets.")
        _send(name)
    move.__name__ = move.__qualname__ = name
    return move


class AlgoBot:
    """AlgoBot, the robot you are programming. Type help(algobot) to see what he can do."""
    __slots__ = ()
    __all__ = _ROBOT_NAMES

    def walk(self, *args, **kwargs):
        base = "algobot.walk() needs a whole number of steps, like algobot.walk(3)."
        if kwargs or len(args) != 1:
            raise RobotError(base)
        a = args[0]
        if isinstance(a, str):
            raise RobotError(base + " Numbers go without quotes.")
        if isinstance(a, float):
            raise RobotError(base + f" {a} is not a whole number.")
        if type(a) is not int:
            raise RobotError(base)
        if not -20 <= a <= 20:
            raise RobotError(f"algobot.walk() can go from -20 to 20 steps; you asked for {a}.")
        _send("walk", a)

    def goto(self, *args, **kwargs):
        rooms = _run["rooms"]
        if not rooms:
            return self.__getattr__("goto")
        if kwargs or len(args) != 1 or not isinstance(args[0], str):
            raise RobotError(f'algobot.goto() needs the name of a room, in quotes: algobot.goto("{rooms[0]}").')
        room = args[0].strip().lower().replace(" ", "")
        if room not in rooms:
            if room in ("room1", "room2", "room3", "room4"):
                raise RobotError(f'{room} is still locked. Start with algobot.goto("{rooms[0]}").')
            raise RobotError(f'AlgoBot doesn\'t know a room called "{args[0]}". Try algobot.goto("{rooms[0]}").')
        _send("goto", room)

    def say(self, *args, **kwargs):
        if kwargs or len(args) != 1:
            raise RobotError('algobot.say() needs one thing to say, like algobot.say("Hello").')
        _send("say", str(args[0])[:120])

    def face(self, *args, **kwargs):
        name = str(args[0]).strip().lower() if len(args) == 1 and not kwargs else ""
        if name not in _FACES:
            raise RobotError('algobot.face() knows these faces: "normal", "angry", "sad", "surprised". '
                             'Like algobot.face("angry").')
        _send("face", name)

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        close = difflib.get_close_matches(name.lower(), _ROBOT_NAMES, n=1, cutoff=0.6)
        hint = f" Did you mean algobot.{close[0]}()?" if close else " Type help(algobot) to see what he can do."
        raise RobotError(f'AlgoBot doesn\'t know how to "{name}".{hint}')

    def __setattr__(self, name, value):
        raise RobotError("AlgoBot's parts can't be changed from Python. Use his functions, like algobot.dance().")

    def __dir__(self):
        return list(_ROBOT_NAMES)

    def __repr__(self):
        return "<AlgoBot: type help(algobot) to see what he can do>"

    __str__ = __repr__


for _g in _GESTURES:
    setattr(AlgoBot, _g, _gesture(_g))


# ---------------------------------------------------------------- the sandbox

_ALLOWED = frozenset({"random", "string", "math", "time", "itertools", "collections"})
_real_import = builtins.__import__
_modules = {}  # algobot and lock, new for every run


def _guarded_import(name, globals=None, locals=None, fromlist=(), level=0):
    if level == 0 and name in _modules:
        return _modules[name]
    if name.lower() in _modules:
        raise ImportError(f"Python cares about capital letters. Write it like this: import {name.lower()}")
    if level != 0 or name.split(".")[0] not in _ALLOWED:
        raise ImportError(_IMPORT_MSG)
    return _real_import(name, globals, locals, fromlist, level)


def _no_input(*args, **kwargs):
    raise RuntimeError(_INPUT_MSG)


def _help(thing=None, *args, **kwargs):
    _flush()
    if isinstance(thing, AlgoBot):
        print(_ROBOT_MANUAL)
    elif isinstance(thing, (Lock, Vault)):
        print(_vault_manual(thing))
    elif thing is None:
        print("Try help(algobot) or help(lock), after you import them.")
    else:
        real = getattr(builtins, "help", None)
        try:
            real(thing)
        except BaseException:
            print("No manual for that. Try help(algobot) or help(lock).")


# ---------------------------------------------------------------- errors

def _keep_student(tb, fn):
    frames = []
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == fn:
            frames.append(tb)
        tb = tb.tb_next
    new = None
    for t in reversed(frames):
        new = types.TracebackType(new, t.tb_frame, t.tb_lasti, t.tb_lineno)
    return new


def _clean_chain(e, fn, seen=None):
    seen = seen if seen is not None else set()
    while e is not None and id(e) not in seen:
        seen.add(id(e))
        e.__traceback__ = _keep_student(e.__traceback__, fn)
        if e.__cause__ is not None:
            _clean_chain(e.__cause__, fn, seen)
        e = e.__context__


def _last_line(tb, fn):
    line = None
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == fn:
            line = tb.tb_lineno
        tb = tb.tb_next
    return line


_FRIENDLY = (RobotError, AlarmTriggered, TooManySteps)


def _report(e):
    fn = _run["file"]
    if isinstance(e, SyntaxError):
        line = e.lineno if e.filename == fn else None
        message = e.msg
    elif isinstance(e, AlarmTriggered) and _run["alarm"] is not None:
        line, message = _run["alarm"]
    else:
        line = _last_line(e.__traceback__, fn)
        message = str(e)
    if isinstance(e, TooManySteps):
        kind = "steps"
    elif isinstance(e, AlarmTriggered):
        kind = "alarm"
    else:
        kind = "error"
    _flush()
    if isinstance(e, _FRIENDLY):
        sys.stderr.write((f"Line {line}: {message}" if line else message) + "\n")
    else:
        _clean_chain(e, fn)
        sys.stderr.write("".join(traceback.format_exception(e)))
    sys.stderr.flush()
    return {"type": type(e).__name__, "message": message, "line": line, "kind": kind}


# ---------------------------------------------------------------- running

_M = sys.monitoring
_TOOL = _M.PROFILER_ID
try:
    _M.use_tool_id(_TOOL, "algoheist")
except ValueError:
    pass


# ---------------------------------------------------------------- stop
# No message can reach the worker while Python runs, so the page writes SIGINT into a shared byte
# (runner.ts), again and again until the run is over. The handler raises nothing itself: that could
# land in the vault's own code, or be eaten by one except. Instead, from then on every loop step and
# every function call in the student's file raises, until the program has ended.

def _on_call(code_obj, offset):
    if code_obj.co_filename != _run["file"]:
        return _M.DISABLE
    if _halt:
        raise _halt[0][0](_halt[0][1])


def _on_sigint(signum, frame):
    if _run["live"] and not _run["stopped"]:
        _run["stopped"] = True
        _halt.insert(0, (Stopped, ""))
        # calls as well as loops: endless recursion has no loop step
        _M.register_callback(_TOOL, _M.events.PY_START, _on_call)
        _M.set_events(_TOOL, _M.events.JUMP | _M.events.PY_START)


signal.signal(signal.SIGINT, _on_sigint)

_unraisable = sys.unraisablehook


def _on_unraisable(u):
    # a Stop inside __del__ or a closing generator would print a traceback
    if not _run["stopped"]:
        _unraisable(u)


sys.unraisablehook = _on_unraisable

_nap = time.sleep


def sleep(seconds, /):
    # a long sleep can't be interrupted, so nap in short steps and look for Stop in between
    if not (isinstance(seconds, (int, float)) and seconds > 0):
        return _nap(seconds)
    end = time.monotonic() + seconds
    while (left := end - time.monotonic()) > 0:
        _nap(min(left, 0.05))
        pyodide_js.checkInterrupt()
        if _run["stopped"]:
            raise Stopped()


time.sleep = sleep


# ---------------------------------------------------------------- one program

def run_student(src, fn, max_jumps=5_000_000):
    """Runs one program. Returns "" or a JSON error {type, message, line, kind}."""
    _run["file"] = fn
    _run["alarm"] = None
    _run["stopped"] = False
    _halt.clear()
    linecache.cache[fn] = (len(src), None, src.splitlines(True), fn)
    info = json.loads(_heist.info())
    _run["rooms"] = info["rooms"]
    _modules.update(algobot=AlgoBot(), lock=_make_vault(info))
    safe = dict(vars(builtins))
    safe.update(__import__=_guarded_import, input=_no_input, help=_help)
    ns = {"__name__": "__main__", "__builtins__": safe}
    result = None
    try:
        try:
            code = compile(src, fn, "exec", dont_inherit=True)
        except (SyntaxError, ValueError) as e:
            result = _report(e)
            return json.dumps(result)

        jumps = 0

        def on_jump(code_obj, src_offset, dst_offset):
            nonlocal jumps
            if code_obj.co_filename != fn:
                return _M.DISABLE
            jumps += 1
            if jumps > max_jumps:
                raise TooManySteps(_STEPS_MSG)
            if _halt:
                raise _halt[0][0](_halt[0][1])

        _M.register_callback(_TOOL, _M.events.JUMP, on_jump)
        _M.set_events(_TOOL, _M.events.JUMP)
        try:
            _run["live"] = True
            exec(code, ns)
        except SystemExit:
            pass
        except BaseException as e:
            try:
                if not _run["stopped"]:
                    result = _report(e)
            except Stopped:
                pass  # Stop came while the report was running the student's own __str__
        finally:
            _run["live"] = False
            _M.set_events(_TOOL, 0)
            _M.register_callback(_TOOL, _M.events.JUMP, None)
            _M.register_callback(_TOOL, _M.events.PY_START, None)

        if _run["stopped"]:
            # nothing to report: the page said "Stopped" when the key was pressed
            return json.dumps({"type": "Stopped", "message": "", "line": None, "kind": "stopped"})
        if _run["alarm"] is not None and (result is None or result["kind"] != "alarm"):
            # the program swallowed the alarm; it still went off
            line, msg = _run["alarm"]
            _flush()
            sys.stderr.write((f"Line {line}: {msg}" if line else msg) + "\n")
            result = {"type": "AlarmTriggered", "message": msg, "line": line, "kind": "alarm"}
        return json.dumps(result) if result else ""
    finally:
        _flush()
        try:
            sys.stderr.flush()
        except Exception:
            pass
`;
