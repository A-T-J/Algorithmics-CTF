/*
 * The heist runtime, both halves:
 *  - PRELUDE: the Python that runs once at worker start-up (the lock, algobot and camera modules, sandbox, run_student).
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
/** every room there is, in the order you walk through them */
const ROOM_IDS: readonly string[] = ["room1", "room2", "room3", "room4"];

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
  for (let i = 0; i < lock.rows * lock.length; i++) out.push(cs[pick(cs.length)]);
  return out;
}

/** What Python's `_heist` module exposes. Only plain strings and numbers cross the bridge. */
export interface HeistApi {
  /** JSON: { words, rooms, room, at, connected, cameras, lock: { rows, length, alphabet, maxTries } or null }; rooms, at and connected as they are right now */
  info(): string;
  /** the guess row after row; "1011..." one digit per character, or "alarm:N", "away", "unconnected", "limit" or "len" */
  check(guess: string): string;
  tries(): number;
  robot(kind: string, arg?: unknown): void;
  /** put this camera on the player's screen: "all" or one of RunSpec.cameras */
  camera(view: string): void;
}

export interface HeistOutcome {
  opened: boolean;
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
  const max = spec.lock?.maxTries ?? null;
  const chars = spec.lock ? makeSecret(spec.lock, pick) : [];
  const found = chars.map(() => false);
  let tries = 0;
  let open = false;
  let dead = false;
  let deadTries = 0;
  let robotCalls = 0;
  let at = spec.at ?? "office";
  let connected = spec.connected ?? false;
  /** goto, connect and disconnect: they have a limit of their own, so a chatty program can still send him to the lock */
  let orders = 0;
  let view: string | null = null;                  // what this program put on the screen last
  let switches = 0;

  /** he is not in the room of this program's lock */
  const away = () => !!spec.room && at !== spec.room;

  /** the rooms goto() may go to now: once this program opens its lock, the room behind it too */
  const reach = () => {
    const next = open && spec.room ? ROOM_IDS[ROOM_IDS.indexOf(spec.room) + 1] : undefined;
    if (!spec.rooms) return null;
    return next && !spec.rooms.includes(next) ? [...spec.rooms, next] : spec.rooms;
  };

  const api: HeistApi = {
    info() {
      return JSON.stringify({
        words: spec.words ?? null,
        rooms: reach(),
        room: spec.room ?? null,
        at,
        connected,
        cameras: spec.cameras ?? null,
        lock:spec.lock && { rows: spec.lock.rows, length: spec.lock.length, alphabet: spec.lock.alphabet, maxTries: spec.lock.maxTries },
      });
    },
    check(guess) {
      if (!spec.lock) return "len";
      if (dead) return `alarm:${deadTries}`;
      // AlgoBot types on this keypad, so he has to be in its room and connected to it; this costs no try
      if (away()) return "away";
      if (!connected) return "unconnected";
      if (open) return "1".repeat(chars.length);
      const g = Array.from(String(guess));
      if (g.length !== chars.length) return "len";
      if (tries >= MAX_CHECKS) return "limit";
      if (max !== null && tries + 1 > max) {
        dead = true;
        deadTries = tries;
        emit({ k: "alarm", tries });
        return `alarm:${deadTries}`;
      }
      tries++;
      const right = g.map((c, i) => c === chars[i]);
      if (spec.sticky) {
        right.forEach((r, i) => { if (r) found[i] = true; });
        open = found.every(Boolean);
      } else {
        open = right.every(Boolean);
      }
      emit({ k: "check", guess: g.join(""), right, tries, opened: open });
      return right.map((r) => (r ? "1" : "0")).join("");
    },
    tries: () => tries,
    robot(kind, arg) {
      if (kind === "goto") {
        const room = String(arg);
        if (room === at || connected || orders >= MAX_ROBOT_CALLS || !reach()?.includes(room)) return;
        orders++;
        at = room;
        emit({ k: "robot", call: { kind: "goto", room } });
        return;
      }
      if (kind === "connect" || kind === "disconnect") {
        const on = kind === "connect";
        if (on === connected || (on && away()) || orders >= MAX_ROBOT_CALLS) return;
        orders++;
        connected = on;
        emit({ k: "robot", call: { kind } });
        return;
      }
      if (connected && (kind === "walk" || kind === "turn_left" || kind === "turn_right")) return;
      if (robotCalls >= MAX_ROBOT_CALLS) return;
      let call: RobotCall;
      if (kind === "say") call = { kind: "say", text: String(arg ?? "").slice(0, 120) };
      else if (kind === "face" && (FACES as readonly string[]).includes(String(arg))) call = { kind: "face", name: String(arg) as Face };
      else if (kind === "walk" && Number.isInteger(arg) && Math.abs(arg as number) <= 20) call = { kind: "walk", steps: arg as number };
      else if ((GESTURES as readonly string[]).includes(kind)) call = { kind: kind as Gesture };
      else return;
      robotCalls++;
      emit({ k: "robot", call });
    },
    camera(next) {
      if (next === view || switches >= MAX_ROBOT_CALLS) return;
      if (next !== "all" && !spec.cameras?.includes(next)) return;
      view = next;
      switches++;
      emit({ k: "camera", view: next });
    },
  };

  return {
    api,
    outcome: () => ({ opened: open, dead, checks: tries }),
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
_UNCONNECTED_MSG = "AlgoBot isn't connected to this lock. Connect him first: algobot.connect_to_lock()"
_HELD_MSG = "AlgoBot is connected to the lock{}, so he can't {}. Disconnect him first: algobot.disconnect_from_lock()"
_IMPORT_MSG = "AlgoBot only packed algobot, camera, lock, random, string, math and time."
_INPUT_MSG = ("AlgoBot can't hear you: there's no keyboard inside the vault. "
              "Put the value in a variable instead.")

_run = {"file": "", "alarm": None, "live": False, "stopped": False, "rooms": None, "cameras": None}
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

_LOCK_NAMES = ["number_of_rows", "length", "possible_characters", "max_tries", "tries_used", "check", "words"]
_OPTIONAL = {
    "words": "This lock has no words list.",
    "number_of_rows": "This lock is one list of characters, so it has no number_of_rows.",
}
# programs saved in the browser before the rename still say these
_RENAMED = {"ALPHABET": "possible_characters", "LENGTH": "length", "ROWS": "number_of_rows", "MAX_TRIES": "max_tries", "tries": "tries_used"}


def _is_row(x):
    return isinstance(x, str) or (isinstance(x, (list, tuple)) and all(isinstance(c, str) and len(c) == 1 for c in x))


class Lock:
    """The lock: a list of characters, or a list of rows. Type help(lock) to see how it works."""
    __slots__ = ("number_of_rows", "length", "possible_characters", "max_tries", "words")
    __name__ = "lock"

    def __init__(self, info, words):
        s = object.__setattr__
        if info["rows"] > 1:
            s(self, "number_of_rows", info["rows"])
        s(self, "length", info["length"])
        s(self, "possible_characters", list(info["alphabet"]))
        s(self, "max_tries", info["maxTries"])
        if words is not None:
            s(self, "words", list(words))

    @property
    def tries_used(self):
        return _heist.tries()

    def _text(self, guess):
        """The guess row after row, or an error that says what is wrong with it."""
        n, rows = self.length, getattr(self, "number_of_rows", None)
        if rows is None:
            if not _is_row(guess):
                raise TypeError('lock.check() wants a list of single characters, like ["A", "B"], or text like "AB".')
            if len(guess) != n:
                raise ValueError(f"The lock has {n} characters; your guess has {len(guess)}.")
            return "".join(guess)
        flat = isinstance(guess, (list, tuple)) and n > 1 and guess and all(isinstance(x, str) and len(x) == 1 for x in guess)
        if flat or not isinstance(guess, (list, tuple)) or not all(_is_row(row) for row in guess):
            raise TypeError(f'This lock has {rows} rows, so lock.check() wants a list of {rows} lists, like [["A", "B"], ["C", "D"]].')
        if len(guess) != rows:
            raise ValueError(f"The lock has {rows} rows; your guess has {len(guess)}.")
        for i, row in enumerate(guess):
            if len(row) != n:
                raise ValueError(f"Every row has {n} characters; guess[{i}] has {len(row)}.")
        return "".join("".join(row) for row in guess)

    def check(self, guess=None, *extra, **kw):
        _flush()
        if extra or kw:
            raise TypeError('lock.check() takes one guess, like lock.check(guess).')
        r = _heist.check(self._text(guess))
        if r == "away":
            raise RobotError(_away_msg(_now()))
        if r == "unconnected":
            raise RobotError(_UNCONNECTED_MSG)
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
        right = [c == "1" for c in r]
        if not hasattr(self, "number_of_rows"):
            return right
        return [right[i:i + self.length] for i in range(0, len(right), self.length)]

    def __setattr__(self, name, value):
        raise AttributeError("The lock's settings can't be changed from Python.")

    def __getattr__(self, name):
        if name in _RENAMED:
            raise AttributeError(f"lock.{name} is now called lock.{_RENAMED[name]}.")
        if name in _OPTIONAL:
            raise AttributeError(_OPTIONAL[name])
        close = difflib.get_close_matches(name, _LOCK_NAMES, n=1, cutoff=0.6)
        hint = f" Did you mean lock.{close[0]}?" if close else " Type help(lock) to see what it has."
        raise AttributeError(f'The lock has no "{name}".{hint}')

    def __dir__(self):
        return [x for x in _LOCK_NAMES if x not in _OPTIONAL or hasattr(self, x)]

    @property
    def __all__(self):
        return [x for x in dir(self) if x != "tries_used"]  # for "from lock import *": a copied number would never change

    def __repr__(self):
        shape = f"{self.number_of_rows} rows of {self.length}" if hasattr(self, "number_of_rows") else f"{self.length}"
        return f"<lock: {shape} characters, type help(lock) to see how it works>"

    __str__ = __repr__


class NoLock:
    """The lock module where there is nothing to open."""
    __slots__ = ()
    __name__ = "lock"
    __all__ = []

    def __getattr__(self, name):
        raise AttributeError("There is no lock here.")

    def __dir__(self):
        return []

    def __repr__(self):
        return "<lock: there is no lock here>"

    __str__ = __repr__


def _lock_manual(v):
    if isinstance(v, NoLock):
        return "There is no lock here."
    many = hasattr(v, "number_of_rows")
    mt = "no limit" if v.max_tries is None else v.max_tries
    lines = ["The lock is a list of rows, and every row is a list of characters." if many else "The lock is a list of characters."]
    if many:
        lines.append(f"  lock.number_of_rows       rows: {v.number_of_rows}")
    lines += [
        f"  lock.length               characters{' in every row' if many else ''}: {v.length}",
        f"  lock.possible_characters  characters it can use: {len(v.possible_characters)}",
        f"  lock.max_tries            tries before the alarm: {mt}",
        "  lock.tries_used           tries used so far",
        "  lock.check(guess)",
        "      True or False for every character,",
        "      like [[True, False], [False, True]]" if many else "      like [True, False, True]",
    ]
    if hasattr(v, "words"):
        lines.append("  lock.words                words ADAM uses, most used first")
    return "\n".join(lines)


# ---------------------------------------------------------------- the robot

_GESTURES = ["wave", "dance", "jump", "yes", "no", "thumbs_up", "punch", "sit", "fall",
             "turn_left", "turn_right"]
_FACES = ["normal", "angry", "sad", "surprised"]
_ROBOT_NAMES = _GESTURES + ["say", "face", "walk", "connect_to_lock", "disconnect_from_lock"]
_ROOMS = ("room1", "room2", "room3", "room4")
_TURNS = ("turn_left", "turn_right")


def _robot_names():
    return (["goto"] if _run["rooms"] else []) + _ROBOT_NAMES


_ROBOT_MANUAL = "\n".join([
    "At a lock:",
    "  algobot.connect_to_lock()       before lock.check()",
    "  algobot.disconnect_from_lock()  before he can leave",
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


def _now():
    """Where he is, what is open and whether he is connected, at this moment of the program."""
    return json.loads(_heist.info())


def _away_msg(now):
    """He is not in the room of this program's lock: what brings him here."""
    if now["connected"]:
        return (f"AlgoBot is still connected to the lock in {now['at']}. Disconnect him with "
                f"algobot.disconnect_from_lock(), then send him here: algobot.goto(\"{now['room']}\")")
    return f"AlgoBot isn't at this lock. Send him here first: algobot.goto(\"{now['room']}\")"


def _gesture(name):
    def move(self, *args, **kwargs):
        if args or kwargs:
            raise RobotError(f"algobot.{name}() doesn't need anything in the brackets.")
        if name in _TURNS and _now()["connected"]:
            raise RobotError(_HELD_MSG.format("", "turn"))
        _send(name)
    move.__name__ = move.__qualname__ = name
    return move


class AlgoBot:
    """AlgoBot, the robot you are programming. Type help(algobot) to see what he can do."""
    __slots__ = ()

    @property
    def __all__(self):
        return _robot_names()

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
        if _now()["connected"]:
            raise RobotError(_HELD_MSG.format("", "walk"))
        _send("walk", a)

    def goto(self, *args, **kwargs):
        now = _now()
        rooms = now["rooms"]
        if not rooms:
            return self.__getattr__("goto")
        furthest = max(rooms)
        if kwargs or len(args) != 1 or not isinstance(args[0], str):
            raise RobotError(f'algobot.goto() needs the name of a room, in quotes: algobot.goto("{furthest}").')
        room = args[0].strip().lower().replace(" ", "")
        if room != now["at"] and room not in rooms:
            if room not in _ROOMS:
                raise RobotError(f'AlgoBot doesn\'t know a room called "{args[0]}". Try algobot.goto("{furthest}").')
            if now["at"] == "office" and furthest == "room1":
                raise RobotError(f'{room} is still locked. Start with algobot.goto("room1").')
            raise RobotError(f"{room} is still locked. Open room {furthest[-1]} first.")
        if room != now["at"] and now["connected"]:
            raise RobotError(_HELD_MSG.format(f" in {now['at']}", "leave"))
        _send("goto", room)

    # both do nothing when there is nothing to do, so that a program can start with them every time it runs
    def connect_to_lock(self, *args, **kwargs):
        if args or kwargs:
            raise RobotError("algobot.connect_to_lock() doesn't need anything in the brackets. He connects to the lock of the room he is in.")
        now = _now()
        if now["rooms"] and now["at"] == "office":
            raise RobotError(f"There is no lock in the office. Send AlgoBot to a room first: algobot.goto(\"{now['room'] or max(now['rooms'])}\")")
        if now["room"] and now["at"] != now["room"]:
            raise RobotError(_away_msg(now))
        _send("connect")

    def disconnect_from_lock(self, *args, **kwargs):
        if args or kwargs:
            raise RobotError("algobot.disconnect_from_lock() doesn't need anything in the brackets.")
        _send("disconnect")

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
        close = difflib.get_close_matches(name.lower(), _robot_names(), n=1, cutoff=0.6)
        hint = f" Did you mean algobot.{close[0]}()?" if close else " Type help(algobot) to see what he can do."
        raise RobotError(f'AlgoBot doesn\'t know how to "{name}".{hint}')

    def __setattr__(self, name, value):
        raise RobotError("AlgoBot's parts can't be changed from Python. Use his functions, like algobot.dance().")

    def __dir__(self):
        return _robot_names()

    def __repr__(self):
        return "<AlgoBot: type help(algobot) to see what he can do>"

    __str__ = __repr__


for _g in _GESTURES:
    setattr(AlgoBot, _g, _gesture(_g))


# ---------------------------------------------------------------- the cameras

class Camera:
    """The security cameras on your screen. Type help(camera) to see how to pick one."""
    __slots__ = ()
    __name__ = "camera"
    __all__ = ["show"]

    def show(self, *args, **kwargs):
        cameras = _run["cameras"]
        if not cameras:
            raise RobotError("The room cameras aren't connected yet. They come on once AlgoBot is in room1.")
        example = f'camera.show("{cameras[0]}") or camera.show("all")'
        if kwargs or len(args) != 1 or not isinstance(args[0], str):
            raise RobotError(f"camera.show() needs the name of a camera, in quotes: {example}.")
        view = args[0].strip().lower().replace(" ", "")
        if view != "all" and view not in cameras:
            raise RobotError(f'There is no camera called "{args[0]}". Try {example}.')
        _flush()
        _heist.camera(view)

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        raise AttributeError(f'The camera has no "{name}". Use camera.show(), like camera.show("all").')

    def __setattr__(self, name, value):
        raise AttributeError("The camera can't be changed from Python. Use camera.show().")

    def __dir__(self):
        return ["show"]

    def __repr__(self):
        return "<camera: type help(camera) to see how to pick one>"

    __str__ = __repr__


def _camera_manual():
    cameras = _run["cameras"]
    if not cameras:
        return "The room cameras aren't connected yet."
    lines = ["The security cameras on your screen."]
    lines += [f'  camera.show("{name}")'.ljust(24) + "  one camera, filling the screen" for name in cameras]
    lines.append('  camera.show("all")'.ljust(24) + "  all of them at once")
    lines.append("Your screen stays like that until you change it.")
    return "\n".join(lines)


# ---------------------------------------------------------------- the sandbox

_ALLOWED = frozenset({"random", "string", "math", "time", "itertools", "collections"})
_real_import = builtins.__import__
_modules = {}  # algobot, camera and lock, new for every run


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
        rooms = _run["rooms"]
        goto = f'  algobot.goto("{max(rooms)}")  to a room whose door is open\n' if rooms else ""
        print(_ROBOT_MANUAL.replace("Useful:\n", "Useful:\n" + goto))
    elif isinstance(thing, (Lock, NoLock)):
        print(_lock_manual(thing))
    elif isinstance(thing, Camera):
        print(_camera_manual())
    elif thing is None:
        print("Try help(algobot), help(camera) or help(lock), after you import them.")
    else:
        real = getattr(builtins, "help", None)
        try:
            real(thing)
        except BaseException:
            print("No manual for that. Try help(algobot), help(camera) or help(lock).")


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
    _run["cameras"] = info["cameras"]
    _modules.update(algobot=AlgoBot(), camera=Camera(), lock=Lock(info["lock"], info["words"]) if info["lock"] else NoLock())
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
