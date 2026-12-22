# ALGO HEIST: how the CTF works

A plan, written on 20 December 2026. Nothing in it is built yet.

It was put together from four separate research passes (puzzles, the Python runtime, the robot, and the backend). Each one was checked against the real code and the two course exports:
- Try counts were simulated, and every student solution was run 300 times against a mock vault. The scripts are in [dev/puzzle-sims/](../dev/puzzle-sims/).
- Interpreter sizes, start-up times and error messages were measured with the real npm packages on the dev machine.
- The robot's clips, faces and reach were read from `algobot.glb` with three.js.

**How to read it.** Part 0 is the whole plan on one page, plus the decisions only you can make. Parts 1 to 4 are the detail, each with several options and a recommendation. Where two parts disagreed, section 0.6 says which way I went, and a short note at the top of each part points to it. Section numbers inside a part ("§5") refer to that part.

## Contents

- [Part 0. The plan on one page](#part-0-the-plan-on-one-page)
  - [0.1 How the puzzle works](#01-how-the-puzzle-works)
  - [0.2 How difficulty changes](#02-how-difficulty-changes)
  - [0.3 How Python runs: template or library?](#03-how-python-runs-template-or-library)
  - [0.4 The robot's functions](#04-the-robots-functions)
  - [0.5 One press of F5, start to finish](#05-one-press-of-f5-start-to-finish)
  - [0.6 Where the parts disagreed, and what I picked](#06-where-the-parts-disagreed-and-what-i-picked)
  - [0.7 Build order](#07-build-order)
  - [0.8 Decisions for you](#08-decisions-for-you)
- [Part 1. Puzzles and difficulty](#part-1-puzzles-and-difficulty)
- [Part 2. Running Python in the browser](#part-2-running-python-in-the-browser)
- [Part 3. The robot API](#part-3-the-robot-api)
- [Part 4. Events, flags, scoring and cheating](#part-4-events-flags-scoring-and-cheating)

---

## Part 0. The plan on one page

### 0.1 How the puzzle works

Every lock works the same way. AlgoBot types a guess, and the lock says, for each place, whether it is right:

```python
result = vault.check("A7#Q2!")
print(result)    # [True, False, False, True, False, False]
```

One try tests one character per place, but it tests **every place at once**. That fact is the whole game. The rooms get harder because each one adds a constraint that breaks the program from the room before:

| Room | What stops the old program | What students discover |
|---|---|---|
| 0 Visitor badge (new warm-up) | nothing: it is solved by hand | `vault.check` and `robot.*` |
| 1 Front door | the code changes on every Run | a loop finds it for me |
| 2 Laser hall | a tries budget about 8 times smaller than trying one place at a time | try the same character in every place at once |
| 3 Elevator | 10 locks, each with its own small budget | a loop around my loop (Level 2: one function for any lock) |
| 4 ADAM's vault | a budget smaller than the alphabet | use the clue: shrink the alphabet, or give each place its own list |

The numbers behind it (Part 1 §2):
- Trying one place at a time costs about L × |A| / 2 tries, where L is the number of places and |A| the number of possible characters. Trying the same character in every place costs |A| + 1, whatever the length, and no strategy beats that for a random code.
- So **the code length is what separates the two**. In the laser hall (16 places, 95 characters) it is about 770 tries against 96.
- Each budget is the intended solution's worst case plus a few spare tries. The previous room's program passes less than 1 run in 10,000, and in most rooms less than 1 in a billion.

Three rules make this work for beginners:
- **A new code on every Run (rooms 1 to 4).** Without it, a student can solve the lock by hand over several runs, or print what they found and hard-code it. With it, only a complete program wins, sharing codes between teams is useless, and debugging costs nothing.
- **Senior 1 code uses only Senior 1 ideas.** The Senior 1 export never teaches `range`, `return`, `break`, `join` or string indexing, and today's starters in `tasks.ts` use some of those. So `vault.check` accepts a list and returns a list of `True`/`False`. Once a lock is open, more checks are free, so Senior 1 programs never need `break`.
- **The alarm ends the run, and the vault stays dead for the rest of it.** Level 2 has learned `try/except`, and this way catching the alarm gains nothing.

The elevator's "60 seconds" becomes **a per-floor tries budget**: 15 tries, shown as 60 s on a keypad clock at 4 s per try. A real clock measures nothing, because the whole program runs in under a second.

### 0.2 How difficulty changes

Difficulty moves on three axes (Part 1 §6 and §7):

1. **Within an event, room 0 to room 4.** Each room adds one idea (the table above). The numbers grow, but the idea is what gets harder.
2. **Between the two groups.** Same rooms and story.
   - Senior 1 gets list-only code, fuller starters, ten identical elevator floors, and "shrink the alphabet" in the safe.
   - Level 2 gets longer codes, less slack, ten *different* elevator floors (forcing one function with `return`), and a separate list per place in the safe.
3. **Between events.** The host picks **Easy / Normal / Hard** on `/host`. That makes six presets (S1/L2 × 3). Each is a small data object (`Preset` → `RoomConfig` → `LockSpec`; the schema and all six tables are in Part 1 §7).

The knobs a preset turns:
- code length;
- the alphabet (digits → A-Z0-9 → printable);
- the tries budget;
- the number of locks, and whether they differ;
- the clue;
- fresh or fixed codes;
- "sticky" locks (places stay lit once found; Easy only);
- how much of the program the starter gives (full with blanks, guided, or bare).

Two knobs were rejected: limiting the number of Runs (it punishes debugging), and any lock that lies or only counts (it breaks the one mechanic).

The Normal preset for both groups:

| Room | Senior 1 | Level 2 |
|---|---|---|
| 1 Front door | 6 places, A-Z0-9, no limit | 8 places, letters and digits, no limit |
| 2 Laser hall | 16 places, printable, 120 tries | 20 places, printable, 100 tries |
| 3 Elevator | 10 floors of 6 digits, 15 tries each | 10 different floors, budget = alphabet size + 5 each |
| 4 ADAM's vault | a lowercase ADAM message (about 40 places), 32 tries | a one-sentence ADAM message, 30 tries |

### 0.3 How Python runs: template or library?

**Use a real Python interpreter, not a hard-coded template.** The whole CTF is students' own loops reacting to what `vault.check()` answers, and no template can run that. Checking their code against a pattern would also reject correct programs that just look different. Templates still exist, but as starter code inside a real editor (Part 2 §11).

The options, compared with the real packages (Part 2 §1):

| Option | Download | Errors students see | Verdict |
|---|---|---|---|
| **Pyodide** (real CPython 3.14, compiled to WebAssembly) | about 5.5 MB, once per laptop, then cached | identical to the Python they use in class | **recommended** |
| MicroPython (WebAssembly) | 0.2 MB | different wording; an indentation error becomes "invalid syntax"; no `random.shuffle` | plan B, behind the same interface |
| Skulpt | 0.2 MB | vaguer, partly Python 2 style; no npm release since 2022 | no |
| Brython | 0.2 to 1 MB | close but not identical; `time.sleep` fails; endless loops freeze the tab | no |
| Python on a server | none | identical | needs a backend, a hardened sandbox, and a network round trip on every Run |
| No interpreter (blanks, blocks, pattern matching, our own mini interpreter) | none | not Python | no |

How it fits together:
- **Where it runs.** Pyodide runs in a Web Worker and is served from our own `public/pyodide/` folder, because school filters may block CDNs. It warms up on `/home`, so it is ready before `/play`. Start-up was about 3 s on the dev machine; expect 3 to 6 s on a school laptop.
- **Run, then replay.** The student's program runs **instantly** in the worker. Every print, check and robot action goes into one ordered log, and the camera, the lock panel and the output pane **replay** it at a speed you can watch. This needs no special server headers, and it works on the plain-http LAN setup from Part 4.
- **Secrets.** The secret never becomes a Python object, where `dir(vault)` would show it, and `import js` is blocked.
- **Endless loops.** A loop-step limit stops `while True: pass` in under a second with a clear message. There is also an output cap, a 15 s watchdog and a Stop key.
- **Errors.** Students see the real CPython traceback with their own line numbers, and our internal frames are hidden. The ~12 most common errors also get a one-line hint in the game's voice.
- **Small things.** `input()` gives a friendly error that fits the story. The allowed imports are `random`, `string`, `math` and `time`, plus `itertools` and `collections`.

### 0.4 The robot's functions

There are two objects, with two jobs (Part 3):
- **`vault` is the lock**, and the only thing that matters for the game: `vault.check(guess)`, `vault.LENGTH`, `vault.ALPHABET`, and `vault.LOCKS` in the elevator.
- **`robot` is AlgoBot's body**, and only for fun. Robot calls never open a lock or cost a try, so curiosity is never punished.

Every function is an animation the model already has: 14 clips and 3 face morphs, read from the GLB.

```
robot.wave()  robot.dance()  robot.jump()  robot.yes()  robot.no()
robot.thumbs_up()  robot.punch()  robot.sit()  robot.fall()
robot.say("text")      speech bubble on the camera, plus a line in the output
robot.face("angry")    "normal", "angry", "sad" or "surprised"
robot.walk(3)          steps forward; a negative number walks backwards
robot.turn_left()  robot.turn_right()
help(robot)            prints the manual
```

- **Simple calls.** Each function takes zero or one plain argument and returns nothing, because Senior 1 has never used keyword arguments or `return`.
- **Automatic acting.** AlgoBot types every `vault.check()` on the keypad by himself, and he reacts on his own: a nod on a new best, a thumbs up and a walk through the door when it opens, panic when the alarm goes off.
- **The director.** It plays the run back:
  - the first 3 checks at normal speed and the next 7 at 3×;
  - then fast enough that the rest fits in about 8 s;
  - the opening or alarm moment always at normal speed;
  - a Skip key and a speed key.
- **Friendly mistakes.** Misspellings get answers in AlgoBot's voice ("AlgoBot doesn't know how to 'danse'. Did you mean robot.dance()?"), and `robot.` and `vault.` autocomplete in the editor.
- **Easter eggs** (Part 3 §4.4). Dancing trips the motion detector, punching the keypad files an HR complaint, and there is a hidden `robot.coffee()`.

The scene has two problems today. AlgoBot is only about 70 px tall in the four-camera view, and the keypads (1.3 m) are out of his reach. The fixes: the live camera fills the monitor during playback, and the keypads come down to about 1.15 m.

### 0.5 One press of F5, start to finish

```
 F5 in /play
   │
   ▼
 Game.tsx ── code + this room's config ──► runner.ts ──► worker.ts (Pyodide, in a Web Worker)
                                                          │ 1. gets this run's lock from the backend
                                                          │    (Phase 0: makes it locally)
                                                          │ 2. runs the student's code at full speed
                                                          │ 3. vault.check: compares hashes, counts tries,
                                                          │    raises the alarm when the budget runs out
                                                          │ 4. print / check / robot.* / error → one log
   ┌──────────────── events, streamed every ~50 ms ───────┘
   ▼
 director.ts ──► output pane    prints, in the order they ran
             ──► lock panel     the guess, the right places, tries / budget
             ──► robot.ts       types each guess, dances, reacts
                                (1× → 3× → turbo; the payoff always at 1×; Skip)
   │
   ▼
 attempts outbox ──► server recounts tries, verifies the solve ──► /board scoreboard
                     (Phase 1 and later; Phase 0 keeps it in localStorage)
```

### 0.6 Where the parts disagreed, and what I picked

| Topic | What the parts said | What I picked |
|---|---|---|
| The elevator's "60 seconds" | Part 2: a "robot clock" for each run. Part 3: AlgoBot's typing time. Part 4: the server times the run. Part 1: a per-floor tries budget. | **Part 1's per-floor budget**, shown as a keypad clock (4 s per try). All four agreed that real time is wrong. This is the simplest version: it needs no clock in the worker and no timer on the server. |
| When codes change | Part 2 and Part 4: fresh codes for the elevator; elsewhere, a new code after an alarm. Part 1: a fresh code on every Run in rooms 1 to 4. | **A fresh code on every Run, rooms 1 to 4.** So budgets are per run and an alarm simply ends that run. The server issues a new lock for every Run in every room (`POST /api/play/runs` in Part 4). |
| Alarm penalty | Part 4: lose 10% of the room's points per alarm. | **No alarm penalty.** With fresh codes, every failed test run sets off the alarm, and students must not be afraid to press F5. Hints still cost points, and "fewest tries in the winning run" breaks ties. |
| Where the secret lives | Part 2: the plain code in a closure inside the worker, saying per-position hashes "add no real protection". Part 4: the worker only gets one hash per place. | **Hashes (Part 4).** Part 2 is right that a student who can write JavaScript could brute-force them. But they keep the code out of the Network tab and React devtools, which is as far as a curious teenager is likely to get, for about 40 lines. Phase 0 makes the hashes locally, so the worker code is the same in every phase. |
| `lock.open(code)` and `robot.type(guess)` | One is in today's elevator starter; the other was a candidate in Part 3. | **Both dropped.** `check` is the only verb. |
| Replay speed | Part 2: about 4 checks per second, then faster, 10 s at most. Part 3: the director. | **Part 3's director.** |
| Room 0 | Part 1: "Visitor badge", a 3-digit lock solved by hand. Part 3: a "systems check" in the lobby. | **Both, as one room:** the systems check (wave, say, dance 3 times, show the four faces), with the visitor-badge lock as its KEYPAD step. |
| The elevator for Senior 1 | Part 2: a `crack()` function the game calls, without `return`. Part 1: no function at all. | **Part 1:** a loop around the laser-hall loop, over ten identical digit floors. The function version is Level 2's. |
| Team tries | Part 4: one tries budget per team, with "Lina is running" warnings. | **Not needed.** Each run has its own budget, so teammates can run at the same time. The presence line stays optional. |

### 0.7 Build order

Each step ends with something you can play.

1. **Python runs (Phase 0, one laptop).** The Pyodide worker, a prelude with `vault` and `robot`, codes made locally, and prints in the output pane. The front door becomes playable. (Part 2 §10)
2. **The rooms.** The preset schema and the S1/L2 Normal data, new starters and hints, budgets and the alarm. All five rooms play on one laptop. (Part 1 §5 and §7)
3. **The robot on camera.** A command queue in `robot.ts`, the director, the typing pose, reactions, Skip and speed keys, and the `robot.*` functions. (Part 3 §9, which estimates about 5 to 6 days for this step)
4. **Polish.** Friendly errors and hints, `help()`, autocomplete, Room 0's checklist, the focus camera, a few easter eggs.
5. **The class event (Phase 1, on the LAN).** SQLite on the teacher's laptop, join/host/lobby, per-team codes, the attempts outbox, the projector scoreboard, scoring, and CSV export. (Part 4 §7 and §9)
6. **Online (Phase 2), only if events run from home.** The same build on a small EU VPS, or on Vercel Pro with Turso.

Steps 1 to 4 need no server, and every later step still works without internet.

### 0.8 Decisions for you

Each question has my default. If you agree with all of them, say so and I'll start on step 1.

| # | Question | My default |
|---|---|---|
| | **The course** | |
| 1 | Is `senior-1.csv` the whole Senior 1 course, or only what has been taught so far? It has no `range`, `return` or `break`. | Assume it is everything they know at event time. |
| 2 | Do Level 2 students know the Senior 1 content? Their export never shows `enumerate`, `append` or nested loops. | Assume yes. |
| 3 | Is it OK to teach two tiny ideas inside the game: `for c in 'abc':` (Senior 1) and `'abc'[1]` (Level 2)? | Yes. |
| | **Puzzles** | |
| 4 | A new code on every Run in rooms 1 to 4? | Yes. |
| 5 | The elevator: a per-floor tries budget shown as a keypad clock, instead of 60 real seconds? | Yes. |
| 6 | Which preset for the first events? | Normal for both groups (S1 Easy if nested loops are new to the class). |
| 7 | The rule on copying programs between teams? | "Share ideas, not code." Identical code is flagged for you, with no automatic penalty. |
| 8 | Is the tone of ADAM's draft messages for the safe right? They are in `dev/puzzle-sims/adam_messages.py` and `pools.py`. | Needs your read. Changing a pool means rerunning the budget script, which takes seconds. |
| 9 | Which bonus rooms for the first event? | Deposit boxes and Worn keys (Part 1 §8). |
| | **Robot and screen** | |
| 10 | Is the robot purely for show, with `vault` as the lock's name in every room? | Yes. |
| 11 | Should the live camera fill the monitor while a run plays back? | Yes. AlgoBot goes from about 70 px to 140 px, and only one scene renders. |
| 12 | Can the keypads come down to about 1.15 m so he can reach them? | Yes. |
| 13 | A hidden `robot.coffee()`, and ADAM as a 3D character in the safe (the Rocketbox models are in the repo)? | Your call: it is story. |
| 14 | Keys: F2 for the manual, F4 for speed, F9 for Skip? (F1, F6 and F7 belong to the browser.) | Yes. |
| | **Python** | |
| 15 | Is a replay that starts a moment after the code runs (with Skip) fine, rather than a robot that reacts live? | Yes. A live robot needs Chrome/Edge-only features, or special headers on every page. |
| 16 | Which browser and version do the school laptops have, and can 25 of them download about 6 MB at once? | Needs a test before the event. |
| | **Event and scoring** | |
| 17 | Events only in class, or also from home over several days? | Class first (Phase 1). This decides whether Phase 2 is needed. |
| 18 | Does the school Wi-Fi let laptops reach each other? Can you bring a travel router (about $25-35)? | Bring the router. School Wi-Fi often blocks laptop-to-laptop traffic. |
| 19 | Scoring: 100/200/300/400 points, first blood +30/+20/+10, hints −10% or −25%, +2 per minute left after the safe, no alarm penalty? Freeze the board for the last 10 minutes? | Yes. The freeze is optional. |
| 20 | Team names generated ("Silent Toasters") or typed in and filtered? First names on the projector? | Generated by default. Nicknames only. |
| 21 | Do hints cost points? Does Room 0 score? | Hints cost points. Room 0 scores nothing. |
| 22 | Do the school's parental consent forms cover a site that stores first names? | Ask the school. |

---

## Part 1. Puzzles and difficulty

> **Merge note.** This part is the reference for the puzzle numbers, and the other parts follow it. Two changes from Part 0: the scripts it mentions now live in [dev/puzzle-sims/](../dev/puzzle-sims/), and Room 0 is merged with Part 3's systems check (the visitor-badge lock becomes its KEYPAD step; see 0.6).

This section covers what students actually solve: what each group knows, the maths of the lock, the five rooms for each track, the difficulty knobs, the presets the host picks, and the ways students might cheat. Other sections own the in-browser Python runtime, the robot API and the backend. Where this section depends on them, it says so under **Depends on**.

Every try count below comes from a simulation or from running the student code shown here against a mock vault. The scripts are in `dev/puzzle-sims/` (see the appendix), so you can rerun them after changing a number.

**The short version.** Every room uses the same lock. The rooms get harder because each one adds a constraint that makes the previous room's program stop working:

| Room | What stops the old program | The new idea ("aha") |
|---|---|---|
| 0 Visitor badge | nothing: play by hand | `vault.check` and `robot.*` |
| 1 Front door | the code changes on every Run | a loop finds it for me |
| 2 Laser hall | a tries budget about 8x smaller than the one-place-at-a-time cost | test the same character in every place at once |
| 3 Elevator | 10 locks, each with its own small budget (L2: each lock is different) | a loop around my loop, or a function |
| 4 ADAM's vault | a budget smaller than the alphabet | use the clue: shrink the alphabet, order it, give each place its own list, or guess words |

---

### 1. What each track knows

I read both course exports in full (`dev/curriculum/senior-1.csv` and `level-2.csv`, and the JSON outlines).

- **Senior 1** has three modules: Getting started; Python Basics (variables, functions, lists, loops, operators); Conditional programming (if, logic, nested loops, tuples and unpacking).
- **Level 2** has three modules: Review (of variables, functions, loops, conditions, libraries and debugging); Dev Environment (venv, try/except, GitHub); Data Structures (JSON, SQL, sqlite3).

#### Concept table

"Yes" means the concept is taught or used in exercises. "Seen" means it appears but is never taught.

| Concept | Senior 1 | Evidence (S1) | Level 2 | Evidence (L2) |
|---|---|---|---|---|
| Variables; int, float, str, bool | Yes | 1.2.2, 2.1.1, 2.1.2 | Yes | 1.1.1 |
| `str()` and `int()`, joining texts with `+` | Yes | 1.2.3 `name + ' is ' + str(age)`; 2.1.3 #5 | Yes | 1.1.4 `str(12) + '3'` |
| `print(a, b)` with several values | Yes | 3.4.3 `print(i, fruit)` | Yes | 1.1.1 `print(a, b)` |
| `def` with no parameters, calling it | Yes | 2.2.3 | Yes | 1.1.4 |
| Function **parameters** | Seen only | 2.2.2 #3 mentions `def add_tax(price):`; no exercise writes one | Yes | 1.1.4 "a parameter can have a default value"; 1.2.2 #4 `def average(numbers)` |
| `return` | **No** (0 matches) | none | Yes | 1.1.4, 1.2.2 #4 |
| `len()` | Yes | 2.2.2 #5, 2.3.1 #4 | Yes | 1.1.4 |
| `max`, `sorted`, `sum` | No | none | Yes | 1.1.4 #2, 1.2.2 #4 |
| Lists: make, index from 0, change an item, IndexError | Yes | 2.3.1, 2.3.2, 2.3.3 | Yes (review) | 1.1.1 #2, 1.2.2 #2 |
| `list.append()` | Yes | 2.3.2 #4, 3.3.2 #3 | Not shown | not in the L2 export |
| List of lists (a grid) | Yes | 3.3.3 #4 | No | none |
| `for x in some_list` | Yes | 2.4.2, 2.4.3 | Yes | review |
| `while` with a counter; `while i < len(names)` | Yes | 2.4.4 | Yes | 1.2.3 #2 |
| `range()` | **No** (the only matches are inside "orange") | none | Yes | 1.1.3 `range(2, 10, 2)`; 1.2.3 `range(1, 5)` |
| Nested loops | Yes (a whole lesson) | 3.3.1 to 3.3.4 | Not reviewed | none |
| `break` | **No** | none | Yes (once) | 2.1.5 #3 `while True: ... break` |
| `continue` | No | none | No | none |
| `if / elif / else`, `and / or / not` | Yes | 3.1, 3.2, 2.5.4 | Yes | 1.1.2, 1.2.4 |
| Counting with `if`; "biggest so far" | Yes | 3.3.2 #2, #6 | No | none |
| Tuples and unpacking | Yes | 3.4.1, 3.4.2 | Yes | 1.1.1 #3 `a, b = b, a`; 3.2.7 rows as tuples |
| `enumerate` | Yes | 3.4.3, 3.4.4 | **No** | not in the L2 export |
| `x in some_list` (membership) | No | none | No | none |
| Indexing a **string** (`s[0]`) | No (only lists are indexed) | none | No | none |
| Looping over a **string** | No | none | No | none |
| Slicing | No | none | No | none |
| String methods (`upper`, `lower`, `split`, `find`, `replace`) | No | none | No | none |
| `"".join(...)` | No | none | No | none |
| `[x] * n` (list repetition) | No | none | No | none |
| List comprehensions | No | none | No | none |
| `dict` | No | none | No ("names and values" appear only as JSON) | 3.1.3 |
| `set` | No | none | No | none |
| `string` module, `ord` / `chr` | No | none | No | none |
| `import` | No | none | Yes | 1.2.1, 1.2.5 (`import math`, `from math import sqrt`, `as`) |
| `random` | No | none | Seen | 1.2.1 #2 (what it is for); 1.2.5 #2 `random.randint(1, 6)` |
| `try / except` | No | none | Yes | 2.1.3 to 2.1.5 (ValueError, IndexError, ZeroDivisionError, FileNotFoundError, else, finally) |
| `None` | No | none | Yes | 1.1.4 #1, 3.2.7 #4 |
| Methods on objects | Yes (`numbers.append(4)`) | 2.3.2 #4 | Yes (`conn.cursor()`, `cur.execute()`) | 3.2.6 |
| Writing classes | No | none | No | none |
| f-strings | No | none | Seen once, as the **wrong** answer | 3.2.8 #4 |

#### What the current `tasks.ts` assumes that is not taught

| Starter line in `src/lib/game/tasks.ts` | Senior 1 | Level 2 |
|---|---|---|
| `code = ["?"] * vault.LENGTH` (tasks 2 and 4) | not taught | not taught |
| `print("".join(code))` (task 2) | not taught | not taught |
| `def crack(lock): ... return code` (task 3) | parameters and `return` not taught | fine |
| A guess as a string you index or loop over (all tasks) | not taught | not taught |
| A "loop to try every character" that needs `range` or `break` | not taught | fine |
| `enumerate` (handy for reading results) | taught | not in the L2 export (see open questions) |

#### Rules this section follows

1. **S1 code uses only S1 ideas**: lists rather than strings, `for` over lists, `while` with `len` and `append`, `enumerate`, nested loops, `if`. It uses no `range`, `return`, `break`, `join` or `in`.
2. **`vault.check` takes a list or a string**, and **returns a list of `True` / `False`**, one per place. S1 knows bools and lists, and `for place, right in enumerate(result):` is lesson 3.4.3 almost word for word.
3. **Once a lock is open, more checks on it are free.** They return all `True` and do not count. With this rule, a program that fills in the places it has already found opens the lock on the very try that finds the last place, so S1 never needs `break`.
4. **Two small ideas may be taught inside the game, in Room 0 or the brief, each with a one-line example:**
   - (S1) a `for` loop can go through a text one character at a time: `for c in 'abc':`;
   - (L2) a text can be indexed like a list: `'abc'[1]` is `'b'`.

   Nothing else outside the course is needed.

---

### 2. The maths of the per-position lock

The lock compares each place of the guess with the code and says, for each place, right or wrong. One try tests **one character per place**, but **every place at once**. That second part is the whole game.

#### 2.1 Four ways to crack one lock

L is the number of places and |A| is the size of the alphabet. "Rank" is where a character comes in the order the program tries them.

| Strategy | What the program does | Tries |
|---|---|---|
| **Naive, one place at a time** | for each place, try characters until that place lights up | sum of the ranks; about L x \|A\| / 2 on average, L x \|A\| at worst |
| **Naive, never stops early** | the same, but runs the whole alphabet at every place (what S1 writes without `break`) | exactly L x \|A\| + 1 |
| **Parallel ("AAAA...")** | guess the same character in every place; every place holding it lights up; go through the alphabet once, then check the assembled code | exactly \|A\| + 1, **whatever L is** |
| **Parallel with fill-in** | the same, but places already found keep their character, so the lock opens as soon as the last place is found | the highest rank among the code's characters, \|A\| at worst |

**No strategy can beat \|A\| in the worst case.** Each place has \|A\| possibilities, and a single guess can only test one of them at each place. The parallel trick is therefore the best possible strategy for random codes. Ordering the alphabet cleverly (by frequency or by structure) only helps when the code is **not** random.

#### 2.2 Simulated try counts for random codes

The figures are exact distributions, computed by `sim_random.py`.

| Alphabet (\|A\|) | L | Naive: mean / 90 % / worst | Parallel | Parallel + fill-in: mean / 90 % |
|---|---|---|---|---|
| digits (10) | 6 | 33 / 42 / 60 | 11 | 9.0 / 10 |
| A-Z + 0-9 (36) | 6 | 111 / 144 / 216 | 37 | 31.3 / 36 |
| A-Z + 0-9 (36) | 10 | 185 / 227 / 360 | 37 | 33.2 / 36 |
| letters + digits (62) | 8 | 252 / 317 / 496 | 63 | 55.6 / 62 |
| printable (95) | 6 | 288 / 375 / 570 | 96 | 81.9 / 94 |
| printable (95) | 16 | 768 / 909 / 1520 | 96 | 89.9 / 95 |
| printable (95) | 20 | 960 / 1118 / 1900 | 96 | 91.0 / 95 |

The gap between naive and parallel grows with L: naive costs about L/2 times more. **Length is the lever that separates the two**, and it costs the intended solution nothing.

The gap between "parallel" and "parallel + fill-in" is small, about 5-15 %. With a shared budget of 330 tries for 10 floors of 8 characters from 36, fill-in passes only 67 % of runs. **A budget cannot reliably force "stop early"**, so I never use it as the forcing constraint. It is a nice optimisation, and a tie-breaker (section 10).

#### 2.3 English text: frequency and structure

The safe's code is one of ADAM's messages. Draft pools are in `adam_messages.py` and `pools.py`. Each strategy below is the parallel trick with a different **order**, except the dictionary one. Counts assume fill-in; add 1 if the student checks the assembled code at the end.

**S1 Normal pool: 86 messages, lowercase and spaces, 32-44 places**

| Order tried | Mean | 90 % | Worst |
|---|---|---|---|
| `vault.ALPHABET` as given (ASCII order; `a` is 66th of 95) | 89.1 | 90 | 90 |
| own alphabet `a-z` then space | 27 | 27 | 27 |
| own alphabet: space, then `a-z` | 25.1 | 26 | 26 |
| English frequency `" etaoinshrdlcumwfgypbvkjxqz"` | 22.3 | 25 | 26 |
| frequency counted from ADAM's own messages | 21.8 | 24 | 26 |

Frequency order saves only about 4 tries here. Natural 40-character sentences almost always contain one rare letter (the rarest letter per message was k in 33, p in 13, v in 11, b in 8, q in 7 ...), and the rarest letter decides the count. **With natural sentences, frequency cannot be forced; only "shrink the alphabet" can.**

**S1 Hard pool: 29 messages using only the 18 commonest symbols (space e t a o i n s h r d l c u m w f g)**

| Order | Mean | Worst | Passes within 20 |
|---|---|---|---|
| `a-z` then space | 27 | 27 | 0 % |
| space then `a-z` | 22.4 | 24 | 0 % (best case 21) |
| English frequency | 16.5 | 18 | 100 % |

A curated pool and a budget of 20 force frequency order. I checked this with the mock vault: frequency order with fill-in opened 300 of 300 runs (mean 16.6, max 18). Frequency order **without** fill-in tries all 27 letters plus the final check, 28 tries, and set off the alarm in 300 of 300 runs. So this room also teaches "stop when you are done". The fill-in rule from section 1 lets S1 do that without `break`.

**L2 Normal pool: 42 one-sentence messages, 36-46 places.** Each starts with a capital, has lowercase letters and spaces inside, and ends with `.` `?` or `!`.

| Strategy | Mean | Worst | Passes within 30 |
|---|---|---|---|
| `vault.ALPHABET` as given | 88.6 | 90 | 0 % |
| one own alphabet: `a-z`, space, `A-Z`, `.?!` | 54.2 | 56 | 0 % |
| one own alphabet: frequency, `.?!`, `A-Z` | 46.5 | 55 | 0 % (2 % within 32) |
| **a list per place**: `A-Z` / space+`a-z` / `.?!` | 24.7 | 26 | 100 % |
| a list per place, frequency in the middle | 22.2 | 26 | 100 % |

I first tried the full, multi-sentence ADAM pool for L2. With commas, capital letters after ". " and the word "I", even three counted per-place orders averaged 29.9 tries (90 %: 40, worst 49), which is too spread out for a fair budget. **So the L2 Normal pool is one sentence per message**, and the clue describes the structure exactly.

**Dictionary attack.** Try 1 puts a space in every place, which shows where the words are. Then every word slot tries its next candidate from `vault.WORDS` of the right length.

| Pool | Words | No filtering | Skip words that clash with known letters | Also skip words with a letter known to be wrong there |
|---|---|---|---|---|
| S1 Normal (lowercase) | 294 | mean 31.2, worst 72 | mean 9.9, 90 % 14, worst 18 | mean 7.1, 90 % 9, worst 10 |
| L2 one-sentence | 206 | mean 26.2, worst 48 | mean 10.0, 90 % 12, worst 21 | mean 6.9, 90 % 8, worst 10 |

`vault.WORDS` should be given **most-used first**. In alphabetical order the full filter's worst case rises from 10-11 to 12. On the L2 one-sentence pool, per-place letter guessing **never** fits within 18 tries (2 % within 20). A budget of 12 therefore forces the dictionary approach. The mock vault confirmed it: the dictionary program in section 5 opened 300 of 300 runs with a budget of 12 (mean 6.8, max 10).

#### 2.4 Many locks

- With **one budget per lock**, the maths stays per lock, and the chance that naive code passes is multiplied across locks. For 6 digits with a budget of 15, naive passes one floor 0.5 % of the time and all 10 floors 1 time in 10^23.
- **One shared budget** adds variance and makes a single unlucky floor count against the rest.
- **Recommendation: one budget per lock**, shown on the lock panel as "floor 3 of 10, tries 7 / 15".

#### 2.5 The alphabet: what "any character" means

| Option | Pros | Cons |
|---|---|---|
| A. Digits only (10) | tiny, readable, realistic for a keypad | parallel barely beats naive at short lengths |
| B. A-Z + 0-9 (36) | readable, matches event codes like S1-7KQ4 | not "any character" |
| C. Letters + digits (62) | big gap between strategies, still readable | case can confuse beginners |
| **D. Printable ASCII, space to `~` (95)** | truly "any character"; keyboard-typeable; VT323 draws them; makes the clue and frequency lessons necessary (lowercase sits at ranks 66-91) | `' " \` are typing hazards **only** if students type the alphabet themselves |
| E. Unicode | no | fonts, typing, no benefit |

**Recommendation.**

- "Any character" means **the 95 printable ASCII characters**. Tab, newline, accents and emoji are excluded.
- Rooms use smaller alphabets where it fits the story: digits on the elevator keypad, A-Z + 0-9 on the front door.
- **Always give the alphabet** as `vault.ALPHABET` (or `lock.ALPHABET`), **as a list, in ASCII order.**
  - A list, because S1 loops over lists.
  - ASCII order, because it is neutral: it does not hand students the frequency order.
- **Hiding the alphabet** works only for L2, which can `import string` and use `string.printable` after a one-line hint. S1 would have to type out quotes and backslashes. Keep the hidden alphabet as an L2 Hard bonus (section 8).

#### 2.6 How to set a budget

**Budget = the intended strategy's worst case + slack.** Slack covers beginner waste: one or two test checks, and checking the assembled code at the end.

- S1: about 4 or more spare tries, or 20 %.
- L2: 3-4 spare tries.

**Then check that naive code almost never passes:** P(naive passes in one run) below 1 in 10,000, so pressing Run 1,000 times hoping for luck does not pay. Every budget in the presets below meets this. Most are below 1 in a billion; the loosest is S1 Easy's elevator at 4.4 in 100,000.

If the teacher edits the sentence pools, **rerun `sim_sentences2.py`**. The safe's budget depends on which letters the pool uses.

---

### 3. The vault, seen from the puzzle side

This is what the puzzles need from the API. The runtime agent builds it; the robot agent owns `robot.*`.

| Name | What it is |
|---|---|
| `vault.LENGTH` | number of places (an int) |
| `vault.ALPHABET` | list of the characters the lock can use, in ASCII order |
| `vault.check(guess)` | `guess` is a str or a list of single characters. Returns a list of bools, one per place. **Wrong length:** a friendly error (`The keypad has 16 places, your guess has 15.`) that does not cost a try. **Characters not in the alphabet:** simply wrong; they cost a try and raise no error (an error would leak the alphabet when it is hidden). |
| `vault.MAX_TRIES`, `vault.tries` | the budget (`None` if there is none) and the tries used; read-only |
| `vault.LOCKS` | elevator only: a list of locks, each with `LENGTH`, `ALPHABET`, `MAX_TRIES` and `check()` |
| `vault.WORDS` | clue rooms only: ADAM's vocabulary, most-used first |
| `vault.MESSAGES` | bonus only: a list of ADAM's other messages, for counting letter frequency |

Lock rules:

- **Open:** a check that is fully right opens the lock. Later checks on it return all `True` and are free (the rule from section 1). An optional **sticky** mode (an Easy preset knob) opens the lock once every place has been right at least once, so students do not need to assemble the code.
- **Alarm:** when the budget runs out, the run stops with a story message ("ALARM! The lasers saw AlgoBot. Fix your code and press F5."). **The vault stays dead for the rest of that run.** Every later check raises again, so wrapping it in `try / except` (taught in L2) gains nothing.
- I recommend **dropping `lock.open(code)`** from the current starter. One verb, `check`, is less to learn.

**Depends on (runtime):**

- `check` is synchronous in Python.
- The secret and the counters live outside Python, in a worker closure and not on `globalThis`, so that `dir(vault)` or Pyodide's `import js` cannot read them.
- "Open" is decided by the lock's own state, not by Python return values, so replacing `vault.check` with a lambda does nothing.
- Infinite loops need a stop button and a timeout.

**Depends on (robot):** the open animation for each room, and `robot.dance()`, `robot.wave()` and `robot.say()` for Room 0.

---

### 4. Fixed codes vs fresh codes

| Option | What it means | Pros | Cons |
|---|---|---|---|
| F1. One code per event | everyone has the same code | simple | one team shouts it out; it can be solved by hand |
| F2. Fixed per team for the event | a team's code never changes | no sharing between teams; incremental programs work | solvable by hand over many runs; a per-run budget is meaningless (print what you found, hard-code it, run again) |
| F3. Fixed until the alarm, then reshuffle | the budget is counted across runs | budget plus persistence feels like a real heist | a buggy run burns the team's tries; it can still be done by hand within the budget (95 hand edits for the laser hall), which is tedious but possible |
| **F4. Fresh code every Run** | each Run gets a new code, and the budget is per run | forces a complete program; debugging is free; sharing codes is useless; budgets measure the algorithm | an unlucky run can fail (I keep that chance at about 0 for the intended solution); a typed code cannot be the flag (section 10) |
| F5. Fresh code every check | the code changes after each try | none | nothing can be learned; breaks the game |

**As a difficulty knob:** fixed codes make a room **easier**, because students can solve it by hand or improve a program step by step. Fresh codes make it **harder**, because the program must work from start to finish in one run.

**Recommendation:**

- **Room 0: fixed per player**, no budget. It is meant to be played by hand.
- **Rooms 1-4: fresh every Run**, in every preset.

Room 1 has no budget, so fresh codes are the only thing that forces a program there. Fixed or reshuffle-on-alarm codes stay in the schema for teachers who want a gentler event.

**Depends on (backend):** generate each code from a seed such as (event secret, team, room, run number) with a seeded random generator. The backend can then replay or verify a run later.

---

### 5. The rooms, for each track

The **Normal** preset is shown. Easy and Hard change the numbers and the starter (section 7). All code below ran against a mock vault (`mock_vault.py`, `sol/*.py`), 300 random runs each.

#### Room 0: Visitor badge (warm-up, both tracks)

- **Story:** AlgoBot needs a visitor badge from the lobby's badge reader. This reuses the front door scene, whose keypad already has a badge reader.
- **Constraint:** none. 3 digits, **fixed per player**, no limit, no points or a token 50.
- **What students learn:** `vault.check`, reading `[False, True, False]`, `robot.*`, and (S1) that a `for` loop can go through a text.

```python
# Task 0 - Visitor badge
# AlgoBot needs a visitor badge. The badge reader wants a 3-digit code.
# vault.check(guess) tells you which places of your guess are right.

result = vault.check('123')
print(result)        # [False, True, False] means only the 2nd place is right

robot.wave()

# 1. Press F5. Then change '123' until every place says True.
# 2. When the badge prints, make AlgoBot celebrate: robot.dance()
# 3. Tip for later: a for loop can go through a text, one character at a time:
#    for c in 'abc':
#        print(c)
```

- **Hints:**
  1. "Change one digit at a time and watch which place turns True."
  2. "The list has one True/False per place: the first is place 1."
  3. "Keep the digits that are True and only change the others."
- **Aha:** "The lock tells me *where* I'm right."

The tip deliberately does **not** show `vault.check('000')`, `'111'` and so on. That would give away Room 2.

#### Room 1: Front door (the lobby's glass doors)

- **Constraint:** Artificialslop's keypad **changes the code every time someone walks up** (every Run). There is no limit on tries.
- **What it forces:** a program that finds the whole code in one run. Hand-solving is impossible.
- **What fails:** guessing by hand. Any working loop wins.

**S1:** 6 places, A-Z + 0-9 (36).

Starter:

```python
# Task 1 - The front door
# The keypad changes its code every time you press Run,
# so you can't find it by hand. Your program must find it in one go.
# The code has 6 places. vault.ALPHABET holds every character it can use.

guess = ['A', '7', 'K', 'Q', '2', 'X']
result = vault.check(guess)
print(result)

# Your turn: use loops to try every character in every place.
```

Intended solution: one place at a time, with nested loops (S1 3.3). It took 217 tries every run (6 x 36 + 1).

```python
code = []
while len(code) < vault.LENGTH:
    code.append('?')

place = 0
while place < vault.LENGTH:
    for letter in vault.ALPHABET:
        guess = []
        while len(guess) < vault.LENGTH:
            guess.append('?')
        guess[place] = letter
        result = vault.check(guess)
        if result[place]:
            code[place] = letter
    place = place + 1

vault.check(code)
print(code)
```

- **Hints:**
  1. "Start with one place: loop over `vault.ALPHABET`, put each character in the first place, and print which one makes `result[0]` True."
  2. "Keep your guess in a list so you can change one place: `guess[place] = letter`."
  3. "Wrap it in a second loop over the places (`while place < vault.LENGTH:`), save each right character in `code[place]`, and check `code` at the end."
- **Aha:** "I don't guess. The computer tries all of them for me, in one run."

Some students will find the parallel trick here already. That is fine: Room 2 rewards it.

**L2:** 8 places, letters + digits (62), skeleton starter. Intended solution, with `range` and `break` (mean 254 tries, max 384):

```python
code = []
for i in range(vault.LENGTH):
    code.append("?")

for place in range(vault.LENGTH):
    for c in vault.ALPHABET:
        guess = []
        for known in code:
            guess.append(known)
        guess[place] = c
        result = vault.check(guess)
        if result[place]:
            code[place] = c
            break

vault.check(code)
```

The L2 hints are the same as S1's, plus: "`break` stops the inner loop as soon as the place is found."

#### Room 2: Laser hall (the server corridor)

- **Constraint:** a **tries budget**. The lasers trip the alarm after N tries.
- **What it forces:** the parallel trick.
- **S1:** 16 places, printable (95), budget **120** (the same numbers as now).
  - Intended: 96 tries.
  - Naive: about 770 on average and up to 1520. It passes 7 times in 10^13 runs.
  - The mock vault confirmed it: Room 1's program in this room set off the alarm in 300 of 300 runs.

Starter:

```python
# Task 2 - The laser hall
# 16 places, 95 possible characters, and the alarm goes off after 120 tries.
# Your front door program would need well over 700 tries here. Find a smarter way.

code = []
while len(code) < vault.LENGTH:
    code.append('?')

# Your code here

vault.check(code)
print(code)
```

Intended solution: 96 tries every run.

```python
code = []
while len(code) < vault.LENGTH:
    code.append('?')

for letter in vault.ALPHABET:
    guess = []
    while len(guess) < vault.LENGTH:
        guess.append(letter)
    result = vault.check(guess)
    for place, right in enumerate(result):
        if right:
            code[place] = letter

vault.check(code)
```

Better version, with fill-in: mean 91 tries, max 96. The lock opens on the try that finds the last place, and the final check is free.

```python
for letter in vault.ALPHABET:
    guess = []
    for c in code:
        if c == '?':
            guess.append(letter)
        else:
            guess.append(c)
    result = vault.check(guess)
    for place, right in enumerate(result):
        if right and code[place] == '?':
            code[place] = letter
```

**Pitfall, worth a hint:** my own first draft left out `and code[place] == '?'`. The places already found light up again and get overwritten by the current letter, so the lock never opened (0 of 300). Beginners will write the same bug.

- **Hints:**
  1. "One check tells you about **all 16 places**. Your front door program only learns about one place per check."
  2. "What would `vault.check('AAAAAAAAAAAAAAAA')` tell you? Every place that holds an A lights up, all in one try."
  3. "Loop over `vault.ALPHABET`; for each letter build a guess of 16 copies; then `for place, right in enumerate(result):` and save the letter where it is right."
- **Aha:** "Test the same character in every place at once: 95 tries, however long the code is."

**L2:** 20 places, printable, budget **100**, skeleton starter.

- Intended: 96 tries, or at most 95 with `break`. 300 of 300 runs opened (mean 91, max 95).
- Naive: about 960 on average. It passes 1.5 times in 10^19 runs.

Write it as a function so it can be reused in Room 3:

```python
def crack(length, alphabet, check):
    code = []
    for i in range(length):
        code.append(None)
    found = 0
    for c in alphabet:
        guess = []
        for i in range(length):
            if code[i] == None:
                guess.append(c)
            else:
                guess.append(code[i])
        result = check(guess)
        for i in range(length):
            if result[i] and code[i] == None:
                code[i] = c
                found += 1
        if found == length:
            break
    return code

crack(vault.LENGTH, vault.ALPHABET, vault.check)
```

#### Room 3: Elevator (the executive lift, one lock per floor)

- **Story:** ten keypads take AlgoBot from floor 2 to floor 11; the doors open on "12 EXECUTIVE", the sign that already exists in `rooms.ts`.
- **Constraint:** **many locks in one run, each with its own budget.**
- **What it forces:** a loop around the lock-cracking code (S1), or a function that reads each lock's own sizes (L2).

**About the "60 seconds" placeholder.** A real-time limit does nothing with fresh codes. Even the naive elevator program makes only about 3,300 checks, which takes a fraction of a second. Pyodide is somewhat slower than desktop Python, so the runtime agent should confirm the speed. A real clock would only measure laptop speed and the student's typing.

| Option | Verdict |
|---|---|
| Real-time limit, no delay per check | does nothing with fresh codes |
| Real time plus an artificial delay per check | a tries budget in disguise, but unfair across laptops and slowed by `print` |
| **Simulated keypad clock**: each try costs 4 keypad-seconds, 60 s per floor = 15 tries | the same as a per-floor budget, deterministic and fair; keeps the "60 seconds" drama on screen |
| Drop time and show "tries 7 / 15" | simplest |

**Recommendation:** a per-floor tries budget. Optionally show it as the simulated clock (`clock.secondsPerTry` in the schema).

**S1:** 10 floors, each 6 digits (`lock.ALPHABET` is the digits), **15 tries per floor**.

- Intended: 11 tries per floor, 110 in total, every run.
- Naive: 33 per floor on average. It passes one floor 0.5 % of the time and all ten 1 time in 10^23.
- Copying Room 2 code that still uses `vault.ALPHABET` (95 characters) costs 96 tries per floor. The alarm went off in 300 of 300 runs, which teaches "read the lock's own alphabet".

Starter:

```python
# Task 3 - The elevator
# 10 floors to go, and every floor has its own lock.
# Each keypad only has digits, and calls security after 15 tries.

for lock in vault.LOCKS:
    print(lock.LENGTH, lock.ALPHABET)
    # Your code here: open this lock like you did in the laser hall
```

Intended solution:

```python
for lock in vault.LOCKS:
    code = []
    while len(code) < lock.LENGTH:
        code.append('?')
    for digit in lock.ALPHABET:
        guess = []
        while len(guess) < lock.LENGTH:
            guess.append(digit)
        result = lock.check(guess)
        for place, right in enumerate(result):
            if right:
                code[place] = digit
    lock.check(code)
    robot.say('Next floor!')
```

- **Hints:**
  1. "You already opened one lock in the laser hall. The elevator is 10 of those in a row."
  2. "Put your laser hall code inside `for lock in vault.LOCKS:` and say `lock` instead of `vault`: `lock.LENGTH`, `lock.ALPHABET`, `lock.check()`."
  3. "The elevator keypad only has 10 keys. If you still loop over `vault.ALPHABET`, you try 95 characters per floor."
- **Aha:** "A loop around my loop: I write it once and it runs for every floor."

**L2:** 10 floors, **each different**. Every floor's budget is its alphabet size + 5, shown as `lock.MAX_TRIES`.

| Floor | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
|---|---|---|---|---|---|---|---|---|---|---|
| Places | 4 | 6 | 6 | 6 | 8 | 8 | 8 | 10 | 10 | 12 |
| Alphabet | digits | digits | hex | A-Z | A-Z | A-Z0-9 | A-Z0-9 | letters | letters+digits | printable |
| Budget | 15 | 15 | 21 | 31 | 31 | 41 | 41 | 57 | 67 | 100 |

- Intended: 379 tries at most. 300 of 300 runs opened (mean 337; worst floor 95 tries against its budget of 100).
- Naive: passes all floors 4 times in 10^44 runs.
- Hard-coding "6 digits" or `vault.ALPHABET` fails as early as floor 4.

Starter, close to the current one:

```python
# Task 3 - The elevator
# 10 floors, 10 different keypads. Each lock has its own LENGTH, ALPHABET and MAX_TRIES.

def crack(lock):
    # find the code of one lock, and return it
    return code

for lock in vault.LOCKS:
    lock.check(crack(lock))
```

Intended solution: the Room 2 function, reading `lock.LENGTH`, `lock.ALPHABET` and `lock.check`.

- **Hints:**
  1. "Your laser hall code already opens one lock. Make it a function that takes the lock."
  2. "Every floor is different. Never write 6 or 10 or `vault.ALPHABET` inside `crack`: use `lock.LENGTH` and `lock.ALPHABET`."
  3. "`return code` at the end, and stop (`break`) once every place is found."
- **Aha:** "One function opens any lock."

#### Room 4: ADAM's vault (the round safe)

- **Constraint:** a budget **smaller than the alphabet**, plus a clue about what the code is.
- **What it forces:** use the clue. Exactly how depends on the track and preset.

**S1 Normal: shrink the alphabet.**

- **Code:** a message ADAM wrote, in lowercase letters and spaces, 32-44 places (`vault.LENGTH` varies by message). `vault.ALPHABET` has all 95 characters.
- **Budget:** **32**. This raises the 30 placeholder to give 4 spare tries.
- **Clue:** "ADAM only types small letters and spaces. Capitals are too much effort."
- Intended: 28 tries every run (27 letters + 1 final check), 300 of 300 opened.
- Naive: Room 2's program over `vault.ALPHABET` needs 86-90 tries and set off the alarm in 300 of 300 runs.

Starter:

```python
# Task 4 - ADAM's vault
# The code is a message ADAM wrote, about 40 places.
# ADAM only types small letters and spaces.
# vault.ALPHABET has 95 characters. The alarm goes off after 32 tries.

code = []
while len(code) < vault.LENGTH:
    code.append('?')

# Your code here

vault.check(code)
print(code)
```

Intended solution:

```python
letters = 'abcdefghijklmnopqrstuvwxyz '

code = []
while len(code) < vault.LENGTH:
    code.append('?')

for letter in letters:
    guess = []
    while len(guess) < vault.LENGTH:
        guess.append(letter)
    result = vault.check(guess)
    for place, right in enumerate(result):
        if right:
            code[place] = letter

vault.check(code)
```

- **Hints:**
  1. "Read the brief again. Which of the 95 characters can be in ADAM's message?"
  2. "You don't have to use `vault.ALPHABET`. Make your own text with only the characters you need, and loop over it."
  3. "`letters = 'abcdefghijklmnopqrstuvwxyz '` (with the space at the end). That's 27 tries, plus one to check the code."
- **Aha:** "Use the clue: don't try what can't be there."

**S1 Hard: frequency order.**

- **Code:** the common-letter pool (only space e t a o i n s h r d l c u m w f g).
- **Budget:** **20**.
- Frequency order with fill-in: mean 16.6, max 18, 300 of 300 opened.
- The alphabetical own alphabet needs 21-27 tries and fails every run.

The intended code is the fill-in version from Room 2 with `letters = " etaoinshrdlcumwfgypbvkjxqz"`.

- **Hints:**
  1. "Which letters are everywhere in English, and which almost never show up?"
  2. "Try the common ones first: space, e, t, a, o, i, n, s, h, r, ... and stop as soon as every place is found."
  3. "Fill the places you already know into every guess, so the lock opens the moment the last one is found."
- **Aha:** "Common letters first, and stop when I'm done."

**L2 Normal: a list per place.**

- **Code:** the one-sentence pool: a capital first, lowercase letters and spaces inside, `.` `?` or `!` at the end.
- **Budget:** **30**.
- Intended: 300 of 300 opened, mean 22, max 26.
- Any single alphabet for all places needs 46-56 tries and fails.

Intended solution (uses the "text indexing" tip from the brief):

```python
CAPITALS = "TPWSYCGLNADHBEFIJKMOQRUVXZ"
MIDDLE = " etaoinshrdlcumwfgypbvkjxqz"
END = ".?!"

n = vault.LENGTH
code = []
found = []
for i in range(n):
    code.append(" ")
    found.append(False)

def order_for(place):
    if place == 0:
        return CAPITALS
    if place == n - 1:
        return END
    return MIDDLE

for k in range(len(MIDDLE)):
    guess = []
    for i in range(n):
        order = order_for(i)
        if found[i] or k >= len(order):
            guess.append(code[i])
        else:
            guess.append(order[k])
    result = vault.check(guess)
    for i in range(n):
        if result[i] and not found[i]:
            code[i] = guess[i]
            found[i] = True

vault.check(code)
```

- **Hints:**
  1. "Your laser hall code tries the same character in every place. Does every place need the same list?"
  2. "Place 0 can only be a capital and the last place can only be `.` `?` or `!`. In one guess, place 0 can try `T` while the middle tries `e` and the end tries `.`."
  3. "Write `order_for(place)` that returns the right list for a place, and build each guess from `order_for(i)[k]`."
- **Aha:** "Each place can try its own list, in the same guess."

**L2 Hard: guess words.**

- **Code:** the same one-sentence pool, plus `vault.WORDS`.
- **Budget:** **12**.
- Intended: 300 of 300 opened, mean 6.8, max 10.
- Per-place letters never fit within 18 tries.

Intended solution:

```python
n = vault.LENGTH
words = vault.WORDS                 # ADAM's words, most used first

guess = []                          # try 1: spaces show where the words are
for i in range(n):
    guess.append(" ")
result = vault.check(guess)

known = []                          # the right character at each place, or None
wrong = []                          # characters the lock said are NOT at each place
for i in range(n):
    if result[i]:
        known.append(" ")
    else:
        known.append(None)
    wrong.append([])

slots = []                          # (start, end) of every word
start = 0
for i in range(n + 1):
    if i == n or result[i]:
        slots.append((start, i))
        start = i + 1

def fits(word, start):
    for k in range(len(word)):
        place = start + k
        if known[place] != None and known[place] != word[k]:
            return False
        for bad in wrong[place]:
            if bad == word[k]:
                return False
    return True

def next_word(start, end):
    for word in words:
        if len(word) == end - start and fits(word, start):
            return word
    return "?" * (end - start)

for attempt in range(30):
    guess = []
    for i in range(n):
        guess.append(" ")
    for start, end in slots:
        word = next_word(start, end)
        for k in range(len(word)):
            guess[start + k] = word[k]
    result = vault.check(guess)
    for i in range(n):
        if result[i]:
            known[i] = guess[i]
        else:
            wrong[i].append(guess[i])
    done = True
    for i in range(n):
        if known[i] == None:
            done = False
    if done:
        break
```

`"?" * n` here only fills a slot with no candidate left, which cannot happen with the closed word list. Students can drop it.

- **Hints:**
  1. "One try with spaces everywhere shows where the words are, so you know every word's length."
  2. "`vault.WORDS` lists every word ADAM uses, most used first. For each gap, try the first word of the right length."
  3. "After each check, skip words that disagree with what you know: a right letter must be there, and a letter that was wrong at a place can't be there."
- **Aha:** "Guess words, not letters."

**Story beat after the safe opens:** the vault swings open on ADAM, who is a dude with a coffee, mid-reply. The code the students just cracked was his last message.

---

### 6. Every difficulty knob

| Knob | What it does to the required algorithm | Values | Interactions |
|---|---|---|---|
| **Code length L** | naive costs about L x \|A\| / 2; parallel costs \|A\| + 1 whatever L is. Longer codes punish only naive code | 3 to 40 (the lock panel fits about 40) | the cleanest lever: raise L to widen the gap without touching the budget |
| **Alphabet size and makeup** | parallel costs \|A\| + 1; sets every budget | digits 10, hex 16, A-Z 26, A-Z0-9 36, letters 52, letters+digits 62, printable 95 | budget must be at least \|A\| + slack; the elevator keypad being digits is story and a lesson |
| **Alphabet shown or hidden** | hidden means students must build it (`import string`) | shown (default) / hidden (L2 bonus) | S1 cannot build it without typing quote characters |
| **Order of `vault.ALPHABET`** | ASCII order makes frequency order the student's job; giving frequency order removes that lesson | ASCII (default) | the safe depends on ASCII order |
| **Tries budget** | forces the parallel trick (\|A\|+1 < budget < naive) or the clue (clue alphabet < budget < \|A\|) | none, or computed per section 2.6 | per lock or shared (prefer per lock); per run (fresh codes) or cumulative (fixed) |
| **Time limit** | real time does nothing with fresh codes; a simulated keypad clock equals a tries budget | none / cosmetic clock | see Room 3 |
| **Number of locks** | forces a loop around the code or a function; multiplies the naive failure chance | 1, or 5-12 | one budget per lock keeps the maths simple |
| **Locks that differ** | forces generic code (`lock.LENGTH`, `lock.ALPHABET`) | same / mixed | L2 lesson: no hard-coded sizes |
| **Clues** | shrink the alphabet, order it, or structure it | "small letters and spaces", "a sentence: Capital ... .", worn keys, a plate format, `vault.WORDS`, `vault.MESSAGES` | each clue needs a budget below what it lets students skip |
| **Sticky lock vs strict** | sticky: no need to read results or assemble the code (S1 Easy Room 2 becomes 5 lines); strict: must process results | sticky (Easy) / strict | sticky equals fill-in, a few tries cheaper |
| **Fresh vs fixed codes** | fixed lets students solve by hand or improve over several runs; fresh forces a whole program | section 4 | fixed needs a cumulative budget |
| **Feedback on camera** | with fresh codes it only affects debugging; with fixed codes, live feedback enables hand-solving | live or replayed after the run | runtime/robot decide how it is shown |
| **Scaffolding** | full program with blanks, guided (setup lines + "your code here"), bare (comment header only) | full / guided / bare | the biggest lever on *who* can finish |
| **Hints that cost points** | trades score for progress; keeps weak teams moving | 3 tiers | backend owns the costs |
| **Hidden length** | an L2 `try/except` puzzle: a wrong length raises `ValueError` | bonus only | section 8 |
| **Limited number of Runs** | punishes debugging, not the algorithm | **reject** | |
| **A lock that lies / count-only feedback** | breaks the fixed mechanic | **reject** | |

---

### 7. Difficulty on three axes

1. **Within an event (Room 0 to 4):** every room keeps the previous room's code and adds one idea. 0 → by hand; 1 → a loop; 2 → the parallel trick; 3 → reuse it (a loop around it, or a function); 4 → use the clue (shrink, order, per place, words). Numbers grow, but the *idea* is what gets harder.
2. **Between tracks (S1 vs L2):**
   - The rooms and story stay the same.
   - S1 gets list-based code with no new syntax, fuller starters, uniform floors, and "shrink the alphabet" in the safe.
   - L2 gets longer codes, tighter slack, mixed floors that need a function with `return`, a list per place in the safe, and fewer scaffolds.
3. **Between presets (Easy / Normal / Hard), or Event 1 vs Event 2:** the host picks one preset per event. A second event later in the year can use Hard, or a new S1 preset once S1 has learned `range`, `return` and strings, if the course goes there (open question).

#### TypeScript schema

```ts
export type Track = "S1" | "L2";
export type Level = "easy" | "normal" | "hard";
export type Charset =
  | "digits" | "hex" | "upper" | "upperDigits" | "letters" | "lettersDigits" | "printable";

/** Where a lock's code comes from. */
export type Secret =
  | { kind: "random"; charset: Charset; length: number }
  | { kind: "sentence"; pool: "adam-lower" | "adam-common" | "adam-sentence" };

export interface LockSpec {
  secret: Secret;
  /** shown as lock.ALPHABET (always ASCII order); null hides it (bonus rooms only) */
  alphabet: Charset | null;
  /** tries before the alarm; null = no limit */
  maxTries: number | null;
}

/** fixed: same code all event · perRun: new code every Run · untilAlarm: new code after an alarm */
export type Refresh = "fixed" | "perRun" | "untilAlarm";

export type RoomId = "badge" | "frontDoor" | "laserHall" | "elevator" | "safe";

export interface RoomConfig {
  room: RoomId;
  /** one lock, except the elevator */
  locks: LockSpec[];
  refresh: Refresh;
  /** places stay lit once found, and the lock opens when all have been found */
  sticky: boolean;
  /** key of the brief's clue line, e.g. "lowercase", "oneSentence" */
  clue?: string;
  extras?: { words?: boolean; messages?: boolean };
  /** cosmetic: show the tries budget as a keypad clock */
  clock?: { secondsPerTry: number };
  scaffold: "full" | "guided" | "bare";
  points: number;
}

export interface Preset {
  id: `${Track}-${Level}`;
  track: Track;
  level: Level;
  label: string;
  rooms: RoomConfig[];
}

/** Brief, starter and hints live apart from the numbers, keyed by track, room and scaffold. */
export type RoomText = Record<Track, Record<RoomId, {
  brief: string;
  starter: Partial<Record<RoomConfig["scaffold"], string>>;
  hints: [string, string, string];
}>>;
```

On `/host`, add one more `Options` row, **Difficulty: Easy / Normal / Hard**, defaulting to Normal. The event stores `presetId`. A later "advanced" panel could override single rooms.

Example: S1 Normal as data.

```ts
const S1_NORMAL: Preset = {
  id: "S1-normal", track: "S1", level: "normal", label: "Normal",
  rooms: [
    { room: "badge", refresh: "fixed", sticky: false, scaffold: "full", points: 0,
      locks: [{ secret: { kind: "random", charset: "digits", length: 3 }, alphabet: "digits", maxTries: null }] },
    { room: "frontDoor", refresh: "perRun", sticky: false, scaffold: "guided", points: 100,
      locks: [{ secret: { kind: "random", charset: "upperDigits", length: 6 }, alphabet: "upperDigits", maxTries: null }] },
    { room: "laserHall", refresh: "perRun", sticky: false, scaffold: "guided", points: 200,
      locks: [{ secret: { kind: "random", charset: "printable", length: 16 }, alphabet: "printable", maxTries: 120 }] },
    { room: "elevator", refresh: "perRun", sticky: false, scaffold: "guided", points: 300, clock: { secondsPerTry: 4 },
      locks: Array.from({ length: 10 }, () => ({ secret: { kind: "random", charset: "digits", length: 6 }, alphabet: "digits", maxTries: 15 })) },
    { room: "safe", refresh: "perRun", sticky: false, scaffold: "guided", points: 400, clue: "lowercase",
      locks: [{ secret: { kind: "sentence", pool: "adam-lower" }, alphabet: "printable", maxTries: 32 }] },
  ],
};
```

#### Preset tables

Columns:

- **Intended:** the worst case of the intended solution, measured.
- **Naive passes:** the chance per run that the previous room's approach passes.
- **Scaffold:** full = the whole program with blanks; guided = setup lines and "your code here"; bare = comment header only.

Room 0 is the same in every preset: 3 digits, fixed, no limit, full scaffold. It is left out of the tables.

**S1 Easy**: sticky locks, full scaffolds. The Room 2 starter shows the "AAAA" guess.

| Room | Code | Alphabet | Budget | Intended | Naive passes |
|---|---|---|---|---|---|
| Front door | 4 places | A-Z0-9 | none | any loop | n/a |
| Laser hall | 10 places | A-Z0-9 | 50 | 36 (sticky) | 2.8e-6 |
| Elevator | 5 floors x 4 | digits | 15 each | 10 each | 4.4e-5 |
| Safe | lowercase message | printable | 35 | 27 | 0 (needs 86 or more) |

**S1 Normal**: strict locks, guided scaffolds.

| Room | Code | Alphabet | Budget | Intended | Naive passes |
|---|---|---|---|---|---|
| Front door | 6 | A-Z0-9 | none | 217 | n/a |
| Laser hall | 16 | printable | 120 | 96 | 7e-13 |
| Elevator | 10 floors x 6 | digits | 15 each | 11 each | 1e-23 |
| Safe | lowercase message | printable | 32 | 28 | 0 |

**S1 Hard**: strict locks, bare scaffolds from Room 2 on.

| Room | Code | Alphabet | Budget | Intended | Naive passes |
|---|---|---|---|---|---|
| Front door | 8 | letters+digits | none | 497 | n/a |
| Laser hall | 20 | printable | 105 | 96 | 4e-19 |
| Elevator | 10 floors x 8 | A-Z0-9 | 42 each | 37 each | 2e-44 |
| Safe | common-letter message | printable | 20 | 18 (frequency + fill-in) | 0 (alphabetical needs 21-27) |

**L2 Easy**: strict locks, guided scaffolds, L2 syntax.

| Room | Code | Alphabet | Budget | Intended | Naive passes |
|---|---|---|---|---|---|
| Front door | 6 | A-Z0-9 | none | any loop | n/a |
| Laser hall | 16 | printable | 115 | 96 | 3e-13 |
| Elevator | 10 floors x 6 (`crack` function given as a stub) | digits | 15 each | 11 each | 1e-23 |
| Safe | lowercase message | printable | 32 | 28 | 0 |

**L2 Normal**: strict locks, guided scaffolds.

| Room | Code | Alphabet | Budget | Intended | Naive passes |
|---|---|---|---|---|---|
| Front door | 8 | letters+digits | none | 384 (with `break`) | n/a |
| Laser hall | 20 | printable | 100 | 95-96 | 1.5e-19 |
| Elevator | 10 mixed floors (table above) | per floor | \|A\|+5 each | \|A\|+1 each | 4e-44 |
| Safe | one-sentence message | printable | 30 | 27 (a list per place) | 0 (a single alphabet needs 46-56) |

**L2 Hard**: strict locks, bare scaffolds.

| Room | Code | Alphabet | Budget | Intended | Naive passes |
|---|---|---|---|---|---|
| Front door | 10 | printable | none | any loop | n/a |
| Laser hall | 24 | printable | 100 | 95-96 | 3e-25 |
| Elevator | 10 mixed floors | per floor | \|A\|+2 each (no wasted tries allowed) | \|A\|+1 each, 300 of 300 passed | 1e-47 |
| Safe | one-sentence message + `vault.WORDS` | printable | 12 | 10 (dictionary) | 0 (letters never fit within 18) |

**Rough time per room** (my guess; test it in class): Room 0 5-10 min; Room 1 10-20; Room 2 10-20; Room 3 5-15; Room 4 15-30. In a 60-minute event, many S1 teams will reach Room 3. That is fine if points reward getting far, not only finishing.

---

### 8. Bonus and side challenges

All of these use the same right/wrong-per-place lock.

| Bonus | Track | How it works | Lesson |
|---|---|---|---|
| **Room 0: Visitor badge** | both | the warm-up above | API, robot, playing by hand |
| **Deposit boxes** | both | the 40 boxes already modelled on the vault's left wall (`rooms.ts`). `vault.BOXES`: 40 locks of 3 digits, 13 tries each. Every box prints a funny item ("ADAM's diary: day 400, still pretending"); one holds a bonus flag | nested loops and reuse, for teams that finish early |
| **Worn keys** | both | 10 places; `vault.ALPHABET` is 95 characters but the budget is 15. The camera picture shows 8 worn keys; students read them off the screen and use them as their alphabet | a clue from the picture, not the text |
| **Visitor plate** | L2, S1 Hard | format `AB-1234`; budget 30. A list per place needs 27 at most; one alphabet of A-Z0-9 plus "-" usually needs more than 30 (worst case 38, not simulated) | the per-place idea in a smaller form |
| **Blind keypad** | L2 | `vault.LENGTH` is hidden; a wrong-length guess raises `ValueError` and costs no try. Use `try/except` in a loop over lengths, then crack the code | try/except (L2 2.1) used for real |
| **Frequency detective** | S1 Hard, L2 | `vault.MESSAGES` holds ADAM's other messages. Count each letter (counting with `if`, S1 3.3.2) to build the order, then open the S1 Hard safe | data first, then the algorithm |
| **Dance-floor lock** | both | the code is a routine of 6 moves; the alphabet is a list of move names (`'wave'`, `'jump'`, `'dance'`, ...). AlgoBot performs every guess on camera. Per-place right/wrong as usual | the parallel trick on words. Needs the robot agent's clips (RobotExpressive has Wave, Jump, Dance, Yes, No, ThumbsUp, Punch) |
| **Fewest tries** | both | a leaderboard of the fewest tries in a winning laser-hall run. Fill-in and stopping early help, but luck matters too, so make it a badge rather than points | optimisation without forcing it |
| **Code golf** | L2 | the shortest working laser-hall program | fun for fast teams |

---

### 9. Ways students might cheat

| Cheat | Possible? | Does it matter? | Answer |
|---|---|---|---|
| Guessing by hand | only with fixed codes | it defeats the point | fixed codes only in Room 0 |
| Pressing Run again and again until naive code gets lucky | yes | no | every budget keeps that chance below 1 in 10,000 per run, most below 1 in a billion |
| Printing the secret (`dir(vault)`, `vault.__dict__`, Pyodide `import js`) | only if the runtime leaks it | yes | runtime: the secret lives in a worker closure, never on Python objects or `globalThis` |
| Replacing `vault.check` in Python | trivially | only if "open" trusts Python | runtime: the open state belongs to the lock |
| Catching the alarm with `try/except` (L2) | yes | only if the vault keeps answering | the vault stays dead for the rest of the run |
| Browser devtools (editing JS or React state, faking a solve) | yes, always, while checking runs in the browser | rare among these students | backend: verify solves by replaying seeded codes, or accept the risk and supervise. A school event does not need bank-level security |
| Sharing codes between teams | no use | no | fresh codes every run |
| Copying a **solution program** between teams | yes | partly | see below |
| AI chatbots writing the code | yes | **the biggest risk** | a room rule (no phones or AI tabs) and teacher supervision. Not solvable in code |
| Collecting ADAM's messages over many runs and hard-coding them | yes | no | that *is* a dictionary attack. Good for them |
| Wrong-length or out-of-alphabet guesses to probe | yes | no | they reveal nothing new |

**Copying solution programs.** The program is generic: it works for any code, so copying it is copying the *idea*. Within a team it is collaboration and expected. Between teams it skips the learning, much like copying homework. My view:

- Announce a rule: "share ideas, not code".
- Award more points for solving earlier, so late copying pays less.
- Let the backend **flag** identical submissions for the host to look at, and never punish automatically, because many correct solutions will look alike.
- Ask the top teams to explain their program out loud at the end. That is a good lesson in itself.

---

### 10. What "solved" gives (kept light: the backend owns scoring)

1. **On camera:** the doors slide, the lasers switch off, the elevator climbs floor by floor, the vault swings open. AlgoBot celebrates automatically; students can add `robot.dance()`.
2. **In the output pane:** `DOOR OPEN in 91 tries` and a short flag, for example `HEIST{laser-hall-7KQ4-...}`. The flag should be derived from the event secret, team and room, not from the code, which changes every run. The flag is the fallback if there is no backend (the teacher checks it); with a backend the solve is recorded automatically.
3. **Next room unlocks** (already in `Game.tsx` as `cracked[i - 1]`).
4. **Points:** suggested weights 100 / 200 / 300 / 400 for Rooms 1-4, Room 0 worth 0 or 50, hints costing a share of the room's points. **Tries in the winning run** make a good tie-breaker and reward fill-in and frequency order without requiring them.
5. **After the safe:** the ADAM reveal.

---

### 11. Recommended defaults (Normal preset)

| Room | Track | Code | `ALPHABET` shown | Limit | Codes | Lock | Starter | Intended (worst) | Naive passes | Aha |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 Badge | both | 3 places | digits | none | fixed per player | strict | full | by hand | n/a | "the lock says where I'm right" |
| 1 Front door | S1 | 6 | A-Z0-9 (36) | none | fresh every Run | strict | guided | 217 | n/a (hand-solving fails) | "a loop tries them all for me" |
| 1 Front door | L2 | 8 | letters+digits (62) | none | fresh | strict | guided | 384 | n/a | same, with `range`/`break` |
| 2 Laser hall | S1 | 16 | printable (95) | 120 | fresh | strict | guided | 96 | 7e-13 | "same character in every place" |
| 2 Laser hall | L2 | 20 | printable | 100 | fresh | strict | guided | 95-96 | 1.5e-19 | same, written as a function |
| 3 Elevator | S1 | 10 floors x 6 | digits | 15 per floor (clock: 4 s per try) | fresh | strict | guided | 11 per floor | 1e-23 | "a loop around my loop" |
| 3 Elevator | L2 | 10 mixed floors | per floor | \|A\|+5 per floor | fresh | strict | guided (`crack` stub) | \|A\|+1 per floor | 4e-44 | "one function opens any lock" |
| 4 Safe | S1 | lowercase ADAM message, 32-44 | printable | 32 | fresh (from a pool of 86) | strict | guided | 28 | 0 | "use the clue: shrink the alphabet" |
| 4 Safe | L2 | one-sentence message, 36-46 | printable | 30 | fresh (pool of 42) | strict | guided | 27 | 0 | "each place tries its own list" |

The vault rules from sections 1 and 3:

- `check` takes a list or a string and returns a list of bools.
- Checks are free once a lock is open.
- A wrong length raises an error and costs no try.
- After an alarm the vault stays dead for the rest of the run.
- The secret is never visible to Python.
- One budget per lock.

---

### 12. Open questions for the teacher

1. **Is `senior-1.csv` the whole Senior 1 course, or only what has been taught so far?** It stops at tuples and enumerate, with no `range`, `return` or `break`. If more is coming before the event, S1 can use simpler code.
2. **What did Level 2 students learn before Level 2?** Their review covers `range`, `return`, `max`, `sorted` and `import`, which the S1 export never teaches, and their course never shows `enumerate`, `append` or nested loops. Is it safe to assume they know the whole S1 content too?
3. Is it OK to teach two tiny ideas inside the game: (S1) `for c in 'abc':` loops over a text, and (L2) `'abc'[1]` indexes a text?
4. Should the elevator's **"60 seconds" become a per-floor tries budget**, optionally shown as a keypad clock (4 s per try)? A real clock does nothing once codes change on every Run.
5. Are you happy with **a new code every Run** for Rooms 1-4? It means the code itself cannot be typed in as the flag (see section 10).
6. Should **sticky locks** be used only in Easy, or in Normal too for S1?
7. **Copying programs between teams:** allowed, forbidden, or "ideas yes, code no"?
8. **ADAM's messages** (drafts in `adam_messages.py` and `pools.py`): is the tone right? Which lines should go or be added? If you change the S1 Hard pool or the L2 pool, the budget needs rechecking (the script takes seconds).
9. Should hints cost points, and how much? Should Room 0 give points?
10. How long will the first events be, and which preset should each group get? I suggest Normal for both, or S1 Easy if the class is new to nested loops.
11. Room 0 has no 3D scene of its own. Is reusing the lobby camera (the badge reader on the wall) fine?
12. Which bonus rooms appeal for the first event? I would start with **Deposit boxes** (the boxes already exist in 3D) and **Worn keys**.

---

### Appendix: the scripts (in `dev/puzzle-sims/`)

| File | What it does |
|---|---|
| `sim_random.py` | exact try distributions for random codes; P(pass) for each budget; per-lock vs shared budgets |
| `sim_sentences.py` | the full ADAM pool: ASCII, alphabetical, frequency and per-place orders; dictionary attack |
| `sim_sentences2.py` | the curated pools (S1 Hard, L2 one-sentence) and three dictionary variants |
| `check_budgets.py` | the extra probabilities used in the preset tables |
| `adam_messages.py`, `pools.py` | draft message pools (content for the teacher to edit) |
| `mock_vault.py`, `sol/*.py`, `run_solutions.py`, `run2.py`, `run3.py` | a stand-in vault, and the student code from this section run 300 times each |

Run them with `py <file>` from `dev/puzzle-sims/`.

---

## Part 2. Running Python in the browser

> **Merge note.** Part 0 (0.6) overrides this part in five places:
> - **Time limits (§3):** the elevator uses Part 1's per-floor tries budget. The robot clock is only a display (4 s per try).
> - **`lock.open()`** in the prelude sketch is dropped. `check` is the only verb.
> - **Replay pacing (§2):** use Part 3's director, not the pacing suggested here.
> - **Senior 1 starters (§11):** use Part 1's list-only versions. The Senior 1 elevator needs no `crack()` function.
> - **The secret (§9):** the worker checks guesses against per-position hashes from the backend (Part 4 §2), not a plain code. This part is right that hashes stop nobody who can write JavaScript, but they keep the code out of the Network tab for about 40 lines.

> **Short answer to "hard-coded template, or a JavaScript library to include Python?"**
> Use a real Python interpreter: **Pyodide**, which is actual CPython 3.14 compiled to WebAssembly, running in a Web Worker and self-hosted from `/public`. A hard-coded template can't run the thing the whole CTF is built on: a student's own loop that reacts to what `vault.check()` says. "Templates" still matter, but as the **starter code** inside a real editor, not as a replacement for the interpreter (see §11).
>
> The student's program runs **instantly** in the worker. Every check, print and robot action goes into an event log, and the camera, lock panel and output pane **replay** that log at a speed you can watch (§2). Time limits are counted on a **robot clock**, not the wall clock (§3).

How the numbers were measured: download sizes come from the npm tarballs I downloaded (Node's zlib at gzip level 9 and brotli quality 11). Timings were taken in Node 24.4.1 on the developer machine, not on a school laptop, so expect a UHD 620 laptop to be roughly 1.5 to 3 times slower. Error-message samples were produced by running each interpreter, not copied from memory.

---

### 0. What the students know, and why it matters to the runtime

I scanned `dev/curriculum/senior-1.csv` and `level-2.csv` for Python features:

| | Senior 1 | Level 2 |
|---|---|---|
| Loops, lists, if/elif, functions (`def`), tuples, `enumerate` | yes | yes (review) |
| `return` | **never appears in the export** | yes |
| `import` (math, random) | no | yes |
| `try` / `except` | no | **yes, a whole lesson** |
| `input()` | mentioned as a concept | used in exercises |
| f-strings | barely (4 mentions) | a few |
| Reading tracebacks ("last line first") | no | yes, a lesson |

What this means for the runtime:
- **Level 2 knows `try/except`.** Alarm and time-out exceptions must not be "catchable away" (§4, §5).
- **Senior 1 may not know `return`.** The elevator starter (`def crack(lock): ... return code`) and any "we call your function" harness need a version without `return` for that track (§11). This is a flag for the **puzzles section**.
- Level 2 students have been taught to read real tracebacks, so we should show **real CPython messages**, not an imitation (§1, §7).
- They will reach for `input()` out of habit, so it needs a friendly answer (§6).

---

### 1. Interpreter options

#### 1.1 Comparison table

| | **Pyodide** (CPython on WASM) | **MicroPython WASM** | **Skulpt** | **Brython** | **Server-side CPython** | **No interpreter** (template, blocks, pattern match, toy interpreter) |
|---|---|---|---|---|---|---|
| Version checked | 314.0.8 (Python 3.14.2), Dec 2026 | 1.29.0-6 (PyScript variant), Aug 2026 | npm 1.2.0 (2022); GitHub active Dec 2026 | 3.15.1, Dec 2026 | any | n/a |
| Download (compressed, on the wire) | **≈5.5 MB brotli / ≈6.4 MB gzip** (13.5 MB raw) | **≈0.2 MB** | ≈0.2 MB (core + stdlib) | ≈0.2 MB core + up to 0.86 MB stdlib | 0 | 0 |
| Startup after download | **≈2.9 s measured** (Node, fast PC); expect 3–6 s on a school laptop. Each later Run is instant. | **30 ms measured** | instant | fast (<0.5 s, estimated) | network round trip plus container start, on every Run | 0 |
| CPython fidelity | **Identical.** Real messages, `Did you mean`, `^^^` carets, `IndentationError`, the full stdlib | Partial. `IndentationError` comes out as `SyntaxError: invalid syntax`; `name 'x' isn't defined`; `unsupported types for __add__: 'str', 'int'`; **`random.shuffle` missing** (all verified) | Partial. `SyntaxError: bad input on line 2` for both a missing indent and a missing colon; Python-2 style `cannot concatenate 'str' and 'int' objects` (verified) | Good syntax coverage, CPython-like but not identical errors; `time.sleep` raises an error; `input()` opens `window.prompt` | Identical | Not Python |
| Stopping infinite loops | Interrupt buffer (needs SharedArrayBuffer and COOP/COEP headers), **or** kill the worker; loop-step limit via `sys.monitoring` works (measured) | Kill the worker; a `settrace` build ships in the package | **Built in** (`execLimit`, `killableWhile`; stopped `while True` after 2 s in my test) | Freezes the tab unless it runs in a worker; then kill the worker | OS CPU limits | n/a |
| Blocking calls to JS (`robot.dance()` waits for the animation) | Possible with JSPI `run_sync` (Chrome/Edge 137+), SharedArrayBuffer, or sync XHR; **not needed with the replay design** | Same options as Pyodide | **Built in** ("suspensions") | No (needs a worker plus extra tricks) | Natural, but animations then have to stream over the network | n/a |
| Self-host / offline | Yes (copy 5 files into `/public`) | Yes | Yes | Yes | Needs a server and internet | Yes |
| Licence | MPL-2.0 (file-level copyleft; fine to use unmodified) | MIT | MIT | BSD-3-Clause | depends on the sandbox you pick | n/a |
| Maintenance | Very active; yearly major version tied to the Python version | Active (MicroPython + PyScript) | Repo active, npm releases stale (you'd build from GitHub) | Active, essentially one maintainer | You maintain it | You maintain it |
| Fit with Next 16 | Module worker (`new Worker(new URL(...), {type:"module"})`, which Turbopack bundles) plus static files in `/public` | Same | Global script (`Sk`) | Script-tag oriented, DIY worker | API route plus a separate sandbox service | Trivial |

#### 1.2 Discussion

**Pyodide (recommended).** This is the real CPython, so every error, every f-string and every stdlib module (`random`, `string`, `math`, `time`) behaves exactly like the Python the students use in class. That matters most for the Level 2 group, who were taught to read tracebacks. The cost is size: about 5.5 MB compressed, downloaded once and then cached. Version 314 changed two things that affect us: classic workers are no longer supported (**the worker must be `type: "module"`**), and `pyodide.asm.js` was renamed `pyodide.asm.mjs` ([314 release notes](https://blog.pyodide.org/posts/314-release/)). The new version number follows the Python version (314 means Python 3.14) ([RFC #6084](https://github.com/pyodide/pyodide/issues/6084)). Python 3.14 also gives us `sys.monitoring`, a cheap way to put a step limit on loops (§5). MPL-2.0 only obliges us to share changes we make to Pyodide's own files. We won't change them; we just keep its licence file next to them.

**MicroPython WASM (the light fallback).** It is tiny (0.2 MB) and starts in 30 ms, which is very attractive on slow Wi-Fi. But I ran it, and the beginner-facing differences are exactly the ones that hurt: an indentation mistake becomes a generic `SyntaxError: invalid syntax`, there are no source lines or carets in tracebacks, the wording differs from class ("isn't defined"), and `random.shuffle` doesn't exist. Keep it in mind only if Pyodide's download turns out to be unbearable on the school network.

**Skulpt.** Small, with step limits and "suspensions" (a running program can pause and wait for JavaScript) built in. That is genuinely useful for a live robot. But it is not CPython: its error messages are vaguer and partly Python-2 style (verified above), and npm hasn't had a release since 2022. It was a strong choice ten years ago and is a weaker one now.

**Brython.** It translates Python to JavaScript. It is decent on syntax, but `time.sleep()` raises *"Blocking functions like time.sleep() are not supported in the browser"* ([time.py](https://github.com/brython-dev/brython/blob/master/www/src/Lib/time.py)), `input()` falls back to `window.prompt` ([docs](https://www.brython.info/static_doc/3.14/en/syntax.html)), and an infinite loop freezes the whole tab unless you wire up a worker yourself ([browser.worker](https://www.brython.info/static_doc/3.14/en/browser.worker.html)). Its advantages over Pyodide don't matter for us.

**Server-side CPython** (your own Docker or nsjail sandbox, or a service like Judge0 or Piston). It has perfect fidelity and the secret never leaves the server. But it needs a backend (there is none yet), a hardened sandbox (students' code running on your server is a real security job), capacity for a whole class pressing F5 at once, and a round trip over school Wi-Fi on every Run. It also doesn't work offline. It is a better fit for *checking* than for *running*; see the backend section.

**No real interpreter ("hard-coded template" family):**
- *Fill-in-the-blank with precomputed outcomes:* you can only accept the answers you predicted. The student never sees their loop actually run.
- *Choosing or ordering blocks (Parsons problems):* good for warm-ups (the course already uses "sort the lines" exercises), but it isn't programming a heist.
- *Pattern-matching the student's code:* brittle and unfair. `for c in chars:` and `for ch in chars:` must both pass, and correct code gets rejected for looking different.
- *A tiny fake interpreter we write ourselves:* this means writing a Python interpreter in TypeScript, with worse errors than any option above. Months of edge cases for a worse result.

**Recommendation: Pyodide in a module Web Worker, self-hosted.** Keep MicroPython as plan B, behind the same message protocol (§10), so we could swap it in later without touching the game.

---

### 2. The JS ↔ Python bridge: exposing `vault` and `robot`

**The core problem.** The student writes synchronous code:

```python
for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789":
    result = vault.check(c * vault.LENGTH)
    ...
robot.dance()
print("done")
```

The Python side wants `vault.check()` to answer *now*. The camera wants each guess to show for a moment and `robot.dance()` to play for about 3 seconds. A brute force might make 500 checks. Even if the bridge could block, animating every check at human speed would take minutes, so **the picture has to be decoupled from execution speed whichever option we choose.**

#### Option (a): simulate, then play back (recommended)

The worker runs the whole program at full speed. `vault.check()` is answered instantly by the worker, which holds the secret. Every observable thing becomes an event in a log:

```ts
type RunEvent =
  | { k: "out"; text: string }                    // print()
  | { k: "err"; text: string }                    // traceback, friendly hint
  | { k: "check"; lock: number; guess: string; right: boolean[]; tries: number; clock: number }
  | { k: "open"; lock: number; ok: boolean; clock: number }
  | { k: "robot"; action: string; args?: unknown[]; clock: number }
  | { k: "wait"; seconds: number; clock: number } // time.sleep()
  | { k: "alarm" | "timeout" | "steps" | "trunc" };
```

The worker sends the log in batches every ~50 ms *while it runs*, so playback starts at once even for a long run. The main thread plays the batches back: the lock panel steps through guesses (fast at first, then faster), robot actions play at their natural length, and print lines appear in exactly the order they happened.

- **Pros:** no special headers, works in every browser, deterministic, the interpreter never waits on the UI, and the result is known immediately (so it can be saved at once even if the student closes the tab mid-playback). `time.sleep()` becomes a free "pause in the replay", which is fun and costs nothing.
- **Cons:** the robot can't react to anything happening *live* in the 3D scene. Every robot "sensor" (for example `robot.look()`) must be answerable from a pure simulation in the worker, not from three.js. **That is a constraint for the robot API section.** It also rules out a blocking `input()` (§6).

#### Option (b): Worker + SharedArrayBuffer + `Atomics.wait`

The worker posts "dance", then blocks on `Atomics.wait` until the main thread says the animation has finished. This needs `crossOriginIsolated`, so every page must send:

```ts
// next.config.ts: only if we ever choose this option
async headers() {
  return [{ source: "/:path*", headers: [
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Cross-Origin-Embedder-Policy", value: "require-corp" }, // or "credentialless" (no Safari)
  ]}];
}
```

(In Next 16, `headers()` runs before the filesystem, so it also covers `/public` files: `node_modules/next/dist/docs/app/api-reference/config/next-config-js/headers.md`.)

What breaks or costs effort:
- **It has to be site-wide.** `/home` → `/play` is a client-side `router.push` (`JoinScreen.tsx`), so the document is never reloaded. Headers on `/play` alone would do nothing unless we force a full page load.
- Any cross-origin image, script or iframe without CORP/CORS headers is blocked under `require-corp`. That covers future analytics, YouTube embeds and CDN assets. Fonts are fine today because `next/font/google` self-hosts them at build time.
- `credentialless` relaxes this but isn't supported in Safari ([caniuse](https://caniuse.com/mdn-http_headers_cross-origin-embedder-policy_credentialless)).
- COOP `same-origin` breaks pop-up sign-in flows (Google OAuth pop-ups lose `window.opener`). The backend section should know this.

What we would gain: real blocking calls, plus Pyodide's **interrupt buffer** for a clean Stop (§5). We would *still* need playback for check-heavy runs.

#### Option (c): synchronous XHR from the worker, answered by a service worker

The worker makes a synchronous XHR to a fake URL. A service worker holds the request until the main thread replies. This needs no special headers. It is what [sync-message](https://github.com/alexmojaki/sync-message) does, and futurecoder uses it (its `package.json` lists `pyodide`, `pyodide-worker-runner`, `sync-message`, `comsync`). Costs: you have to run a service worker, the first visit sometimes needs a reload before it takes control, the library hasn't been released since 2023, and every blocking call is a network-shaped round trip. That is fine for `input()`, too slow for thousands of checks.

#### Option (d): async

- **`await robot.dance()` written by students:** no. It's a concept they've never seen, and forgetting `await` fails silently.
- **JSPI plus Pyodide's `run_sync`, hidden inside our prelude:** the student still writes `robot.dance()` and our Python wrapper calls `run_sync(js_dance())`. No headers are needed. It requires starting the program with `runPythonAsync` ([Pyodide JSPI post](https://blog.pyodide.org/posts/jspi/)). Browser support: Chrome/Edge 137+ (May 2025, [V8](https://v8.dev/blog/jspi)). Firefox and Safari shipped it in 2026, but sources disagree on the exact versions ([wasm-bindgen guide](https://wasm-bindgen.github.io/wasm-bindgen/reference/jspi.html), [Pyodide changelog](https://pyodide.org/en/latest/project/changelog.html)), and `run_sync` is reported to crash Pyodide on Safari ([issue](https://github.com/hmaarrfk/wgpudawn/issues/1)). This is a reasonable *future* upgrade path for a "live robot" mode, not the foundation.

#### Recommendation: (a) simulate and stream the playback

What it means in practice:
- **print() ordering.** Prints, checks and robot actions sit in one log, so the output pane and the camera stay in step. The prelude flushes `sys.stdout` before every event, so `print("x", end="")` can't drift out of order.
- **Robot animation queue.** `robot` events go into a queue that the three.js robot plays one after another. Each action needs a `play(action): Promise<void>` that resolves when the clip ends. `robot.ts` currently only has `enter/update/dispose` with a fixed walk → turn → wave script, so it needs an action queue: **dependency on the robot API section.** The worker also needs each action's duration as *data* (for the robot clock, §3), so the durations should live in one shared table, for example `src/lib/game/robotActions.ts`, used by both the worker and three.js.
- **Lock panel.** `LockState` (`guess`, `right`, `tries`, `lock`) is updated from each replayed `check` event, at most once per animation frame. Suggested pacing: the first ~10 checks at about 4 per second so a beginner can follow, then speeding up to about 60 per second, with check playback capped at about 10 s in total. Robot actions always play at full length. A **Skip** key jumps straight to the final state.

---

### 3. Time limits ("You have 60 seconds")

If the code runs in milliseconds, what does "60 seconds" mean? The purpose of the limit is to **force automation** (a function and a loop) instead of guessing by hand.

| Option | How it works | Verdict |
|---|---|---|
| **Wall clock since the room opened** | A real countdown starts when the student enters the elevator | Punishes slow typing and reading rather than bad algorithms. Unfair across laptops and when the teacher interrupts. Doesn't stop hand-guessing either. **No.** (It's fine as a *scoreboard* tiebreak, which is the backend section's call.) |
| **Wall-clock time of one run** | The program must finish within 60 real seconds | Any loop finishes in milliseconds, so it constrains nothing, and it depends on the machine. **No.** |
| **Robot clock** | Every action costs fixed *robot time*: typing a guess 0.1 s, opening a floor door 1 s, `robot.dance()` 3 s, `time.sleep(x)` x seconds. The budget is 60 robot-seconds **per run**. | Deterministic, the same on every laptop, and *fewer checks = more time left*, so it rewards better algorithms. The replay shows it as a countdown. **Recommended.** |
| Robot clock **plus codes reshuffled every run** | As above, and the elevator's 10 codes are new on every Run | This is what actually forces automation: you can't read results, edit, and run again by hand, because the codes change. **Recommended for the elevator.** |

The numbers are the puzzles section's call. A sanity check: with per-position feedback, a code over an alphabet of about 95 characters takes at most ~95 checks (one per candidate character tests every position at once). So 10 locks cost at most ~950 checks. At 0.05 s each that is ~48 s, close to a 60 s budget. Tune the costs and the alphabet together.

What the student sees:
- When the robot clock runs out, the worker raises `OutOfTime`, the elevator "drops back to floor 1" in the replay, and the output says *"Time's up. AlgoBot was still typing on floor 4."*
- `vault.time_left()` (robot seconds) can be offered for Level 2 students who want to plan.
- `time.time()` stays real so it doesn't confuse anyone. Only `time.sleep()` is moved onto the robot clock.
- `LockPanel` currently shows a static `clock(task.limit.seconds)`. It should show `limit - clock` from the latest replayed event.

---

### 4. The tries budget

The vault counts checks. **The count lives in the worker's JavaScript**, not in a Python object the student can reset. The puzzles section chooses the rules; here are the mechanisms the runtime can support:

1. **Exception that stops the program (default).** Check 121 raises `AlarmTriggered: The alarm went off after 120 tries!`, the camera shows red lights in the replay, and the run is marked failed.
   - Level 2 knows `try/except`, so make it a `BaseException` subclass (a plain `except Exception:` won't catch it). Also make **the vault stay tripped**: every later check raises again and returns nothing. And since the JS side records "alarm" no matter what Python does, even a bare `except: pass` gains nothing.
2. **Reshuffle on alarm.** After an alarm, the code changes, so what was learned in that run is worthless. This is the natural partner to a per-run budget.
3. **Per-run vs per-room budget.** A per-run budget only means something if the secret is new on every run (or reshuffled on alarm). Otherwise a student can spend 120 tries, print what they learned, hard-code it, and run again. A per-room budget that persists across runs needs storage (localStorage now, the backend later).
4. **Cooldown after an alarm** (e.g. a 30 s lockout). Note: the brief says checking has *no cooldown*. An alarm lockout is a different thing, but the puzzles section should decide whether it contradicts the design.
5. **Score penalty instead of a block.** It's possible, but it needs the backend.

Also worth deciding:
- Does a wrong-length guess cost a try? I suggest no, and to raise a friendly `ValueError`: *"The keypad has 6 places; your guess has 5."*
- The lock panel already shows `tries: n / max`.

---

### 5. Runaway code (infinite loops, huge outputs)

Classic beginner bugs: `while n < 5: print(n)` (forgot `n += 1`), and a loop with no `vault.check` in it. The tools available:

| Tool | Catches | Cost |
|---|---|---|
| **Loop-step limit via `sys.monitoring`** (Python 3.12+): count `JUMP` events (each loop pass) in the student's file only, raise after N | `while True: pass`, forgotten increments, runaway `for` loops | Measured: a tight 1M-iteration loop took 2.3× longer with it on (with `sys.settrace` it took 5.3×). Stopped `while True: pass` after 1M steps in ~0.7 s. |
| **Output cap** in the stdout writer (e.g. 1,000 lines or 100 KB per run) | `print` in an endless loop, flooding the page | Free. Past the cap, drop further prints and add *"(AlgoBot's printer ran out of paper: 48,213 more lines hidden)"* |
| **Event cap** (e.g. 20,000 checks per run) | Endless loops that keep calling `vault.check` | Free (tries/time budgets usually catch these first) |
| **Watchdog:** the main thread kills the worker if a run hasn't finished in ~15 s of wall time | Single huge C-level operations the step counter can't see (`"a" * 10**10`, `2**10**8`), and anything weird | Costs a worker restart |
| **Stop key** = `worker.terminate()` and start a new worker | Anything | 3–6 s to start Python again (files come from the HTTP cache; only start-up time) |
| **Interrupt buffer** (`pyodide.setInterruptBuffer`, write `2` to raise `KeyboardInterrupt`) | Anything, without losing the interpreter | Needs SharedArrayBuffer, so COOP/COEP on the whole site ([Pyodide docs](https://pyodide.org/en/stable/usage/keyboard-interrupts.html)) |

Notes:
- **The worker can't receive a "stop" message while Python is running** (it never returns to its event loop). It *can* still post events out. So without SharedArrayBuffer, Stop has to mean "terminate".
- The step-limit exception has the same `except:` problem as the alarm: once over the limit, raise again on *every* following loop step, so swallowing it achieves nothing.
- **Warm spare worker vs respawn on demand.** A spare Pyodide costs roughly another 50–100 MB of RAM and a few seconds of CPU on a modest laptop. Since the step limit handles nearly every beginner infinite loop with a clear message, terminate will be rare. **Recommendation: respawn on demand** with a "Rebooting AlgoBot's brain…" line. Add a warm spare only if testing shows students press Stop often.
- **Optional upgrade:** if we ever send COOP/COEP, the same code can check `self.crossOriginIsolated` and use the interrupt buffer when it's available, falling back to terminate.

Friendly message when the step limit hits:
```
Stopped: your loop went round 5,000,000 times without finishing.
Hint: does something inside the loop change, so the loop can end?
```

---

### 6. print(), input(), the stdlib, imports

- **print():** a Pyodide `setStdout({ write })` handler appends `out` events to the log (decoding with `TextDecoder(..., { stream: true })` so accented letters split across chunks stay intact). stderr goes to `err` events, which we render dimmer or inverse in the output pane.
- **input().** In the replay design there is nothing to wait on. Options:
  1. **Replace it with a friendly error (recommended):** *"AlgoBot can't hear you: there's no keyboard inside the vault. Put the value in a variable instead, like `guess = "A7#Q2!"`."*
  2. Pre-filled input: a small "keyboard tape" field whose lines feed `input()` in order. It works with replay, but it's more UI for little gain.
  3. Real blocking `input()` through SharedArrayBuffer or a service worker (§2 b/c). Not worth it for this game.
- **Allowed modules:** `random`, `string`, `math`, `time`. Probably also `itertools` and `collections` (harmless, and a stronger Level 2 student may know them). All of them are in Pyodide's built-in `python_stdlib.zip`, so no extra downloads.
- **Blocked modules:** `js`, `pyodide`, `pyodide_js`, `_pyodide`, `micropip` (these reach the worker's JavaScript), plus `os`, `sys`, `builtins`, `importlib`, `inspect`, `gc`, `ctypes`, `subprocess`, `socket`, `urllib`, `http`, `requests`, `threading`, `asyncio`, `sqlite3`.
  - How: the student's globals get their **own copy of `__builtins__`** with a guarded `__import__` and a replaced `input`. This also means a student who overwrites `print` only breaks their own run, not the next one.
  - Message: *"AlgoBot only packed random, string, math and time."*
  - This is a speed bump for beginners, not a security wall (`().__class__.__base__.__subclasses__()` tricks exist). See §9.
- **Starting fresh each run:** reuse one interpreter, but give every run a **new globals dict, new `vault` and `robot` objects**, and a fresh builtins copy. Modules like `random` stay imported across runs, which is harmless.

---

### 7. Beginner-friendly errors

**Clean tracebacks (verified).** Compile the student's code on its own, with `filename="task1.py"` (never glued onto our prelude, so **line numbers are theirs**). Register the source in `linecache` so the traceback shows the line and the carets. Then drop every frame that isn't from `task1.py`. Real output from the test:

```
Traceback (most recent call last):
  File "task1.py", line 4, in <module>
    print(crack("a"))
          ~~~~~^^^^^
  File "task1.py", line 2, in crack
    return lock + 1
           ~~~~~^~~
TypeError: can only concatenate str (not "int") to str
```

Without this filtering, Pyodide's default traceback opens with four frames from `/lib/python314.zip/_pyodide/_base.py`, which is pure noise for a 14-year-old.

**A plain-English hint in the game's voice** under the real traceback (the real message comes first, because Level 2 is learning to read it). Options:

1. **Our own table of ~12 common errors (recommended).** It's small, in the game's tone, and easy to tune after the first event. For example:
   - `NameError` → *"AlgoBot doesn't know the word `nmae`. Check the spelling. Python also cares about capital letters."*
   - `IndentationError: expected an indented block` → *"Line 2 must be pushed in by 4 spaces, because the line above ends with a colon."*
   - `TypeError: can only concatenate str` → *"You tried to glue text and a number with +. Turn the number into text first: `str(5)`."*
   - `IndexError` → *"You asked for place 6 of a list that only has 6 places. Places start at 0, so the last one is 5."*
   - `SyntaxError: expected ':'` → *"Lines that start with `for`, `if`, `while` or `def` end with a colon."*
   - `AlarmTriggered`, `OutOfTime`, step limit → the story messages above.
2. **[friendly-traceback](https://github.com/friendly-traceback/friendly-traceback)** (MIT, pure Python, still maintained, also speaks French). Very thorough, but it adds import time and size, and its tone isn't ours. Fine for a later "explain more" button.
3. **No hints.** Acceptable for Level 2; harsh for Senior 1.

The hint table lives in TypeScript (`hints.ts`), matched on the error type and message. The worker sends `{ type, message, line }` along with the formatted traceback, and the editor can highlight `line`.

---

### 8. Loading strategy

**Self-host, don't use a CDN.** Pyodide loads from jsDelivr by default. School filters often block CDNs or make them slow, and an outage would kill the event. Copy the five core files from `node_modules/pyodide` into a **versioned** folder:

```
public/pyodide/314.0.8/
  pyodide.mjs          (17 KB)
  pyodide.asm.mjs      (1.25 MB raw → 0.21 MB br)
  pyodide.asm.wasm     (9.6 MB raw → 2.74 MB br / 3.59 MB gzip)
  python_stdlib.zip    (2.55 MB, already compressed)
  pyodide-lock.json    (119 KB → 20 KB)
  LICENSE              (MPL-2.0 notice)
```

Do it with a tiny `scripts/copy-pyodide.mjs` run from `postinstall`, so the copy always matches `package.json`. (Alternatively commit the files, about 13.5 MB in git.) No other Pyodide packages are needed.

**Caching.** Next serves `/public` without long cache headers. The folder is versioned, so it's safe to mark it immutable (Next allows custom `Cache-Control` on non-hashed files: `headers.md`, "Cache-Control" section):

```ts
// next.config.ts
async headers() {
  return [{ source: "/pyodide/:path*", headers: [
    { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
  ]}];
},
```

Also check that the host sends `.wasm` compressed (`Content-Encoding: br` or `gzip`). Otherwise the wasm file is 9.6 MB instead of about 3 MB.

**Start early.** Create the worker as a **module-level singleton** (`getRunner()`), not inside a component, and call `warmUp()` when the student reaches `/home` (or even the login screen) at idle time. Navigation to `/play` is client-side, so the same worker survives and is usually ready by the time they reach the first room. `/play` shows `python: loading… / ready` in the output pane. F5 pressed before Python is ready queues the run rather than failing.

**Service worker (Cache Storage):** optional. It helps if a school proxy strips cache headers, or for offline play. HTTP caching is usually enough, so add it only if testing shows students re-downloading.

**Size budget and the network.** The runtime costs ≈5.5–6.4 MB once per laptop (for comparison, `xbot.glb` alone is 2.8 MB). A class of 25 downloading at the same moment is about 150 MB through the school's connection; at a real-world 10–20 Mbit/s that is 1–2 minutes. Practical advice for the teacher: **have students open the site at the start of the lesson** (the briefing screen buys the time), and test the school network once beforehand.

Bundling notes for Next 16:
- `new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })` is bundled by Turbopack (`node_modules/next/dist/docs/app/guides/lazy-loading.md`, "new URL() and new Worker()").
- Inside the worker, load Pyodide from `/public` with `import(/* turbopackIgnore: true */ url)` so the bundler doesn't try to rebundle Pyodide.
- Install `pyodide` from npm anyway, for the TypeScript types (`import type { PyodideAPI } from "pyodide"`) and as the source of the copied files.
- If a Content Security Policy is added later, it needs `'wasm-unsafe-eval'` (Next CSP guide).

---

### 9. Client-side secrecy

Where the secret lives, from worst to best:

1. **React state or localStorage on the main thread:** visible in devtools (Application tab, React devtools). Avoid.
2. **A Python attribute** (`vault._code`): the real danger. **Curious kids type `print(vault)`, `dir(vault)` or `vault.__dict__`**, and closures leak through `check.__closure__`. No devtools needed. Avoid.
3. **A JavaScript closure inside the worker module (recommended).** Python only gets a `check(guess)` function through `registerJsModule`. Blocking `import js` and `import pyodide` stops Python from walking over to the worker's globals. Finding the secret then means opening devtools, picking the worker thread in the debugger and setting a breakpoint, which is well beyond this audience. Generate it with `crypto.getRandomValues` in the worker. The main thread only ever sees guesses and right/wrong, never the secret.
   - If a code must survive a worker restart (non-reshuffled rooms), derive it from a seed: `hash(eventCode + room + playerName)`. The backend can recompute it later to verify a claimed crack. A student reading our JavaScript can recompute it too, which is accepted at this level.
4. **Server-side checking:** the only real protection. → **Backend section.** The trade-off: a synchronous XHR per check from the worker (it is allowed in workers) costs one network round trip per guess. Fine for a 30-try safe; too slow for a 950-check elevator on school Wi-Fi. A mixed model (server checks only the safe, or only the final answer) is the backend section's call.

Also note: "room cracked" is decided on the main thread from the log, so a student could fake it from the console. Again, beginners won't, and the backend section owns anti-cheat. Hashing the secret per position adds no real protection (a 95-character alphabet is trivial to brute-force), so don't bother.

---

### 10. Architecture sketch

#### Files

```
src/lib/python/
  protocol.ts     message and event types shared by worker and page
  worker.ts       module worker: loads Pyodide, holds secrets, runs code, streams events
  prelude.ts      the Python prelude as a string (Vault, Lock, Robot, run_student)
  runner.ts       main-thread singleton: warmUp(), run(), stop(), respawn, watchdog
  replay.ts       plays events back at a watchable pace; skip()
  hints.ts        plain-English explanations for common errors
scripts/copy-pyodide.mjs   postinstall: node_modules/pyodide → public/pyodide/<version>/
src/lib/game/robotActions.ts   action names and durations (shared with the robot section)
```

(The prelude is a TS string export rather than a `.py` file, so we need no raw-file loader config in Turbopack.)

#### Message protocol

```ts
// protocol.ts
export interface TaskSpec {
  file: string; length: number; locks: number; alphabet: string;
  tries?: number;          // alarm budget
  seconds?: number;        // robot-clock budget
  reshuffle: boolean;      // new secret every run
  seed?: string;           // for stable codes
}
export type ToWorker =
  | { type: "run"; runId: number; code: string; task: TaskSpec };
export type FromWorker =
  | { type: "status"; phase: "loading" | "ready"; version?: string }
  | { type: "events"; runId: number; events: RunEvent[] }          // every ~50 ms or 200 events
  | { type: "done"; runId: number; status: "ok" | "cracked" | "error" | "alarm" | "timeout" | "steps";
      error?: { type: string; message: string; line?: number; traceback: string };
      stats: { checks: number; robotSeconds: number; ms: number } };
```

#### The Python the student sees

```python
# task1.py
guess = "A7#Q2!"
result = vault.check(guess)      # [True, False, False, True, False, False]
print(result)
robot.dance()                    # plays on the camera
```

(What `check` returns, a list of booleans or a string like `"✓✗✗✓✗✗"`, is for the puzzles and robot API sections. Senior 1 knows lists and `True/False`, so a list is natural.)

#### prelude (Python, abridged)

```python
import sys, traceback, linecache, builtins, _heist   # _heist = the JS module from the worker

class AlarmTriggered(BaseException): pass   # BaseException: "except Exception" won't catch it
class OutOfTime(BaseException): pass
class TooManySteps(BaseException): pass

class Lock:
    def __init__(self, n, length):
        self._n, self.LENGTH = n, length
    def check(self, guess):
        sys.stdout.flush()                      # keep print() and checks in order
        if not isinstance(guess, str):
            guess = "".join(guess)
        if len(guess) != self.LENGTH:
            raise ValueError(f"The keypad has {self.LENGTH} places; your guess has {len(guess)}.")
        r = _heist.check(self._n, guess)        # JS holds the secret, counts tries and the clock
        if r == "alarm":   raise AlarmTriggered("The alarm went off!")
        if r == "timeout": raise OutOfTime("Time's up!")
        return list(r.to_py())
    def open(self, code):
        sys.stdout.flush()
        return bool(_heist.open(self._n, str(code)))

class Vault(Lock):                              # one-lock rooms: vault.check(); elevator: vault.LOCKS
    def __init__(self, spec):
        super().__init__(0, spec.length)
        self.LOCKS = [Lock(i, spec.length) for i in range(spec.locks)]
    def time_left(self):
        return _heist.time_left()

class Robot:
    def dance(self):  sys.stdout.flush(); _heist.robot("dance")
    def wave(self):   sys.stdout.flush(); _heist.robot("wave")
    # ...the actual list comes from the robot API section

ALLOWED = {"random", "string", "math", "time", "itertools", "collections"}
def _guarded_import(name, *a, **k):
    if name.split(".")[0] not in ALLOWED:
        raise ImportError(f"AlgoBot only packed {', '.join(sorted(ALLOWED))}.")
    return builtins.__import__(name, *a, **k)
def _no_input(prompt=""):
    raise RuntimeError("AlgoBot can't hear you: there's no keyboard in the vault. Put the value in a variable.")

def run_student(src, spec, max_jumps=5_000_000):
    fn = spec.file
    linecache.cache[fn] = (len(src), None, src.splitlines(True), fn)
    safe = dict(vars(builtins), __import__=_guarded_import, input=_no_input)
    ns = {"__name__": "__main__", "__builtins__": safe, "vault": Vault(spec), "robot": Robot()}
    try:
        code = compile(src, fn, "exec")
    except SyntaxError as e:
        return _report(e, None)
    M = sys.monitoring; jumps = 0
    def on_jump(code_obj, *_):
        nonlocal jumps
        if code_obj.co_filename != fn:
            return M.DISABLE                    # never count our own frames
        jumps += 1
        if jumps > max_jumps:
            raise TooManySteps()                # raised again on every later step, so except: can't swallow it
    M.register_callback(M.PROFILER_ID, M.events.JUMP, on_jump)
    M.set_events(M.PROFILER_ID, M.events.JUMP)
    try:
        exec(code, ns)
    except BaseException as e:
        tb = e.__traceback__
        while tb and tb.tb_frame.f_code.co_filename != fn:
            tb = tb.tb_next                     # hide run_student and exec
        return _report(e, tb)
    finally:
        M.set_events(M.PROFILER_ID, 0)
        M.register_callback(M.PROFILER_ID, M.events.JUMP, None)
        sys.stdout.flush()
```

(`M.use_tool_id(M.PROFILER_ID, "algoheist")` runs once at startup. `_report` formats the traceback with `traceback.format_exception(type(e), e, tb)`, writes it to stderr, and returns `{type, message, line}`.)

#### worker.ts (abridged)

```ts
/// <reference lib="webworker" />
import type { PyodideAPI } from "pyodide";
import type { ToWorker, RunEvent, TaskSpec } from "./protocol";
import { PRELUDE } from "./prelude";
import { ROBOT_SECONDS } from "@/lib/game/robotActions";

const BASE = "/pyodide/314.0.8/";
const COST = { check: 0.05, open: 1 };        // robot seconds; tuned by the puzzles section
let batch: RunEvent[] = [], runId = 0, lastFlush = 0;

function emit(e: RunEvent) {
  batch.push(e);
  const now = performance.now();
  if (batch.length >= 200 || now - lastFlush > 50) flush(now);
}
function flush(now = performance.now()) {
  if (batch.length) postMessage({ type: "events", runId, events: batch });
  batch = []; lastFlush = now;
}

// secrets and counters live only in this closure, never on globalThis or in Python
let secrets: string[] = [], tries = 0, clock = 0, spec!: TaskSpec, tripped: "" | "alarm" | "timeout" = "";

const heist = {
  check(lock: number, guess: string) {
    if (tripped) return tripped;
    tries++; clock += COST.check;
    if (spec.tries && tries > spec.tries) { tripped = "alarm"; emit({ k: "alarm" }); return tripped; }
    if (spec.seconds && clock > spec.seconds) { tripped = "timeout"; emit({ k: "timeout" }); return tripped; }
    const right = [...guess].map((c, i) => c === secrets[lock][i]);
    emit({ k: "check", lock, guess, right, tries, clock });
    return right;
  },
  open(lock: number, code: string) { /* compare, clock += COST.open, emit "open" */ },
  robot(action: string) { clock += ROBOT_SECONDS[action] ?? 1; emit({ k: "robot", action, clock }); },
  time_left() { return Math.max(0, (spec.seconds ?? Infinity) - clock); },
};

const ready = (async () => {
  postMessage({ type: "status", phase: "loading" });
  const { loadPyodide } = await import(/* turbopackIgnore: true */ BASE + "pyodide.mjs");
  const py: PyodideAPI = await loadPyodide({ indexURL: BASE });
  const dec = new TextDecoder();
  let lines = 0;
  py.setStdout({ write(buf: Uint8Array) {
    const text = dec.decode(buf, { stream: true });
    lines += text.split("\n").length - 1;
    if (lines <= 1000) emit({ k: "out", text });   // output cap (the hidden-lines note is omitted here)
    return buf.length;
  }});
  py.setStderr({ write(buf: Uint8Array) { emit({ k: "err", text: dec.decode(buf) }); return buf.length; } });
  py.registerJsModule("_heist", heist);
  py.runPython(PRELUDE);
  postMessage({ type: "status", phase: "ready", version: py.version });
  return py;
})();

onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  const py = await ready;
  ({ runId } = data); spec = data.task;
  tries = 0; clock = 0; tripped = "";
  secrets = makeSecrets(spec);                 // crypto.getRandomValues, or a seed for stable codes
  const t0 = performance.now();
  const result = py.globals.get("run_student")(data.code, py.toPy(spec))?.toJs();
  flush();
  postMessage({ type: "done", runId, status: statusOf(result), error: result ?? undefined,
                stats: { checks: tries, robotSeconds: clock, ms: performance.now() - t0 } });
};
```

#### runner.ts (main thread, abridged)

```ts
let worker: Worker | null = null, ready = false;

export function warmUp() {                     // call on /home at idle time; safe to call twice
  if (worker) return;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = route;                    // status → ready flag; events/done → current run
  worker.onerror = () => respawn("AlgoBot's brain crashed. Rebooting…");
}
export function run(code: string, task: TaskSpec, on: { events(e: RunEvent[]): void; done(d: Done): void }) {
  warmUp();
  const runId = ++lastRunId;
  watchdog = setTimeout(() => respawn("Stopped: the program took too long."), 15_000);
  worker!.postMessage({ type: "run", runId, code, task });
}
export function stop() { respawn("Stopped."); }   // terminate(): the only way without SharedArrayBuffer
function respawn(msg: string) { worker?.terminate(); worker = null; ready = false; current?.done(/* msg */); warmUp(); }
```

#### How Game.tsx connects

Today `run()` only prints a placeholder, and `locks` and `cracked` have no setters. Changes:

```tsx
const [locks, setLocks] = useState<LockState[]>(() => TASKS.map(emptyLock));
const [cracked, setCracked] = useState<boolean[]>(() => TASKS.map(() => false));
const [running, setRunning] = useState<"idle" | "running" | "replaying">("idle");

const run = useCallback(() => {
  const code = loadCode(task.file) ?? task.starter;      // the editor saves on every keystroke
  setOutput(o => [...o, `$ python ${task.file}`]);
  setRunning("running");
  const player = createReplay({
    onOut: text => setOutput(o => appendText(o, text)),
    onLock: patch => setLocks(ls => ls.map((l, i) => (i === current ? { ...l, ...patch } : l))),
    onRobot: action => monitor.current?.robot(action),    // Promise that resolves when the clip ends
    onEnd: () => setRunning("idle"),
  });
  runner.run(code, specFor(task), {
    events: evs => player.push(evs),
    done: d => {
      player.finish(d);                                    // the summary line and hint come after the replay
      if (d.status === "cracked") setCracked(c => c.map((x, i) => x || i === current)); // save now, show later
    },
  });
}, [task, current]);
```

- **Footer:** F5 "Run" becomes "Stop" while running; while replaying it becomes "Skip" (or add F6 Skip).
- **`CameraMonitor`** needs to expose the monitor handle (a ref or callback prop) so Game can call `robot(action)`.
- **`LockPanel` / `LockState`** gain `clock` (for the countdown) and `alarm`.
- `TaskSpec` comes from `Task` plus the puzzles section's numbers (alphabet, costs, reshuffle).

---

### 11. The "template" angle, done right

Whatever the editor shows, it sits on top of a real interpreter.

| Approach | What the student gets | Pros | Cons |
|---|---|---|---|
| **Free editor + starter code** (today) | A working starter that makes one check; they write the rest | Real programming; they can experiment | A blank-page panic for weak students |
| **Starter with blanks** (`____`) | A skeleton loop with 1–3 blanks; the runner refuses to run while `____` remains: *"Fill the blank on line 7 first."* | A gentle ramp; still real Python; still runs their code | Less freedom, and only one shape of solution is suggested |
| **Harness** ("write `def crack(lock):`, we call it for every lock") | We own the outer loop, the timing and the replay | Forces them to write a function; neat robot-clock accounting | Senior 1 may not know `return`, so the harness must accept `lock.open(code)` *inside* `crack` as well as a returned value |

Recommendation per room and track (the puzzles section has the final say):
- **Front door (both tracks):** free editor. The starter runs as-is and prints one result, so pressing F5 immediately does something visible.
- **Laser hall:** Senior 1 gets a skeleton with blanks (the outer `for` over the characters is given; they fill in the inner check). Level 2 gets the free editor.
- **Elevator:** a light harness. The starter already contains `for lock in vault.LOCKS:`. **Senior 1** gets `def crack(lock):` and calls `lock.open(...)` inside it, with no `return` needed. **Level 2** uses `return code` (as in today's starter).
- **Safe:** free editor for both tracks (it's the "think harder" room).
- The blank check, "you never called `vault.check`", and "you're opening the floor before checking it" are cheap **static hints** to run before execution. They are hints, never pattern-match grading.

---

### Recommended stack

```
┌──────────────────────────────────────────────────────────────────────┐
│ Interpreter  Pyodide 314.0.8 (CPython 3.14.2), MPL-2.0               │
│ Where        Module Web Worker, singleton, warmed up on /home        │
│ Files        Self-hosted in /public/pyodide/314.0.8/, immutable cache│
│              (~5.5 MB brotli / ~6.4 MB gzip, once per laptop)        │
│ Bridge       Simulate in the worker → stream event log → replay on   │
│              camera, lock panel and output (no COOP/COEP needed)     │
│ Secrets      JS closure in the worker; `import js` blocked           │
│ Time         Robot clock per run (+ per-run reshuffle in elevator)   │
│ Budget       Counted in JS; BaseException alarm; vault stays tripped │
│ Runaway      sys.monitoring loop limit + output cap + 15 s watchdog  │
│              + Stop = terminate and respawn                          │
│ Errors       Own frames hidden, linecache carets, hints.ts table     │
│ Plan B       MicroPython WASM behind the same protocol (0.2 MB)      │
│ Later        JSPI run_sync for a "live robot" mode; interrupt buffer │
│              if the site ever becomes cross-origin isolated          │
└──────────────────────────────────────────────────────────────────────┘
```

### Risks

1. **First load on school Wi-Fi.** About 6 MB per laptop, about 150 MB for a class arriving at once. Mitigations: self-host, immutable caching, warm-up on `/home`, students open the site early, a network test before the event, MicroPython as a fallback.
2. **Weak laptops.** 3–6 s of start-up CPU and roughly 50–100 MB of RAM per interpreter. A respawn after Stop repeats the start-up. Keep spare workers off by default.
3. **The host may not compress `.wasm`**, making it 9.6 MB instead of about 3 MB. Check the response headers on the real deployment.
4. **Pyodide upgrades.** A yearly major version tied to Python (314 → 315 in 2027) can bring breaking changes, as 314 did (module workers only, a renamed `.asm.mjs`). Pin the exact version; the versioned folder makes upgrades deliberate.
5. **Turbopack and worker bundling quirks** with Pyodide's dynamic import. Mitigation: load Pyodide from `/public` with `turbopackIgnore`, so only our own worker code is bundled.
6. **Determined students** can read the secret through devtools (worker debugger) or fake "cracked" from the console. Accept it for now; the backend section owns the real fix.
7. **The import guard and fresh builtins are not a sandbox.** That's fine in the browser (it's the student's own machine). Never reuse this as a server sandbox.
8. **Replay feels "fake" if it's too fast or too slow.** Tune the pacing with real students and keep a Skip key.
9. **The step limit can trip legitimate long loops** (a big brute force). Size N (e.g. 5M loop steps, about 1–3 s) well above the intended solutions and say so in the message.
10. **`except:` habits in Level 2** could hide our stop signals if we only raise once. Hence "keep raising" plus JS-side state as the source of truth.

### Dependencies on other sections

- **Puzzles:** the alphabet, lengths, tries and robot-clock costs, per-run vs per-room budgets, whether codes reshuffle each run, what `check()` returns, the alarm consequence (and whether a lockout contradicts "no cooldown"), and **a Senior 1 version without `return`**.
- **Robot API:** the list of actions and their durations as shared data; `play(action): Promise<void>` with a queue in `robot.ts`; any "sensor" functions must be computable inside the worker without three.js.
- **Backend / anti-cheat:** server-side checking vs client-side; seed-derived secrets the server can recompute; submitting the run log; COOP and OAuth pop-ups if cross-origin isolation is ever turned on.

### Sources

- Pyodide npm package, version and licence (npm registry): https://www.npmjs.com/package/pyodide
- Pyodide 314.0 release notes: https://blog.pyodide.org/posts/314-release/
- Pyodide versioning RFC: https://github.com/pyodide/pyodide/issues/6084
- Pyodide interrupts: https://pyodide.org/en/stable/usage/keyboard-interrupts.html
- Pyodide JSPI / `run_sync`: https://blog.pyodide.org/posts/jspi/
- Pyodide changelog (JSPI on Firefox): https://pyodide.org/en/latest/project/changelog.html
- V8 JSPI announcement: https://v8.dev/blog/jspi
- JSPI browser status: https://wasm-bindgen.github.io/wasm-bindgen/reference/jspi.html
- Safari `run_sync` crash report: https://github.com/hmaarrfk/wgpudawn/issues/1
- MicroPython WASM package: https://www.npmjs.com/package/@micropython/micropython-webassembly-pyscript
- Skulpt: https://www.npmjs.com/package/skulpt, https://github.com/skulpt/skulpt
- Brython: https://www.npmjs.com/package/brython, https://www.brython.info/static_doc/3.14/en/syntax.html, https://www.brython.info/static_doc/3.14/en/browser.worker.html, https://github.com/brython-dev/brython/blob/master/www/src/Lib/time.py
- PyScript core (not recommended; adds a layer we don't need): https://www.npmjs.com/package/@pyscript/core
- sync-message: https://github.com/alexmojaki/sync-message; futurecoder (uses Pyodide + sync-message): https://github.com/alexmojaki/futurecoder
- COEP `credentialless` support: https://caniuse.com/mdn-http_headers_cross-origin-embedder-policy_credentialless
- `crossOriginIsolated`: https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated
- friendly-traceback: https://github.com/friendly-traceback/friendly-traceback, https://pypi.org/project/friendly-traceback/
- Next 16 docs (local): `node_modules/next/dist/docs/app/api-reference/config/next-config-js/headers.md`, `.../app/guides/lazy-loading.md`, `.../app/guides/content-security-policy.md`
- Measurements: npm tarballs of pyodide 314.0.8, @micropython/micropython-webassembly-pyscript 1.29.0-6, brython 3.15.1 and skulpt 1.2.0, run under Node 24.4.1 on the developer machine (Dec 2026).

---

## Part 3. The robot API

> **Merge note.** Part 0 (0.6) settles the open points in this part:
> - **"60 seconds" (§5.7):** the elevator uses a per-floor tries budget shown as a keypad clock (Part 1).
> - **Room 0 (§8):** this systems check and Part 1's visitor-badge lock are one room.
> - **Senior 1 examples:** the example in §2.4 uses `range`, which Senior 1 has not learned. Senior 1 code follows Part 1's list-only style.

> The teacher's request: "I want the robot to have predefined functions, like, for example, if we do dance, it will start dancing."
>
> This section covers what the model can really do, the Python functions students get, how they fit the
> one-mechanic rule, how a long run plays back on camera, errors and help, a warm-up room, and an
> implementation sketch fitted to the current `robot.ts`. The other sections own the Python runtime,
> puzzles and difficulty, and the backend and scoring. Where this section depends on them, it says so (see section 11).

---

### 0. The short version

- **Two objects, two jobs.** `vault` is the lock (gameplay: `vault.check(guess)`, `vault.LENGTH`, `vault.LOCKS`). `robot` is AlgoBot's body (show: `robot.dance()`, `robot.say("Hi")`...). Robot functions never open a lock or cost a try.
- **AlgoBot types every `vault.check()` on the keypad by himself.** There is no separate `robot.type()`. One way to try a code, so nobody has to ask which one counts.
- **14 functions, every one of them a clip the model already has.** No new animation work, except one typing pose built in code.
- **No robot function returns anything.** This keeps both runtime models open. The robot prefers "run instantly, record, replay", fed as a stream.
- **A director plays the run back.** The first checks play at normal speed, then it speeds up so any run fits in about 20 seconds. The opening (or alarm) moment always plays at 1x. There is a Skip key and a speed toggle.
- **One timeline** feeds the output pane, the lock panel and the robot, so `print()` and `robot.say()` always appear in the order the code ran them.
- **Friendly errors in AlgoBot's voice**, `help(robot)`, and CodeMirror completion for `robot.` and `vault.`.
- **Room 0 is a "systems check" in the lobby.** It reuses the front-door scene, so it costs no new 3D work.
- **Two problems found in the scene:** AlgoBot is only about 70 px tall in his quarter of the quad view, and the keypads (1.3 m) are higher than he can reach. Both have cheap fixes (sections 1.5 and 1.6).

---

### 1. What the model can actually do

#### 1.1 Animation clips (measured from `public/assets/models/algobot.glb`)

I read the GLB with a small Node script (run once on the dev machine) and checked the results by loading it
with three.js 0.170's `GLTFLoader` in Node (`mixer-test.mjs`, `reach.mjs`). The file is 464 KB, exported by FBX2glTF.
It holds 14 clips. "Same start and end pose" means the first and last keyframes of every bone match, so the clip can
play once and fade back to Idle without a pop.

| Clip | Length | Loops? | Same start and end pose? | What it looks like | Used for |
|---|---|---|---|---|---|
| `Idle` | 3.33 s | loops, seamless | yes (0.0 deg) | breathing, arms hanging | rest state between everything |
| `Walking` | 0.96 s | loops | yes | one cycle = 2 steps, about 0.48 m at the current 1.0 m/s | `walk()`, entering, going back to the keypad |
| `Running` | 0.96 s | loops | yes | run cycle | not in the API; spare (escape after an alarm?) |
| `Dance` | 3.33 s | loops (3.7 deg head mismatch, invisible) | almost | full dance | `dance()`, one cycle |
| `Wave` | 1.83 s | one-shot | yes | right hand up beside the head, waving | `wave()`, the greeting on entry |
| `Yes` | 1.67 s | one-shot | yes | nod: head and neck only (7 channels) | `yes()`, nod on progress |
| `No` | 1.67 s | one-shot | yes | head shake: head and neck only | `no()`, errors |
| `ThumbsUp` | 1.58 s | one-shot | yes | right hand forward at chest height, thumb up | `thumbs_up()`, lock opened |
| `Punch` | 0.83 s | one-shot | yes | right jab, hand 0.86 m forward at 0.56 m high | `punch()` |
| `Jump` | 0.71 s | one-shot | yes | jump on the spot, hands up to 1.41 m | `jump()`, celebrating |
| `WalkJump` | 0.83 s | one-shot | yes | hop in the middle of a walk | spare |
| `Sitting` | 0.42 s | one-shot, **ends seated** | no (legs turn 67 deg) | hips drop about 15 cm, legs forward: he sits on an invisible chair | `sit()` |
| `Standing` | 0.42 s | one-shot, from seated to standing | no | gets up | added automatically after `sit()` |
| `Death` | 0.96 s | one-shot, **ends lying on his back** | no (shoulders end at 3 cm) | falls backwards | `fall()`; played backwards to get up again |

Notes:
- In the three.js example this model comes from, `Idle/Walking/Running/Dance` loop, and everything else is
  `LoopOnce` with `clampWhenFinished`. Today `robot.ts` only sets this for `Wave`, so the other clips would loop
  forever if they were played. The sketch in section 9 fixes that with a table.
- `Yes` and `No` move only the head. From behind (he faces the keypad, and the camera is behind him on his right),
  a nod is hard to see. So reactions that use them turn him to the camera first (section 4.2).
- No clip types on a keypad. Typing is built in code (section 9.4).

#### 1.2 Face morph targets

The `Head` mesh has 3 parts. GLTFLoader names them `Head_2`, `Head_3`, `Head_4`. Each part has the same three morph targets:

| Index | Morph | Face name in the API |
|---|---|---|
| (none) | all weights 0 | `"normal"` |
| 0 | `Angry` | `"angry"` |
| 1 | `Surprised` | `"surprised"` |
| 2 | `Sad` | `"sad"` |

**Something to know:** every one of the 14 clips has a `weights` track on `Head` that holds all three morphs at 0.
In Node with three 0.170, a face set after `mixer.update()` survives the next update. That is only because the track
is constant and three's `PropertyMixer` writes a value only when it changes. It would break the day a binding is
released and three restores the "original state". **Recommendation: remove those tracks when the model loads**
(one line, section 9.3). Then faces are fully ours. In glTF, morph weights belong to the whole mesh, so set all three head parts.

#### 1.3 Bones

Bone names lose their dots in three.js: `UpperArm.R` becomes `UpperArmR`, `Middle2.R` becomes `Middle2R`, and so on.
This matters for `getObjectByName`. The arms are short compared with the head. At game scale (1.45 m tall):

| Point | Height |
|---|---|
| top of the head | 1.45 m |
| head bone | 0.91 m |
| shoulder (`UpperArmR`) | 0.70 m |
| hand while idle (`Middle2R`) | 0.14 m (long, dangling arms) |
| highest hand in `Wave` | 1.21 m, straight up, only 8 cm forward |
| furthest hand in `Punch` | 0.86 m forward, 0.56 m high |
| hand in `ThumbsUp` | 0.69 m high, 0.65 m forward |

#### 1.4 Current choreography and positions (from `robot.ts`, `rooms.ts`, `monitor.ts`)

- `createRobot()` keeps **one** AlgoBot and moves him from scene to scene. `enter(room)` walks him from
  `room.enter = (3.0, 0, 3.6)` (just under the camera) to `room.stand = (keypad x, 0, z0 + 0.55)`. Then he turns to the
  camera (`TURN` = 0.6 s), plays `Wave`, and turns back to face the keypad (`heading(0, -1)`). Then he stays in `idle`.
  `update()` is a phase machine (`away/walk/turn/wave/idle`) with no queue.
- Keypads are on the back wall (z = -1) at y = 1.3 m: x = 0.2 (front door), 0.95 (laser hall), 0.35 (elevator),
  0.55 (safe). Each keypad has its own LED (`led`) that blinks while the room is live.
- The camera is the same in every room: (3.05, 2.5, 3.55) looking at (-0.75, 0.85, -0.6), FOV 60.
- Other things in the rooms that matter for the robot: the lobby TV ("MEET ADAM", x = 2.15, y = 1.55) in the
  front door, the floor display in the elevator, the "ADAM - Core systems" sign in the safe, and the bench in the elevator.
- The monitor draws **all four rooms every frame** into the quarters of one target. The live room is brighter.
  `LockPanel` is drawn on top: the brief at the top left, the lock cells and the counters at the bottom.

#### 1.5 How big AlgoBot is on screen (a real limit)

I projected his feet and head through the room camera (`project.mjs`). In every room he spans about **44% to 67%** of
his quarter's height, at about 60-70% across. On a 1366x768 laptop the camera pane is about 680 x 620 px, so a quarter is about
340 x 310 px. **That makes AlgoBot about 70 px tall, with a head of about 26 px** (less with the browser's toolbars).
Clips with big body movement (dance, jump, wave, fall, sit) read fine. Face morphs and head-only nods are hard to see.

Options:
1. **Live camera fills the monitor while a run plays back** (a CCTV "full screen" key), and goes back to the quad when idle.
   AlgoBot doubles to about 140 px. It also renders 1 scene instead of 4, which is a real saving on a UHD 620.
2. Zoom the live camera (FOV 60 -> about 35, aimed at the keypad) inside its quarter. The other rooms stay visible, but the robot is still small.
3. Leave it. Faces become a detail only the closest viewers notice.

**Recommendation: option 1.** It is a layout decision that belongs to the UI owner, so it is open question 3. It is the
single biggest thing that decides whether the robot functions are worth seeing.

#### 1.6 He can't reach the keypad (a real limit)

The keypad's centre is at 1.3 m and its bottom key row at about 1.22 m. It sits about 0.5 m in front of where he
stands. From his shoulder (0.70 m) that is about 0.78 m away, but his reach (shoulder to fingertip) is about 0.65 m.
No clip gets there: `Wave` goes up but not forward, and `Punch` goes forward but only 0.56 m high.

Options:
1. **Lower the keypads to about 1.15 m and stand him at `z0 + 0.45`.** The key is then about 0.60 m from his shoulder,
   so the typing pose (section 9.4) touches it. Two numbers change in `rooms.ts` (`keypad(ctx, x, y = 1.3)` and `stand`).
2. Keep 1.3 m and make reaching a joke: he stretches on tiptoe, or jumps for every key at 1x. Funny for 3 checks, silly for 120.
3. Keep 1.3 m and let the arm point at the keypad without touching it. From 340 px away nobody will tell.

**Recommendation: option 1**, then tune by eye. Option 3 is the fallback if the keypad height has to stay.

---

### 2. The Python API

#### 2.1 What the two courses allow (checked in `dev/curriculum/*.csv` and `*.json`)

| Feature | Senior 1 | Level 2 |
|---|---|---|
| Calling functions with arguments: `print`, `len`, `input`, `int`, `str`, `greet("Sam")` | yes, a lot | yes |
| Using a value a function gives back: `n = len(names)`, `name = input()` | yes | yes |
| `object.method(arg)` | only `numbers.append(4)` (3 times) | yes: `math.sqrt`, `random.randint`, `conn.cursor()`, `cur.execute(...)`, `cur.fetchall()` |
| Writing `def` with parameters | yes (`def add_tax(price):`) | yes |
| `return` | **never** | yes |
| `range()` | **never** | yes |
| Keyword arguments (`f(x=1)`) | **never** | **never** |
| Lists, `for x in list`, `while`, `enumerate`, nested loops, `+=`, if/elif/else, and/or/not, tuples | yes | yes (review) |
| `import`, `try/except` | no | yes |

What this means for the API:
- **Dot methods are fine for both tracks.** `robot.dance()` has the same shape as `numbers.append(4)`, and Level 2 uses objects all the time.
- **No keyword arguments anywhere.** Each function takes 0 or 1 plain argument.
- **Robot functions return nothing**, so students never need `return`. `vault.check()` gives back a value, like `len()` does.
- **Room 0 examples can't use `range()` for Senior 1.** Use a `while` counter or a `for` loop over a list (section 8).

#### 2.2 Style rules

1. snake_case and plain English words a Moroccan teenager knows: `dance`, `wave`, `jump`, `yes`, `no`, `punch`, `sit`, `fall`, `say`, `face`, `walk`, `turn_left`.
2. One verb per function, at most one argument, no keyword arguments, no optional arguments.
3. Every call is one visible action. Repeating means calling again, which is a reason to use a loop.
4. Nothing returns a value, and no robot call changes the game.
5. All arguments are forgiving where that is safe: `say()` accepts anything (it runs `str()` on it), and `face()` ignores upper case and spaces.

#### 2.3 The function list

| Function | What AlgoBot does | Kind | Clip | Length at 1x |
|---|---|---|---|---|
| `robot.wave()` | turns to the camera and waves | cosmetic | `Wave` | 1.8 s |
| `robot.dance()` | turns to the camera and dances | cosmetic | `Dance` | 3.3 s |
| `robot.jump()` | jumps on the spot | cosmetic | `Jump` | 0.7 s |
| `robot.yes()` | nods (towards the camera) | cosmetic | `Yes` | 1.7 s |
| `robot.no()` | shakes his head (towards the camera) | cosmetic | `No` | 1.7 s |
| `robot.thumbs_up()` | thumbs up to the camera | cosmetic | `ThumbsUp` | 1.6 s |
| `robot.punch()` | punches straight ahead (the keypad, unless he has turned) | cosmetic + easter egg | `Punch` | 0.8 s |
| `robot.sit()` | sits down; his next move stands him up first | cosmetic | `Sitting` (+ `Standing`) | 0.4 s (+0.4 s) |
| `robot.fall()` | falls over backwards, lies there a second, gets up | cosmetic | `Death`, then backwards | 2.9 s |
| `robot.say(text)` | speech bubble on the camera, plus a line in the output | cosmetic | none | 0.3 s (the bubble stays up while he keeps going) |
| `robot.face(name)` | `"normal"`, `"angry"`, `"sad"`, `"surprised"`, kept until changed | cosmetic | morphs | 0.25 s |
| `robot.walk(steps)` | walks forward 0.5 m per step; negative walks backwards (a moonwalk); stops at walls | cosmetic | `Walking` | 0.5 s per step |
| `robot.turn_left()` | turns a quarter left | cosmetic | `Idle` + rotation | 0.6 s |
| `robot.turn_right()` | turns a quarter right | cosmetic | `Idle` + rotation | 0.6 s |
| *(automatic)* | on every `vault.check(guess)`: goes back to the keypad, types the guess key by key, reacts | gameplay (the only one) | typing pose in code | 0.35 s + 0.12 s per character + 0.35 s |
| `robot.coffee()` *(hidden)* | see easter eggs, 4.4 | cosmetic | `ThumbsUp` + a mug | 2 s |

Candidates I left out, and why:
- **`robot.type(guess)`**: a second way to make a try, which brings up the question "does this count?". See section 3.
- **`robot.run()`**: looks like `walk` but faster. It adds a word without adding fun. `Running` stays for automatic moments.
- **`robot.die()`**: the clip is called `Death`, but "fall" is gentler and simpler English.
- **`robot.stand()`**: standing up happens on its own after `sit()`. One less function to remember.
- **Getters such as `robot.position()`**: these would break "nothing returns anything" and force the blocking runtime (section 5.6).

#### 2.4 What students write

Senior 1, Room 0:
```python
robot.wave()
robot.say("Systems check.")

count = 0
while count < 3:
    robot.dance()
    count += 1

for f in ["angry", "sad", "surprised", "normal"]:
    robot.face(f)
    robot.say(f)
```

Level 2, the same idea plus a function of their own:
```python
def celebrate(times):
    for i in range(times):
        robot.jump()
    robot.thumbs_up()

celebrate(2)
```

In a real room, the robot is optional decoration around the actual algorithm:
```python
robot.say("Front door. Easy.")
code = ""
for place in range(vault.LENGTH):
    ...                         # the student's search, with vault.check(guess)
robot.dance()                   # only runs after the loop, so AlgoBot dances once the door is open
```

---

### 3. Object model options

| Option | What it looks like | Good for beginners? | Good for the story? |
|---|---|---|---|
| **A. `robot` + `vault`** | `robot.dance()`, `result = vault.check(guess)` | Clear: the lock answers, the robot performs. Two names to learn. | Good: "the vault" is the target, "the robot" is your hands. |
| B. Only `robot` | `robot.check(guess)`, `robot.LENGTH`, `for lock in robot.LOCKS` | One name. But a length "belongs to" the robot, which makes no sense, and so does the elevator's list of locks. | "You program the robot" feels strong, but the lock's data has nowhere sensible to live. |
| C. Plain functions | `dance()`, `check(guess)`, `LENGTH` | Simplest syntax for Senior 1. But a variable called `check`, `wave` or `length` silently replaces ours, typing `robot.` gives no completion, and there is nothing to pass to `help()`. The elevator needs lock objects anyway. | Weak: no characters. |
| D. One object per room | `door.check()`, `lasers.check()`, `floors[3].open()`, `safe.check()` | Each room renames the same mechanic, so code can't be copied from room to room. That is against "one mechanic". | The most flavour. |

**Recommendation: A, with no `robot.type()`.**
- `vault.check(guess)` stays the only way to try a code (it already is in `tasks.ts`). Every call makes AlgoBot type the
  guess on camera. The student never asks the robot to type; he does it because he is the one at the keypad.
- `robot.*` is pure performance. A student who never writes `robot.` loses nothing, and a student who loves it can't
  break the game with it.
- The object is called `vault` in every room, even at the front door. It is the same lock with the same interface,
  and only the numbers change. If "vault" reads wrong for a front door, `keypad` is the literal alternative. Either way,
  **use one name in all rooms**. (The puzzles section owns the vault interface; this section only needs it to stay one object.)
- If the teacher would rather have a robot-first story, B is the consistent alternative: `robot.type(guess)` as the only
  check, with the lock's data on `vault`. The cost is that the elevator's `lock.open(code)` needs rethinking. Do not ship both.

---

### 4. The robot in the puzzles, without breaking the one-mechanic rule

#### 4.1 What happens on every `vault.check(guess)` (automatic)

1. If he wandered off (`walk`/`turn`), he **retraces his own path** back to the keypad. That path is known to be clear,
   so no pathfinding is needed. In turbo mode (section 5) he cuts back with 0.2 s of camera static instead.
2. He faces the keypad, raises his arm (0.35 s), and **taps once per character** (0.12 s each at 1x). While he types, the
   lock panel fills its cells one character at a time, so his hand and the panel move together.
3. The result appears: right places light up in the panel and the keypad LED blinks. A reaction from the table below plays.

#### 4.2 Automatic reactions (no code needed)

| Moment | AlgoBot | At high speed |
|---|---|---|
| More places right than ever before (a new best) | a quick nod (`Yes` at 1.5x) without turning | skipped; the lock panel shows it |
| Same as before, or fewer | nothing, keeps going | nothing |
| **Lock opens** | face `surprised`, turns to the camera, `thumbs_up`, the door opens (`setOpen`), and he walks through it | **always at 1x**: this is the payoff |
| **Alarm** (tries used up) | face `surprised`, the room light flashes red, a fast `No`, then face `sad` and `sit` | always at 1x |
| Time is up (elevator) | same as the alarm, ending with `fall` | always at 1x |
| Python error in the student's code | turns to the camera, `No`, face `sad` for 2 s | always at 1x |
| The runtime stops an endless loop | "gets dizzy": `fall` | always at 1x |
| The run ends with the lock still shut | turns his head to the camera, face `normal` | — |

Rule: **reactions are about the lock, never about style**. They follow from check results, so they need no extra game rules.

#### 4.3 Should any room need movement or actions?

Arguments for keeping every robot function cosmetic:
1. **The CTF tests one thing**: searching with per-position feedback, under a constraint. A movement puzzle would be a second mechanic.
2. **Constraints would get tangled.** If a room needed `robot.walk()`, animation lengths would start counting against tries or time.
3. **The backend only has to check checks.** Scoring stays simple and hard to cheat (backend section).
4. **Fair across laptops.** Nothing gameplay-related depends on frame rate.
5. **Curiosity is never punished.** A student who plays with the robot never loses tries.

So: no room needs robot calls. The robot shows up in gameplay only through automatic choreography (4.1, 4.2) and in
Room 0's warm-up checklist, where the movement goal is a tutorial step with no score.

#### 4.4 Easter eggs (original, deadpan, cheap first)

The humour stays in the Artificialslop voice the project already uses (`AdamChat`: "ADAM is answering 4,381 other messages"):
corporate deadpan, a robot that takes everything seriously, and no memes.

1. **Dancing on camera.** The first `robot.dance()` in each room makes the OSD blink `MOTION DETECTED` and adds a
   line to the output: `[security] Cam 1: motion in the lobby. Logged as "team building".` Cost: one OSD flag and one string.
2. **The camera waves back.** Three `robot.wave()` calls in one run, while he faces the camera: the security camera tips
   down and up twice (a 0.6 s pitch wobble of `room.camera`), and the OSD shows `CAM 1: ACKNOWLEDGED`. Cost: a few lines in `monitor.ts`.
3. **Punching the keypad.** `robot.punch()` while he faces the keypad: the keypad LED goes red, the room light flickers
   red twice, the OSD flashes `TAMPER ALERT`, and a line from ADAM appears: `Please do not punch the keypad. It is a rental.`
   The third punch in one run: `The keypad has filed a complaint with HR.` **No tries are lost.** Cost: a light colour
   change and one OSD string. Never add or remove a light, which forces shader recompiles (see 9.8).
4. **ADAM answers `robot.say()`**, where a screen is in view: the lobby TV in the front door, and the vault in the safe.
   The reply is a second bubble in Artificialslop navy, pinned to the screen's position, after a short typing delay. Replies come from a keyword table:
   - `hello`, `hi`, `salam`, `bonjour` -> `Hello! ADAM is answering 4,382 other messages. Your place in the queue: 4,383.`
   - `password`, `code` -> `ADAM cannot share passwords. ADAM can offer 5% off ADAM Premium.`
   - `coffee` -> `ADAM does not drink coffee. ADAM is an AI.` and then, a second later, `...why do you ask?`
   - `human`, `real`, `person` -> `Of course not. Beep boop.`
   - `who`, `adam` -> `I am ADAM, the smartest AI ever built. Please hold.`
   - anything else -> `Your message is important to ADAM. Please stay on the line.`

   In the safe, before it opens, the reply comes muffled from behind the door instead: `(behind the door) ...one sec, I'm on my break.`
   It foreshadows the punchline without giving it away. The queue number goes up on every message, like in `AdamChat`.
5. **Moonwalk.** `robot.walk(-3)` plays `Walking` backwards. No message: students find it on their own.
6. **Hidden `robot.coffee()`** (not in `help`, not in completion, not in `dir`). It is hinted by ADAM's "...why do you ask?"
   and by a sticky note on the safe's keypad that says `coffee() - for emergencies`.
   - Before the safe opens: `AlgoBot pats his chest. Robots don't carry coffee. Someone in this building does.`
   - After the reveal: AlgoBot holds out a mug to ADAM (`ThumbsUp` with a small mug attached to the `Palm2R` bone), and ADAM says:
     `Finally. Someone who understands this job.` This needs ADAM (the guy) in the safe scene. The Rocketbox business
     characters in `public/assets/models/rocketbox/` could play him, but that is a story and scene question (open question 8).
7. *(tiny, optional)* `robot.sit()` in the elevator -> OSD `now playing: smooth jazz (ADAM's playlist)`.

---

### 5. Animation queue and timing

#### 5.1 How long things take at 1x

| Event | Length at 1x |
|---|---|
| gesture | the clip's length (0.7 to 3.3 s), minus 0.25 s of overlap while Idle fades in |
| `walk(n)` | 0.5 s per step (the clip covers 0.48 m per step at the current `SPEED` = 1.0 m/s) |
| `turn_*` | 0.6 s (the current `TURN`) |
| `say` | 0.3 s in the queue; the bubble stays up for 1.2 s + 0.05 s per character (at most 5 s), or until the next `say` |
| `face` | 0.25 s |
| check | 0.35 s to reach + 0.12 s per character + 0.35 s for the result: **1.1 s for 6 characters, 2.3 s for 16, 5.2 s for 40** |
| `print` | 0 s (shown when the playhead reaches it) |

#### 5.2 The problem in numbers

- The laser hall at its limit: 120 checks x 2.3 s = **4.6 minutes**.
- The front door has no limit. A per-position search is up to about 6 x 95 = 570 checks, or **10 minutes**.
- A student who puts `robot.yes()` inside the loop adds 1.7 s per check.

#### 5.3 Ways to compress it

| Option | Idea | Good | Bad |
|---|---|---|---|
| A. All at 1x | honest replay | simple | minutes of waiting; students press Run again and never see the end |
| **B. Speed ladder** | the first 3 checks at 1x, the next 7 at 3x, then a "turbo" sized so the rest fits a fixed budget | they see the mechanic, then progress; any run lasts about 20 s | needs the number of checks in advance (fine with replay) |
| **C. Student control** | a speed toggle (AUTO / 1x / MAX) and a Skip key | students who want to watch can; impatient ones skip | two more keys |
| **D. Lock panel only at high speed** | above about 8x, the arm stays up and hammers at a fixed visual rate; only the panel flickers | cheap; reads like "working very fast" | individual guesses can't be read (and don't need to be) |
| **E. Faster and faster typing** | his tap rate rises with the ladder, up to a blur | shows what the speed-up is | purely visual; combine with B |
| **F. Highlight reel** | in turbo, a check that beats the best so far gets a short 0.25 s beat as its cell lights up | shows the algorithm making progress, which is the lesson | a little more logic |

**Recommendation: B + C + D + E + F together, as one "director".**
- The ladder: checks 1-3 at 1x, 4-10 at 3x, then turbo. In turbo each check lasts `max(1/30 s, 8 s / remaining checks)`.
  A new best gets a 0.25 s beat. **The check that opens the lock, or sets off the alarm, always plays at 1x with its reaction.**
- Cosmetic calls: the first 12 in a run play at 1x. After that, when the current speed is 3x or more, they are dropped and
  counted. At the end the output says `(AlgoBot skipped 117 moves to keep up. Set the speed to 1x to watch them all.)`
- A VCR-style OSD on the camera says what is happening: `PLAY`, `FF x8`, `SKIP`. It fits the CCTV look and explains why things are fast.
- Expected lengths: 120 checks of 16 characters, about 7 + 5.6 + 8 + 2.3 = **23 s**. 570 checks of 6 characters, about **15 s**.

Keys: there is a conflict to settle (open question 11). F5 is already Run (`KeyBar` blocks the page reload). F1 opens
Chrome's help, F6 moves focus to the address bar in Chrome and Edge, and F7 asks about caret browsing. F2, F4 and F9 are
usually free. Suggested: **F9 = Skip**, **F4 = speed (AUTO / 1x / MAX)**, **F2 = Manual**.

#### 5.4 Limits

| Limit | Value | What happens past it |
|---|---|---|
| robot calls per run | 200 | the rest are ignored; the code keeps running; one line in the output says so |
| `say` text | 120 characters (the bubble shows the first 60 with "...") | cut short |
| `walk` steps per call | -20..20 | capped; walls stop him earlier anyway |
| timeline events per run | about 10,000 (about 500 KB) | the runtime summarises the rest (runtime section) |
| lock panel updates | at most about 20 per second | in turbo, only the newest check in each frame is drawn |
| output pane | the last 500 lines | `(1,234 earlier lines hidden)` |

#### 5.5 Pressing Run again during playback

| Option | Good | Bad |
|---|---|---|
| Ignore Run until playback ends | simple | feels broken |
| Cancel and replay the new run straight away | fast | the lock panel would show stale tries: the old run's checks *happened*, they were just not shown yet |
| **Jump the old run to its end, then start the new one** | the counters are always true; it feels instant | none worth mentioning |

**Recommendation: the third option.** Run during playback means: apply every remaining event of the old run at once
(lock state, output lines, opened door), cut AlgoBot back to the keypad behind 0.2 s of the camera static that already
exists (`SNOW`), then run the new code. Switching rooms or pressing Reset during playback does the same skip first.

#### 5.6 The two runtime models

**Model 1: run instantly, record, replay (preferably streamed).** Python runs in a worker at full speed. Each
`robot.*`, `print`, `vault.check` and error becomes an event with a sequence number. Events are posted to the page as
they happen (streamed), and the director plays them from a queue at its own pace. Python is usually done long before
the playback is.

**Model 2: real blocking calls (SharedArrayBuffer + Atomics).** Each robot call posts its command, then waits with
`Atomics.wait` until the page says the animation has finished.

| Question | Model 1 (record and replay) | Model 2 (live blocking) |
|---|---|---|
| Robot calls | fire and forget | block for the animation's length |
| Order of `print` and `say` | the director plays one timeline (section 6) | follows naturally, because Python waits |
| Fitting 120 checks into 20 s | easy: the director knows (or can see) how many are coming | it can't plan ahead; and if every check blocks, Python runs at animation speed. To be bearable it has to stop blocking after a few checks, which turns it back into model 1 |
| Skip | apply the remaining events | interrupt the worker; checks not yet made never happen, so the result changes with when you pressed Skip |
| Run during playback | skip, then run | interrupt the worker |
| Time limits | animation takes no Python time | the waits fall inside wall-clock time; they must be excluded or the elevator is unfair |
| Endless loops | the runtime's step limit; the robot's 200-call cap | the same, plus a stuck animation could hang Python |
| Hosting | works anywhere | needs COOP/COEP headers for cross-origin isolation in Next.js (runtime section) |
| Functions that report robot state (`robot.position()`) | possible only if the position is computed in the worker | possible |

**The robot API prefers model 1, streamed**, because:
1. Robot calls have no result, so nothing is gained by waiting for them.
2. The director needs to look ahead to compress time well.
3. Animation stays out of tries and time limits.
4. Skip and "Run again" can't change what happened.
5. It needs no special server headers.

**The API is designed to work with either model.** Every call goes through one `emit()`, and nothing reads robot
state back. In the robot code, `play(cmd)` returns a Promise that resolves when the command has played. Model 1 ignores
it; model 2 resolves its `Atomics.notify` from it. The robot module doesn't need to know which model is in use.

#### 5.7 A note for the puzzles and runtime sections: what "60 seconds" means

If the elevator's 60 seconds is wall-clock time, a slow laptop loses, and in model 2 so does a student who watches the
animations. A fair version that works with replay: **count it in AlgoBot's typing time**. Each check costs, say,
0.2 s + 0.05 s per character, added up as the code runs. Then fewer checks and shorter guesses win, which is the point,
and the result is the same on every laptop. The playback timer on screen shows this virtual clock.

---

### 6. Ordering with `print()`

| Option | Good | Bad |
|---|---|---|
| **A. The output follows the playhead.** Each `print` appears when the director reaches it, between the robot events around it. | `print("trying A")` appears just before he types A; an error appears when the robot reacts to it | text waits for the animation (Skip fixes that) |
| B. Prints appear at once; the camera lags behind | fastest text | `print("Door open!")` appears before the door opens; reactions arrive late and seem to have nothing to do with the code |
| C. Prints at once, with a marker on the line being "played" | both | complicated for no real gain |

**Recommendation: A.** Prints, robot calls, checks and errors carry one sequence number from Python. The director moves
through them in order. In turbo it adds prints in batches each frame. Skip adds all the rest at once.

`robot.say("Hi")` also adds a dim line to the output: `AlgoBot: Hi`. The bubble disappears after a few seconds and is small
on a 70 px robot, so the line keeps a record. It answers "did my `say` run?". It also reaches screen readers through the
pane's `aria-live`.

In model 2 the order comes for free for blocking calls, because Python waits. The same director can still be used, with
the queue just holding one item at a time.

---

### 7. In-character errors and help

#### 7.1 Errors

The prelude raises `RobotError` with a finished sentence. The runtime section is asked to show these as
`Line N: <message>` without a traceback (section 11).

| Student writes | Plain Python would say | AlgoBot says |
|---|---|---|
| `robot.danse()` | `AttributeError: 'AlgoBot' object has no attribute 'danse'` | `AlgoBot doesn't know how to "danse". Did you mean robot.dance()?` |
| `robot.fly()` | same | `AlgoBot doesn't know how to "fly". Type help(robot) to see what he can do.` |
| `robot.wave(3)` | `wave() takes 1 positional argument but 2 were given` (counts `self`!) | `robot.wave() doesn't need anything in the brackets. Just write robot.wave()` |
| `robot.walk("3")` | silently wrong, or a TypeError deep inside | `robot.walk() needs a whole number of steps, like robot.walk(3). You gave it the text "3". Numbers go without quotes.` |
| `robot.walk(2.5)` | — | `... You gave it 2.5, which is not a whole number.` |
| `robot.walk()` | `missing 1 required positional argument` | `robot.walk() needs a whole number of steps, like robot.walk(3). The brackets are empty.` |
| `robot.face("happy")` | — | `robot.face() knows these faces: "normal", "angry", "sad", "surprised". Like robot.face("angry")` |
| `robot.say()` | — | `robot.say() needs one thing to say, like robot.say("Hello")` |
| `robot.walk(steps=3)` | `unexpected keyword argument` | `Just write robot.walk(3)` |
| `robot.dance` (no brackets) | nothing at all: a silent bug | a warning before the run: `Line 3: robot.dance does nothing without brackets. Write robot.dance()` |
| `robot.colour = "red"` | sets an attribute | `AlgoBot's parts can't be changed from Python. Use his functions, like robot.dance().` |
| `Robot.dance()` | `NameError: name 'Robot' is not defined` | (runtime-wide hint, section 11) `Did you mean robot (with a small r)?` |

#### 7.2 The missing-brackets check

`robot.dance` on its own line does nothing, and it is one of the most common beginner mistakes. The prelude scans the
code with `ast` before running it and prints warnings (code in 9.6). It covers `vault.check` without brackets too. A
later improvement is an inline underline in CodeMirror using the Lezer syntax tree, but this would need `@codemirror/lint`, which is not installed yet.

#### 7.3 `help(robot)`

`help()` is replaced for `robot` and `vault`. Python's own `pydoc` output lists class internals and would be noise.
The manual is at most 60 columns wide for the VT323 output pane:

```
ALGOBOT - what he can do              (help(vault) for the lock)

  robot.wave()          waves at the camera
  robot.dance()         dances (3 seconds)
  robot.jump()          jumps
  robot.yes()           nods
  robot.no()            shakes his head
  robot.thumbs_up()     thumbs up
  robot.punch()         punches (please, not the keypad)
  robot.sit()           sits down; his next move stands him up
  robot.fall()          falls over, then gets up

  robot.say("Hi!")      says something on camera
  robot.face("angry")   "normal", "angry", "sad" or "surprised"

  robot.walk(3)         walks 3 steps (-3 walks backwards)
  robot.turn_left()     turns a quarter to the left
  robot.turn_right()    turns a quarter to the right

None of these open a lock. Only vault.check() does,
and AlgoBot types every check on the keypad for you.
```

`print(robot)` shows `<AlgoBot: type help(robot) to see what he can do>`. `dir(robot)` lists only the public functions.

#### 7.4 A manual pane

A key (F2, see 5.3) opens the CRT `Dialog` (`src/components/crt/Dialog.tsx`) with the reference card from section 10,
plus the vault part for the current room. **Recommendation: have both.** `help()` teaches a real Python habit; the pane
is for students who don't think to type it.

#### 7.5 CodeMirror completion for `robot.` and `vault.`

`@codemirror/autocomplete` 6.20.4 is already in `node_modules` (pulled in by `@codemirror/lang-python`). Add it to
`package.json` as a direct dependency. `python()` already registers completion sources for local names and Python
built-ins, but `CodeEditor.tsx` doesn't turn on `autocompletion()`, so nothing shows yet.

```ts
// src/lib/game/completions.ts
import { snippetCompletion, type Completion, type CompletionContext } from "@codemirror/autocomplete";

const m = (label: string, info: string): Completion =>
  ({ label, apply: `${label}()`, type: "method", detail: "()", info });

export const ROBOT: Completion[] = [
  m("wave", "Waves at the camera."), m("dance", "Dances for 3 seconds."), m("jump", "Jumps."),
  m("yes", "Nods."), m("no", "Shakes his head."), m("thumbs_up", "Thumbs up."),
  m("punch", "Punches straight ahead."), m("sit", "Sits down. His next move stands him up."),
  m("fall", "Falls over, then gets up."), m("turn_left", "Turns a quarter left."), m("turn_right", "Turns a quarter right."),
  snippetCompletion('say("${}")', { label: "say", type: "method", detail: "(text)", info: "Says something on camera." }),
  snippetCompletion('face("${}")', { label: "face", type: "method", detail: "(name)", info: '"normal", "angry", "sad" or "surprised"' }),
  snippetCompletion("walk(${steps})", { label: "walk", type: "method", detail: "(steps)", info: "Walks forward. Negative walks backwards." }),
  // coffee() is left out on purpose
];

/** Completes `robot.` and `vault.`, and nothing else, so beginners aren't flooded. `vault` comes from the room's task. */
export function heistCompletions(vault: Completion[]) {
  return (ctx: CompletionContext) => {
    const word = ctx.matchBefore(/\b(robot|vault)\.\w*/);
    if (!word) return null;
    const dot = word.text.indexOf(".");
    return { from: word.from + dot + 1, options: word.text.startsWith("robot") ? ROBOT : vault, validFor: /^\w*$/ };
  };
}
```

```ts
// CodeEditor.tsx, extensions: `override` replaces the built-in sources, so only robot./vault. complete
autocompletion({ override: [heistCompletions(vaultCompletions(task))], icons: false }),
```

Theme it like the rest of the screen: `.cm-tooltip-autocomplete` gets the CRT background, a `--color-ph-dim` border
and VT323 text, and the selected item uses `inverse`. Adding `localCompletionSource` (the student's own variable names)
to `override` is a reasonable later step.

---

### 8. Room 0: the systems check (the "robot lab")

Options:

| Option | What | Cost | Notes |
|---|---|---|---|
| A. A separate garage scene | the fired devs' garage seen through their webcam: a workbench and a homemade test keypad | a fifth scene, props, a webcam look | the most story; the most work |
| **B. The lobby, before the heist** | the front-door scene; the keypad stays off until the checklist is done (or skipped) | **no new 3D work** | the CCTV camera filming a dancing robot is itself the joke |
| C. No scene | text exercises only | none | wastes the robot |

**Recommendation: B.** Brief: *"AlgoBot is in Artificialslop's lobby. It's late and nobody is watching the cameras
(probably). Run a systems check before he touches the keypad."* The lock panel shows a checklist in place of the lock cells:

```
SYSTEMS CHECK                                  tries: none needed
[x] WAKE UP      robot.wave()
[ ] MIC          robot.say(...)  anything
[ ] MOTORS       dance 3 times in one run
[ ] FACE         show all 4 faces in one run
[ ] LEGS         walk to the X on the floor     (bonus)
[ ] KEYPAD       try the practice lock          (puzzles section)
```

- Goals are checked against the run's timeline (for example, "3 dance events in one run"). Copy-pasting 3 lines counts
  as much as a loop. The hint says: *"You could copy the line 3 times... or let a loop do it."*
- The FACE goal teaches `for f in ["angry", "sad", "surprised", "normal"]:`. That is the same loop over a list of
  strings that Room 1 needs for trying characters. It is the bridge to the real puzzle.
- LEGS: a taped X on the lobby floor. It is checked with AlgoBot's final position from the player, and it is the only place movement "counts" (as a tutorial step).
- KEYPAD: a short practice lock with a printed answer, to meet `vault.check()` and the typing. The puzzles section decides it.
- Starter `task0.py`:

```python
# Room 0 - Systems check
# AlgoBot is in the lobby. Nobody is watching the cameras. Probably.
# Press F5 to run. Type help(robot) to see everything he can do.

robot.wave()
robot.say("Systems check.")

# 1. Make him dance 3 times.
# 2. Show all four faces: "normal", "angry", "sad", "surprised"
```

- 5-10 minutes. The host can skip it (an event setting, backend section). No points, or a small badge (scoring section).
- It is where easter eggs 1, 2, 4 and 5 are most likely to be found, and where the teacher can demo the API on the projector in two minutes.

---

### 9. Implementation sketch

#### 9.1 Events and commands

The runtime section owns the event envelope. What the robot and the director need from it:

```ts
// src/lib/game/timeline.ts
export type TimelineEvent =
  | { seq: number; type: "print"; text: string }
  | { seq: number; type: "robot"; call: RobotCall }
  | { seq: number; type: "check"; guess: string; right: boolean[]; tries: number; lock: number; opened: boolean; alarm: boolean }
  | { seq: number; type: "error"; line: number | null; message: string }
  | { seq: number; type: "end"; reason: "done" | "timeout" | "stopped" };
```

```ts
// src/lib/game/robot.ts
export type Gesture = "wave" | "dance" | "jump" | "yes" | "no" | "thumbs_up" | "punch";
export type Face = "normal" | "angry" | "sad" | "surprised";

/** One robot.* call from Python. */
export type RobotCall =
  | { kind: Gesture | "sit" | "fall" | "turn_left" | "turn_right" | "coffee" }
  | { kind: "walk"; steps: number }
  | { kind: "say"; text: string }
  | { kind: "face"; name: Face };

/** What the robot plays: the calls, plus the moves the director puts around them. */
export type RobotCommand =
  | RobotCall
  | { kind: "enter" }                                   // walk in from the door (switching rooms)
  | { kind: "look"; at: "camera" | "keypad" }
  | { kind: "home" }                                    // retrace his path back to the keypad
  | { kind: "stand" }                                   // added after sit
  | { kind: "type"; guess: string; onKey?: (i: number) => void }
  | { kind: "react"; mood: "best" | "open" | "alarm" | "timeout" | "error" | "dizzy" | "tamper" };
```

The **director** (`src/lib/game/director.ts`, new) turns events into commands, chooses the speed, and feeds three outputs:
the output pane, the lock state, and `robot.play()`. For example, `{type: "check"}` becomes `home` (only if he is away),
`look keypad`, `type`, and maybe `react`. `{call: "dance"}` becomes `look camera` (only if he is at the keypad) and then `dance`.
The robot stays simple: it plays commands at a speed.

```ts
// director.ts (core of the speed ladder)
const TURBO_BUDGET = 8;                                  // seconds for all checks after the 10th
function rateFor(ev: TimelineEvent, checkIndex: number, checksLeft: number | null, mode: "auto" | "1x" | "max") {
  if (mode === "1x") return 1;
  if (ev.type === "check" && (ev.opened || ev.alarm)) return 1;           // the payoff is always at 1x
  if (mode === "max") return 60;
  if (ev.type !== "check") return cosmeticCount < 12 ? 1 : currentRate;   // past that, skipped when currentRate >= 3
  if (checkIndex < 3) return 1;
  if (checkIndex < 10) return 3;
  const base = checkSeconds(ev.guess.length);
  return checksLeft ? Math.max(3, (checksLeft * base) / TURBO_BUDGET) : 12;  // streaming without a total: a fixed 12x
}
```

#### 9.2 `robot.ts`: from a phase machine to a command queue

The current `Phase` machine (`walk -> turn -> wave -> turn -> idle`) becomes the first commands in the queue:
`enter(room)` = `[walk in, look camera, wave, look keypad]`. Everything else is new commands. The `play(name, fade)` crossfade,
the `heading()`, `ease()`, `turn` maths, and the `SPEED`/`TURN` constants stay as they are.

```ts
const LOOPS = new Set(["Idle", "Walking", "Running"]);           // Dance plays one cycle, as a one-shot
const CLIP: Record<Gesture | "coffee", string> = {
  wave: "Wave", dance: "Dance", jump: "Jump", yes: "Yes", no: "No", thumbs_up: "ThumbsUp", punch: "Punch", coffee: "ThumbsUp",
};
const LEGS = new Set(["walk", "turn_left", "turn_right", "home", "look", "type", "fall", "dance", "jump", "enter"]);

type Job = { cmd: RobotCommand; done: () => void };
const queue: Job[] = [];
let cur: (Job & { t: number; len: number }) | null = null;
let rate = 1, seated = false;

/** Queue a command; the promise resolves when it has played (the blocking runtime waits on it). */
function play(cmd: RobotCommand): Promise<void> {
  return new Promise(done => queue.push({ cmd, done }));
}

function next() {
  let job = queue.shift()!;
  if (seated && LEGS.has(job.cmd.kind)) { queue.unshift(job); job = { cmd: { kind: "stand" }, done: () => {} }; }
  cur = { ...job, t: 0, len: begin(job.cmd) };
}

/** Start a command; returns how long it lasts at 1x. */
function begin(c: RobotCommand): number {
  switch (c.kind) {
    case "wave": case "dance": case "jump": case "yes": case "no": case "thumbs_up": case "punch": case "coffee": {
      const name = CLIP[c.kind];
      clipTo(name, 0.2);
      return actions.get(name)!.getClip().duration - 0.25;      // Idle fades in over the last 0.25 s
    }
    case "sit":   clipTo("Sitting", 0.15); seated = true; return 0.6;
    case "stand": clipTo("Standing", 0.1); seated = false; return 0.42;
    case "fall":  clipTo("Death", 0.1); return 0.96 + 1.0 + 0.96;  // fall, lie still, get up (backwards, in tick)
    case "turn_left": case "turn_right":
      spin.a0 = root.rotation.y; spin.a1 = spin.a0 + (c.kind === "turn_left" ? 1 : -1) * Math.PI / 2;
      return TURN;
    case "look": {
      const to = c.at === "keypad" ? heading(0, -1) : headingToCamera();
      const d = Math.abs(wrap(to - root.rotation.y));
      if (d < 0.05) return 0;
      spin.a0 = root.rotation.y; spin.a1 = to;
      return Math.max(0.25, TURN * d / (Math.PI / 2));
    }
    case "walk": {                                              // march 5 cm at a time until a wall or prop stops him
      const end = clearPath(root.position, root.rotation.y, c.steps * 0.5, grid);
      walkFrom.copy(root.position); walkTo.copy(end.point); bumped = end.blocked;
      trail.push(end.point.clone());                            // for "home": the way back is known to be clear
      clipTo("Walking", 0.2);
      actions.get("Walking")!.timeScale = Math.sign(c.steps) || 1;   // negative steps: the moonwalk
      return walkFrom.distanceTo(walkTo) / SPEED;
    }
    case "say":  onSay(c.text, 1.2 + 0.05 * c.text.length); return 0.3;
    case "face": setFace(c.name); return 0.25;
    case "type": typed = -1; reachTarget = 1; return (reach > 0.9 ? 0 : 0.35) + 0.12 * c.guess.length + 0.35;
    // enter, home, react: same pattern (walk along a path, or a short list of clips and faces)
    default: return 0;
  }
}

function tick(c: RobotCommand, t: number, len: number) {
  const u = len > 0 ? Math.min(1, t / len) : 1;
  if (c.kind === "walk") root.position.lerpVectors(walkFrom, walkTo, u);
  if (c.kind === "turn_left" || c.kind === "turn_right" || c.kind === "look")
    root.rotation.y = spin.a0 + wrap(spin.a1 - spin.a0) * ease(u);
  if (c.kind === "fall" && t > 1.96 && !reversed) {             // get up: the Death clip played backwards
    const a = actions.get("Death")!;
    a.paused = false; a.timeScale = -1; a.time = a.getClip().duration; reversed = true;
  }
  if (c.kind === "type") {
    const k = Math.floor((t - 0.35) / 0.12);
    if (k >= 0 && k < c.guess.length && k !== typed) { typed = k; tap = 1; c.onKey?.(k); }   // the lock panel shows character k
  }
}

function finish(c: RobotCommand) {
  if (c.kind === "walk") { actions.get("Walking")!.timeScale = 1; if (bumped) setFace("surprised", 0.6); }
  if (c.kind === "type") reachTarget = 0;
  if (c.kind !== "sit" && c.kind !== "say" && c.kind !== "face") clipTo("Idle", 0.25);
}

// in the returned handle, in place of today's phase code
update(dt: number) {
  const k = dt * rate;                                          // one speed for clips and moves
  mixer?.update(k);
  if (!cur && queue.length) next();
  if (cur) {
    cur.t += k;
    tick(cur.cmd, cur.t, cur.len);
    if (cur.t >= cur.len) { finish(cur.cmd); const d = cur.done; cur = null; d(); }
  }
  applyFace(k);
  applyArm(k);                                                  // after the mixer, so it wins over Idle
  return true;
},
setRate(r: number) { rate = r; },
/** Skip: drop the queue and snap to where everything ends up. */
skip() { /* run begin + finish for each queued command with t = len, then hide the bubble and set the face */ },
/** Cut back to the keypad (Run again, switching rooms), behind the monitor's static. */
reset(room: Room) { /* the same as enter(room, now, instant = true) today, plus clearing face, seat, trail and bubble */ },
```

Here `clipTo(name, fade)` is today's `play(name, fade)`, renamed so it doesn't clash with the queue's `play(cmd)`.
`clearPath` uses the existing `createFloorGrid()` from `src/lib/office/collision.ts`. It is built once per room from the
baked room meshes, and its `resolve()` and `nearestFree()` are already used by the third-person player.
Walking into the laser fence counts as a wall, with a small "zap": face `surprised` and a `Jump`.

#### 9.3 Faces

```ts
// in the loader, before creating the actions
for (const clip of gltf.animations)   // every clip has a constant-zero track for the face; drop it so the face is ours
  clip.tracks = clip.tracks.filter(t => !t.name.endsWith(".morphTargetInfluences"));
const faceMeshes: THREE.Mesh[] = [];
model.traverse(o => { const m = o as THREE.Mesh; if (m.morphTargetInfluences) faceMeshes.push(m); });  // Head_2, Head_3, Head_4

const MORPH = { angry: 0, surprised: 1, sad: 2 } as const;     // their morphTargetDictionary
const faceNow = [0, 0, 0], faceGoal = [0, 0, 0];
let faceUntil = 0, faceAfter: Face = "normal";                  // for short flashes (a bump, a zap)

function setFace(f: Face, seconds = 0) {
  faceGoal.fill(0);
  if (f !== "normal") faceGoal[MORPH[f]] = 1;
  // seconds > 0: go back to the previous face afterwards (bookkeeping left out)
}
function applyFace(dt: number) {
  const k = 1 - Math.exp(-14 * dt);
  for (let i = 0; i < 3; i++) faceNow[i] += (faceGoal[i] - faceNow[i]) * k;
  for (const m of faceMeshes) for (let i = 0; i < 3; i++) m.morphTargetInfluences![i] = faceNow[i];
}
```

#### 9.4 The typing pose (no clip reaches the keypad)

Aim the shoulder so the line from the shoulder to the fingertip points at the keypad, and blend it in over the
mixer's pose. Then add a small elbow poke for each key. It is a few vector operations per frame, and only while he types.

```ts
const arm = { upper: model.getObjectByName("UpperArmR")!, lower: model.getObjectByName("LowerArmR")!, tip: model.getObjectByName("Middle2R")! };
let reach = 0, reachTarget = 0, tap = 0;
const keyPoint = new THREE.Vector3();                           // the keypad's middle key, world space, set in enter()

function applyArm(dt: number) {
  reach += (reachTarget - reach) * (1 - Math.exp(-10 * dt));
  tap = Math.max(0, tap - dt * 8);
  if (reach < 0.01) return;
  arm.upper.updateWorldMatrix(true, true);
  const s = arm.upper.getWorldPosition(v1), h = arm.tip.getWorldPosition(v2);
  const turnW = q1.setFromUnitVectors(h.sub(s).normalize(), v3.copy(keyPoint).sub(s).normalize());
  const P = arm.upper.parent!.getWorldQuaternion(q2);
  q0.copy(arm.upper.quaternion);                                // what the mixer wanted
  arm.upper.quaternion.premultiply(q3.copy(P).invert().multiply(turnW).multiply(P));   // local = P^-1 * turn * P * local
  arm.upper.quaternion.slerpQuaternions(q0, arm.upper.quaternion, reach);
  arm.lower.rotateX(-0.35 * Math.sin(tap * Math.PI) * reach);   // a poke per key; check the axis in the browser
}
```

In turbo (speed of 8x or more), `tap` is driven at a fixed visual 12 Hz instead of once per character, so the arm hammers
without strobing. Together with section 1.6 option 1 (keypad at about 1.15 m, standing at `z0 + 0.45`), the fingertip lands on the keys.

#### 9.5 The speech bubble

| Option | Good | Bad |
|---|---|---|
| **A. An HTML overlay pinned to his head** (styled like the existing `osd` and `inverse`) | sharp VT323 text you can read, styled like the camera labels already on the tube; cheap | must follow the head and the CRT lens (solved below) |
| B. A canvas sprite in 3D above his head | automatically gets the lens, scanlines and glow | at 80% resolution plus CRT blur, small text is hard to read; a texture redraw per `say` |
| C. A fixed CCTV caption line at the bottom of the live camera (`ALGOBOT> hi`) | simplest; very readable | not visibly coming from him |

**Recommendation: A.** C is the fallback if the quad view stays and the bubble gets crowded. ADAM's replies (egg 4) use
the same component in navy, pinned to the TV's world position.

The monitor reports a position each frame, and only while a bubble is up. React state changes only when a bubble
appears or disappears; the position goes straight into the element's `style.transform` through a ref.

```ts
/** A world point -> CSS pixels on the tube, undoing the shader's lens and curved glass (same constants as monitor.ts). */
function toScreen(p: THREE.Vector3, cam: THREE.Camera, room: number, quad: boolean, w: number, h: number) {
  const n = v.copy(p).project(cam);                             // -1..1
  const sx = n.x / 2, sy = n.y / 2;                             // = src - 0.5
  let lx = sx, ly = sy;                                         // solve l * (1 + 0.22 |l|^2) / 1.11 = s
  for (let i = 0; i < 4; i++) { const f = 1.11 / (1 + 0.22 * (lx * lx + ly * ly)); lx = sx * f; ly = sy * f; }
  const cx0 = room % 2, cy0 = room < 2 ? 1 : 0;                 // the room's quarter (GL: y up)
  const u = quad ? (cx0 + lx + 0.5) / 2 : lx + 0.5;
  const t = quad ? (cy0 + ly + 0.5) / 2 : ly + 0.5;
  const tx = u - 0.5, ty = t - 0.5;                             // the glass: uv - 0.5 = c (1 + 0.05 |c|^2)
  let cx = tx, cy = ty;
  for (let i = 0; i < 4; i++) { const f = 1 / (1 + 0.05 * (cx * cx + cy * cy)); cx = tx * f; cy = ty * f; }
  return { x: (cx + 0.5) * w, y: (0.5 - cy) * h };
}
// the anchor: 1.6 m above his feet (his head ends at 1.45 m)
```

The bubble is at most 24 characters wide and shows 60 characters before "...". It is kept inside the live camera's area,
and a small tail points down at his head. Each new `say` replaces the bubble; it waits only if the previous one has been up for less than 1.2 s.

#### 9.6 The Python prelude

It runs hidden before the student's code. `_heist.emit` belongs to the runtime section: in model 1 it posts the event
and returns, and in model 2 it posts and waits. The robot code is the same either way.

```python
import ast, builtins, difflib
import _heist                                   # from JS: emit(kind, data) -> None

class RobotError(Exception):
    """A mistake with a friendly message: the runner shows 'Line N: message' and no traceback."""

_FACES = ["normal", "angry", "sad", "surprised"]
_PUBLIC = ["wave", "dance", "jump", "yes", "no", "thumbs_up", "punch", "sit", "fall",
           "say", "face", "walk", "turn_left", "turn_right"]
_MAX_MOVES = 200

def _gave(args):
    if not args:
        return ". The brackets are empty."
    if len(args) > 1:
        return f". You gave it {len(args)} things."
    a = args[0]
    if isinstance(a, str):
        return f'. You gave it the text "{a}". Numbers go without quotes.'
    if isinstance(a, float):
        return f". You gave it {a}, which is not a whole number."
    return f". You gave it {a!r}."

class AlgoBot:
    """AlgoBot, the robot you are programming. Type help(robot) to see what he can do."""

    def __init__(self):
        object.__setattr__(self, "_moves", 0)

    # moves with nothing in the brackets
    def wave(self, *a, **k):       self._move("wave", a, k)
    def dance(self, *a, **k):      self._move("dance", a, k)
    def jump(self, *a, **k):       self._move("jump", a, k)
    def yes(self, *a, **k):        self._move("yes", a, k)
    def no(self, *a, **k):         self._move("no", a, k)
    def thumbs_up(self, *a, **k):  self._move("thumbs_up", a, k)
    def punch(self, *a, **k):      self._move("punch", a, k)
    def sit(self, *a, **k):        self._move("sit", a, k)
    def fall(self, *a, **k):       self._move("fall", a, k)
    def turn_left(self, *a, **k):  self._move("turn_left", a, k)
    def turn_right(self, *a, **k): self._move("turn_right", a, k)
    def coffee(self, *a, **k):     self._move("coffee", a, k)       # not in help(), dir() or completion

    def walk(self, *args, **kw):
        if kw:
            raise RobotError("Just write robot.walk(3)")
        if len(args) != 1 or type(args[0]) is not int:              # type() so that True doesn't count as 1
            raise RobotError("robot.walk() needs a whole number of steps, like robot.walk(3)" + _gave(args))
        self._emit("walk", {"steps": max(-20, min(20, args[0]))})

    def say(self, *args, **kw):
        if kw or len(args) != 1:
            raise RobotError('robot.say() needs one thing to say, like robot.say("Hello")')
        self._emit("say", {"text": str(args[0])[:120]})

    def face(self, *args, **kw):
        name = str(args[0]).strip().lower() if len(args) == 1 and not kw else ""
        if name not in _FACES:
            raise RobotError("robot.face() knows these faces: " + ", ".join(f'"{f}"' for f in _FACES)
                             + '. Like robot.face("angry")')
        self._emit("face", {"name": name})

    # plumbing
    def _move(self, name, args, kw):
        if args or kw:
            raise RobotError(f"robot.{name}() doesn't need anything in the brackets. Just write robot.{name}()")
        self._emit(name, {})

    def _emit(self, kind, data):
        n = self._moves + 1
        object.__setattr__(self, "_moves", n)
        if n == _MAX_MOVES + 1:
            print(f"(AlgoBot has done {_MAX_MOVES} moves in this run. He'll skip the rest; your code keeps running.)")
        if n <= _MAX_MOVES:
            _heist.emit("robot", {"kind": kind, **data})

    def __getattr__(self, name):            # only called for names that don't exist
        if name.startswith("_"):
            raise AttributeError(name)
        close = difflib.get_close_matches(name.lower(), _PUBLIC, n=1, cutoff=0.6)
        hint = f" Did you mean robot.{close[0]}()?" if close else " Type help(robot) to see what he can do."
        raise RobotError(f'AlgoBot doesn\'t know how to "{name}".{hint}')

    def __setattr__(self, name, value):
        raise RobotError("AlgoBot's parts can't be changed from Python. Use his functions, like robot.dance().")

    def __dir__(self):
        return list(_PUBLIC)

    def __repr__(self):
        return "<AlgoBot: type help(robot) to see what he can do>"

robot = AlgoBot()

_builtin_help = builtins.help
def help(thing=None):
    if thing is robot:
        print(_ROBOT_MANUAL)                 # the text in section 7.3
    elif thing is vault:
        print(vault._manual())               # puzzles section
    elif thing is None:
        print("Try help(robot) or help(vault).")
    else:
        _builtin_help(thing)
builtins.help = help

def _lint(source):
    """Warnings for robot.x / vault.x written without brackets (which silently do nothing)."""
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return []                            # the runner reports the syntax error itself
    notes = []
    for node in ast.walk(tree):
        v = getattr(node, "value", None)
        if isinstance(node, ast.Expr) and isinstance(v, ast.Attribute) \
                and isinstance(v.value, ast.Name) and v.value.id in ("robot", "vault"):
            name = f"{v.value.id}.{v.attr}"
            notes.append(f"Line {node.lineno}: {name} does nothing without brackets. Write {name}()")
    return notes
```

The `print` inside `_emit` goes through the same timeline, so the "200 moves" notice appears at the right moment.

#### 9.7 Changes to `monitor.ts`, `CameraMonitor.tsx` and `Game.tsx`

- `MonitorHandle` gets `robot: { play, setRate, skip, reset }`, `onSay(cb)`, `onHead(cb)`, and (if open question 3 is a yes)
  `focus(on: boolean)`. In focus mode only `rooms[live]` is rendered into the full target, and the shader's `lens()` treats
  the whole frame as one camera. A `uQuad` uniform switches between the two.
- `CameraMonitor` draws the bubble, the VCR OSD and the egg OSD flags.
- `Game.tsx`: `run()` hands the code to the runtime and its event stream to the director. `locks` and `cracked` become
  director state that changes as the playhead passes. A door opens when its opening check *plays*, not when Python finishes.

#### 9.8 Performance (one robot, school GPU)

- One mixer and about 15 actions: negligible. Keep the single shared instance (no clones).
- **Never add or remove a light at runtime, and never switch `castShadow`.** Both change the shader program and stutter on
  a UHD 620. The alarm changes the existing SpotLight's colour and intensity, plus a uniform on the tube.
- Shadows: today the shadow is redrawn every other frame while AlgoBot moves. In turbo his arm moves all the time; redraw every third frame there.
- No text drawn in 3D (no canvas redraw per key). The bubble, OSD and lock panel are HTML.
- Lock panel React updates are batched to at most about 20 per second. In a long run, the React work is the real cost on a slow CPU, not the GPU.
- Focus mode (1 scene instead of 4) saves more frame time than everything in this section costs.

#### 9.9 Order of work (rough days for one developer)

1. Load fixes: remove the morph tracks, add a loop table, add faces. (0.5)
2. The command queue in `robot.ts` with speed, porting today's entry choreography into it. (1)
3. The prelude and `emit` wiring, once the runtime exists. (0.5)
4. The director: timeline to robot, output and lock state; Skip and the speed key. (1)
5. Typing pose and keypad height, tuned by eye. (0.5)
6. Speech bubble overlay. (0.5)
7. Completion, `help`, friendly errors. (0.5)
8. Room 0 checklist. (0.5-1)
9. Focus camera mode, if approved. (0.5)
10. Easter eggs, each optional. (0.25-0.5 each)

---

### 10. Recommended API: reference card

| Signature | What it does | Kind | Clip | Length at 1x |
|---|---|---|---|---|
| `robot.wave()` | turns to the camera and waves | cosmetic | `Wave` | 1.8 s |
| `robot.dance()` | turns to the camera and dances | cosmetic | `Dance` (one cycle) | 3.3 s |
| `robot.jump()` | jumps | cosmetic | `Jump` | 0.7 s |
| `robot.yes()` | nods | cosmetic | `Yes` | 1.7 s |
| `robot.no()` | shakes his head | cosmetic | `No` | 1.7 s |
| `robot.thumbs_up()` | thumbs up | cosmetic | `ThumbsUp` | 1.6 s |
| `robot.punch()` | punches ahead (keypad: tamper alert, no penalty) | cosmetic + egg | `Punch` | 0.8 s |
| `robot.sit()` | sits; his next move stands him up | cosmetic | `Sitting` / `Standing` | 0.4 s + 0.4 s |
| `robot.fall()` | falls over, gets up | cosmetic | `Death`, forwards then backwards | 2.9 s |
| `robot.say(text)` | speech bubble + `AlgoBot: text` in the output | cosmetic | none | 0.3 s (bubble 1.2-5 s) |
| `robot.face(name)` | `"normal"` / `"angry"` / `"sad"` / `"surprised"`, kept until changed | cosmetic | morphs `Angry`, `Surprised`, `Sad` | 0.25 s |
| `robot.walk(steps)` | 0.5 m per step, negative = backwards, stops at walls | cosmetic | `Walking` (reversed for negative steps) | 0.5 s per step |
| `robot.turn_left()` | quarter turn left | cosmetic | `Idle` + rotation | 0.6 s |
| `robot.turn_right()` | quarter turn right | cosmetic | `Idle` + rotation | 0.6 s |
| `vault.check(guess)` | **the only try.** AlgoBot walks back if needed, types the guess, reacts; gives back the result (puzzles section) | **gameplay** | typing pose (code) | 0.7 s + 0.12 s per character |
| `help(robot)` | prints the manual | help | — | — |
| `robot.coffee()` | hidden (egg 6) | cosmetic | `ThumbsUp` + mug | 2 s |

Automatic (no code): typing every check, a nod on a new best, celebrating and walking through when a lock opens,
panic on the alarm or time-out, a head shake on an error, falling over "dizzy" when an endless loop is stopped.

---

### 11. Dependencies on the other sections

- **Python runtime:** provide `_heist.emit(kind, data)` and one ordered event stream (print, robot, check, error, end).
  Turn `RobotError` into `Line N: message` without a traceback. Add a runtime-wide `NameError` hint ("Did you mean
  robot?"). Interrupt and skip semantics as in 5.5. Prefer streamed record-and-replay. If blocking is chosen,
  `robot.play()` returns a Promise to hang `Atomics.notify` on.
- **Puzzles and difficulty:** keep `vault` as one name with one interface in every room. Define the result of
  `vault.check` and the fields `opened` and `alarm` on each check event. Consider the virtual "typing time" clock for the
  elevator (5.7). Design Room 0's practice lock. Write `vault._manual()` for `help(vault)`.
- **Backend and scoring:** a lock counts as opened when Python opened it, not when the playback shows it. Robot calls
  never score (except an optional Room 0 badge). The host setting to skip Room 0.
- **UI (whoever owns the camera pane):** the focus camera mode (1.5), the keypad height (1.6), the keys for Skip, speed and manual (5.3).

---

### 12. Open questions for the teacher

1. **Purely cosmetic robot (recommended), or one room where movement or actions matter?**
2. **`vault` as the lock's name in every room (or `keypad`)? And no `robot.type()` (recommended)?**
3. **Can the live camera fill the monitor during playback?** In the quad view AlgoBot is about 70 px tall and faces are barely visible.
4. **Can the keypads come down to about 1.15 m, with AlgoBot standing a bit closer?** No clip reaches 1.3 m.
5. **Room 0 in the lobby (no new 3D work), or a separate garage scene?**
6. **Playback speed: AUTO with a Skip key and a 1x/MAX toggle (recommended), or fixed?**
7. **Punching the keypad: no penalty (recommended)?**
8. **Hidden `robot.coffee()`: yes or no?** Will ADAM (the guy) be a 3D character in the safe? (There are Rocketbox characters in `public/assets/models/rocketbox/`.)
9. **Should Room 0 or cosmetic achievements count for anything on the scoreboard?**
10. **Faces: is `"normal"` the right name for no morph?** It depends on whether the default face reads as neutral or happy on screen.
11. **Function keys:** F1, F6 and F7 are taken by Chrome and Edge. Are F2 (manual), F4 (speed) and F9 (skip) OK?
12. **ADAM's replies: English only, or also react to "salam" and "bonjour"?**

---

## Part 4. Events, flags, scoring and cheating

> **Merge note.** Part 0 (0.6) changes this part in four places:
> - **Codes and runs:** every Run in rooms 1 to 4 gets a fresh code (Part 1), so `POST /api/play/runs` applies to every room, not only the elevator. Tries are counted per run, not per team, and an alarm simply ends that run; there is no code to re-roll.
> - **The elevator:** it is not timed on the server. Its limit is a per-floor tries budget (Part 1), so the grace windows are not needed.
> - **Alarm penalty:** dropped. With fresh codes, every failed test run sets off the alarm. Hints still cost points, and fewest tries in the winning run breaks ties.
> - **Latency table (§2.1):** it uses the old elevator numbers (950 checks). With Part 1's elevator it is 110 to 380 checks, which makes the LAN "strict mode" more realistic, but it is still not needed.

This section covers where the game runs, where the secret codes live, how solves and tries are recorded, how points work, what the teacher can control, the data model and API, privacy for minors, and a phased roadmap. It is written against the code as it is today: `src/lib/events.ts`, `src/lib/storage.ts`, `src/components/home/HostScreen.tsx`, `src/components/home/JoinScreen.tsx`, `src/components/game/Game.tsx` and `src/lib/game/tasks.ts`. It also uses the Next.js 16.5 docs in `node_modules/next/dist/docs/`.

> **Short version.** Phase 0: one laptop, no server, for testing the puzzles. Phase 1: the teacher's laptop runs `next start` on a Wi-Fi network the teacher controls, with one SQLite file and a live projector scoreboard. This works with no internet at all. Phase 2: put the same app online, for events that students play from home over several days. Each team gets its own codes, derived from a secret only the server knows. The browser checks guesses on its own, so checks are instant, but it never sees the code in plain text. The server recounts every try, enforces the alarm and the elevator timer, and accepts a solve only when it can verify it.

---

### 1. Hosting options

#### 1.1 Comparison

| | (a) Client only | (b) Teacher laptop on the LAN | (c) Hosted (Vercel + DB, or a small VPS) | (d) Realtime BaaS (Supabase, Firebase, PartyServer) |
|---|---|---|---|---|
| Money | 0 | 0 (a travel router costs about $25-35 if you buy one) | Vercel Hobby is $0 but non-commercial only (see 1.4). Vercel Pro is $20/month. A VPS is about €6-7/month. The DB free tiers are enough. | Free tiers are enough. Firebase server code needs the Blaze plan, which requires a card. |
| Setup for one teacher | None | Medium the first time (build, firewall, address), then low | Vercel: low (git push + env vars). VPS: medium-high (Linux, HTTPS). | Medium-high: a second platform, access rules, vendor SDK |
| Bad school internet | Unaffected | **Unaffected: needs no internet** | Weak. Every student downloads the 3D assets and the Python runtime through the school's connection, and every solve needs the network. | Weak, for the same reason |
| Live scoreboard | No | Yes. Server-Sent Events, about 0 latency. | Polling every 3-5 s on Vercel. SSE on a VPS. | Yes, push |
| Play from home | No | No | Yes | Yes |
| Where the data lives | Each browser | Teacher's laptop (in Morocco) | The region you pick (choose the EU) | The vendor's region |
| Biggest risk | No shared anything | School Wi-Fi blocks laptop-to-laptop traffic | School internet down or filtered | Lock-in. Logic is split between two platforms. |

#### 1.2 (a) Fully client-side (localStorage only)

This is how the app works today. `lookupEvent()` accepts every code, `saveHosted()` stores the event in the teacher's browser, and `Game.tsx` keeps `cracked`/`locks` in React state.

- **Pros:** no setup, works offline, nothing to secure, no personal data leaves the device. It is perfect for building and testing puzzles together with the Python runtime.
- **Cons:** no shared scoreboard, so the teacher cannot see progress. Teammates cannot share progress across laptops. The tries budget resets on reload. There is no way to verify anything, so it runs on the honor system.
- A possible "paper event" variant: put the event secret inside the event code so every laptop derives the same codes, and have each team read its finish time to the teacher. It is cheap but forgeable, and it is not worth building now that (b) costs so little.

**Use it for:** Phase 0 (the single-device demo) and as the dev mode.

#### 1.3 (b) The teacher's laptop on the school LAN

The laptop runs the production build and students open `http://<laptop-ip>`.

**How it works:**
1. **At home, with internet:** `npm run build`. `next/font/google` downloads the VT323/Inter fonts at build time and serves them itself. The docs say "No requests are sent to Google by the browser" (`app/api-reference/components/font.md`). There are no CDN URLs in `src/` today, so the built app runs with no internet. Pyodide also has to be served from `public/` (see Dependencies).
2. **At school:** `npx next start -p 80`. `next start` listens on `0.0.0.0` by default (`app/api-reference/cli/next.md`: "Default: 0.0.0.0"), so other devices can reach it. Port 80 makes the address shorter (`http://192.168.8.23` instead of `...:3000`). Windows does not reserve low ports. If something else already uses port 80, fall back to 3000.
3. **Windows firewall:** the first time Node listens, Windows shows "Windows Defender Firewall has blocked some features of Node.js". Tick **Private** only, and mark the event Wi-Fi as Private. As a one-time admin command:
   ```bat
   :: admin cmd: allow inbound HTTP for the game on private networks only
   netsh advfirewall firewall add rule name="ALGO HEIST" dir=in action=allow protocol=TCP localport=80 profile=private
   :: admin PowerShell: mark the event Wi-Fi as Private
   Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private
   ```
4. **Giving students the address:** students use laptops, which rarely scan QR codes. The main method is a **big URL on the projector** (the /host lobby shows it). A QR code is still useful for phones and tablets, and for the teacher's phone to open the board.
   - A small `GET /api/lan` route returns the laptop's IPv4 addresses (`os.networkInterfaces()`), and the host page prints them with `location.port`.
   - **mDNS** (`http://heist.local` after renaming the laptop to `heist`) only resolves on Windows 10 1903 and newer. Android support is patchy. Treat it as a bonus, not the plan.
   - With an OpenWrt-based travel router (for example GL.iNet), DHCP hostnames usually resolve as `heist.lan`. Test this beforehand.
5. **Storage:** one SQLite file (`data/heist.sqlite`) through Node's built-in `node:sqlite`. Node 24.4 is installed here, and the module needs no flag since 22.13. It is still pre-stable: release candidate from 24.15. Older 24.x builds may print an ExperimentalWarning. No native compile is needed. To back up, copy the file. To delete everything, delete the file.
6. **Live updates:** `next start` is one long-running Node process, so an in-memory event bus plus a Server-Sent Events route gives an instant scoreboard (sketch in 7.4).

**Risks and fixes:**
- **Client isolation** ("AP isolation") is common on school and guest Wi-Fi. It blocks laptop-to-laptop traffic entirely, so nothing can reach the server. **Fix:** bring your own Wi-Fi network.
  - A $25-35 travel router (no internet needed) handles 30+ laptops. This is the most reliable option.
  - The Windows "Mobile hotspot" on the teacher's laptop allows only **8 devices by default** ([Connectify](https://connectify.me/blog/virtual-router/windows-hotspot-device-limit/), [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/569664/windows-mobile-hotspot)), so it only suits small groups.
- **The laptop sleeping:** keep it plugged in, set `powercfg /change standby-timeout-ac 0`, and set "closing the lid does nothing".
- **Not a "secure context":** `http://192.168.x.x` is not one, while `http://localhost` is. On student laptops this means:
  - no `crypto.subtle` (Web Crypto) and no `crypto.randomUUID()`;
  - no service worker;
  - no `SharedArrayBuffer`, which needs a secure context *and* cross-origin isolation ([MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer)).
  - `crypto.getRandomValues()` still works ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues): "the only member of the Crypto interface which can be used from an insecure context"), so `createEvent()` is fine.
  - **Consequences:** the hashing in section 2 must use a pure-JS library (`@noble/hashes`), and the Python runtime must not depend on SharedArrayBuffer (see Dependencies). Serving HTTPS on the LAN would need a trusted certificate on all 30 school laptops, which is not practical.
- **Bandwidth:** the first load per student is roughly 10-25 MB (JS about 2-3 MB, `xbot.glb` 2.9 MB, `algobot.glb` 0.5 MB, textures, plus Pyodide). On a local router that is a few seconds per laptop. Over a slow school internet link, 30 students × 20 MB = 600 MB, which can take many minutes. This is the strongest argument for (b) at school. Measure the real number in DevTools → Network.

**Pros:** free, needs no internet, about 3 ms latency, instant live board, data stays on the teacher's laptop (which helps with privacy, see section 8), and one process makes the code simple.
**Cons:** setup on event day, a single point of failure (the laptop), and no play from home.

#### 1.4 (c) Hosted

**Vercel plus a database.** Facts checked on 2026-12-20:

| | Free tier (what matters here) | Notes |
|---|---|---|
| **Vercel Hobby** | 1M function invocations, 4 h Active CPU, 100 GB transfer per month. Function max duration 300 s. ([docs](https://vercel.com/docs/plans/hobby)) | **"You shall only use the Services under a Hobby plan for your personal or non-commercial use."** ([Terms §4](https://vercel.com/legal/terms)). Vercel's fair-use text has defined commercial as financial gain for anyone involved, *including a paid employee*. A teacher at a paid private school is probably commercial. **Ask the school, or budget for Pro ($20/month per developer seat).** New projects run functions in `iad1` (Washington). Set `"regions": ["cdg1"]` (Paris) in `vercel.json`: Hobby allows one region of your choice ([docs](https://vercel.com/docs/functions/configuring-functions/region.md)). |
| **Turso** (libSQL = SQLite dialect) | 100 DBs, 5 GB, 500M rows read and 10M rows written per month ([pricing](https://turso.tech/pricing)) | **Same SQL as the LAN SQLite file**, so one schema serves both. `@libsql/client` can also open a local `file:` DB. It is in Next's automatic `serverExternalPackages` list. |
| **Neon** (Postgres) | 100 projects, 1 GB per project, 100 CU-hours per project per month. Scales to zero after 5 min idle and cannot be turned off on Free ([pricing](https://neon.com/pricing)). | A second SQL dialect next to SQLite. The first query after idle has a cold start, so open the board before class. |
| **Upstash Redis** | 500K commands/month, 250 MB, 1 DB ([pricing](https://upstash.com/pricing/redis)) | Sorted sets fit a scoreboard, but the rest of the data model gets awkward. |
| **Supabase** | 500 MB DB, 2 active projects, 200 realtime connections, 2M messages/month. **"Free projects are paused after 1 week of inactivity."** ([pricing](https://supabase.com/pricing)) | Pausing is bad for occasional events: you would have to unpause in the dashboard before each one. |

**Estimated usage for one 60-minute event with 30 players:**
- State polls every 4 s: about 27,000 requests.
- Attempt batches: about 10,000 requests.
- Total: about 40K invocations and a few CPU-minutes, far inside the free limits.
- Attempt log: about 45K rows per event, against 10M Turso writes per month.

**A small VPS running the exact LAN build.** About €5.49/month for a Hetzner CX23 plus €0.50 for IPv4, according to third-party trackers ([costgoat](https://costgoat.com/pricing/hetzner), Dec 2026). Prices rose twice in 2026 and stock is patchy.
- **Pros:** the same `next start` + SQLite + SSE code as Phase 1, no commercial-use question, and HTTPS through Caddy with a cheap domain. HTTPS gives a secure context, which the Python runtime may want.
- **Cons:** you have to look after a Linux box (updates, backups).

**On bad school internet**, any hosted option keeps working through short drops if checks are local (section 2) and attempts queue in an outbox. But the first page load and the solves need the network.

#### 1.5 (d) BaaS with realtime

- **Supabase Realtime:** Postgres changes are pushed to browsers, and 200 concurrent connections on Free is enough for two classes. Server-side secrets go in Edge Functions or in our own Next routes.
- **Firebase:** Realtime DB allows 100 simultaneous connections. Firestore allows 50K reads and 20K writes per day ([pricing](https://firebase.google.com/pricing)). **Cloud Functions cannot be deployed on the free Spark plan**, because they need Blaze ([GitHub issue](https://github.com/firebase/codelab-friendlychat-web/issues/603)). So the secret-keeping code would still need Next routes somewhere.
- **PartyKit:** the hosted platform **shut down on 23 Oct 2026** ([PartyKit blog](https://blog.partykit.io/posts/hosted-platform-shutdown)). Its successor, PartyServer, runs on Cloudflare Durable Objects. These are available on the Workers Free plan with 100K requests/day, and incoming WebSocket messages count at a 20:1 ratio ([Cloudflare](https://developers.cloudflare.com/durable-objects/platform/pricing/)). It is a good fit technically, but it is a third platform with its own deploy tool.

**Verdict:** a scoreboard that updates within 3 seconds is plenty for a classroom. Push is only nice to have, and none of these services removes the need for our own server code. Skip BaaS.

#### 1.6 Live updates by hosting type

| Hosting | Method | Why |
|---|---|---|
| LAN / VPS | **SSE** (`text/event-stream` from a route handler) plus an in-memory bus | One process, so the bus sees every write. The Next docs show streaming from route handlers (`app/guides/streaming.md`, "Streaming in Route Handlers"). |
| Vercel | **Polling** every 3-5 s (`GET /api/events/[code]/board`) | Functions are short-lived and do not share memory. The docs warn that WebSockets do not work on hosts that run route handlers as lambdas (`app/guides/backend-for-frontend.md`). SSE would need reconnecting every 300 s and still couldn't see other instances' writes. |
| BaaS | Vendor push | n/a |

The client code should treat both the same way: a `useLive(code)` hook tries `EventSource` first and falls back to polling.

#### 1.7 Recommendation

**Do it in phases.** Phase 0 is client-only (now). Phase 1 is the LAN for the first real class event, run on your own travel router so that neither the school Wi-Fi nor the internet can break it. Phase 2 hosts the same code online, but only if you want events played from home over several days. The example data in `lookupEvent()` ("open until Sun 21 Dec, 12:00") suggests you might. For Phase 2, prefer **a small EU VPS running the same build** (same code, no licence question). Choose **Vercel Pro + Turso** if you would rather not run a server. Keep all database access behind one small module so the swap from `node:sqlite` to `@libsql/client` touches one file.

---

### 2. Where the secret code lives, and who checks guesses

#### 2.1 Latency math: why "every check is a server call" breaks the elevator

The worst-case number of checks uses the current placeholder parameters, a 95-character alphabet (printable ASCII), and a simple position-by-position algorithm. The puzzles section owns the real algorithms and numbers.

| Room | Checks (worst case) | LAN, 3 ms per check | Internet, 60 ms (Agadir to Paris) | School Wi-Fi, 200 ms | Local check (well under 1 ms) |
|---|---|---|---|---|---|
| Front door (6 chars, no limit) | 570 | 1.7 s | 34 s | 114 s | under 1 s |
| Laser hall (16 chars, 120 tries) | 120 | 0.4 s | 7 s | 24 s | under 1 s |
| **Elevator** (10 × 6 chars, **60 s**) | 950 (smart) / 5,700 (naive) | 3 s / 17 s | **57 s / 342 s** | **190 s / 1,140 s** | under 1 s |
| Safe (40 chars, 30 tries) | 30 | 0.1 s | 2 s | 6 s | under 1 s |

The latencies are estimates. Server calls are fine on a LAN. Over the internet the elevator becomes impossible, and the class would be measuring the Wi-Fi, not the algorithm.

There is also a load problem. A beginner's `while True:` loop that calls a server check at about 300 requests/s, repeated on 30 laptops, would be 9,000 requests/s against the teacher's laptop.

#### 2.2 The options

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **(a) Client generates the code from a seed** | The browser picks or derives the code and checks locally | Works offline, no server | The code sits in memory, readable with devtools. Nothing is verified, and a reload resets the tries. |
| **(b) Every `vault.check` is a server call** | The worker does a **synchronous XHR**, which is allowed in Web Workers ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/open): "Synchronous requests are permitted in Workers"). So `vault.check` can return a value with no async plumbing. | The most honest option: the code never leaves the server and the server counts every try | Latency × checks (table above). Server load from infinite loops. Batching guesses would change the Python API. Needs the network for every check. |
| **(c) Hybrid: per-position hashes** | The server sends a lock key and one short hash per position, `H(key, i, code[i])`. The worker hashes each guessed character and compares. Attempts are reported in batches, and the server recounts them and verifies the solve. | Checks are instant and work offline. The plain code is never in memory or on the network. The server keeps progress, tries, alarms and timing. | A JS-literate student could brute-force each position (95 hashes) offline. Tries can be under-reported by blocking requests in devtools. About 40 more lines of code than (d). |
| **(d) The server sends only a seed** | The browser expands the seed into the code. The server verifies the final answer with an HMAC. | Simple, and works offline after loading | The plain code is in memory (debugger, React devtools). Same honesty limits as (c). |

#### 2.3 How much protection is worth it against teen beginners

| Threat | How likely | Recommended defence |
|---|---|---|
| Team A tells team B its code | **Very likely** | **Codes are per team** (section 3). Someone else's code is useless. |
| Copying another team's Python program | Likely | Can't be prevented, and it is arguably fine in a class. Optionally keep a code snapshot per solve so the teacher can notice copies. |
| Reloading or opening a second tab to reset the tries | Likely, once one kid finds it | **The tries count lives on the server, per team.** A reload restores it. |
| "Print what I found, hardcode it next run" to beat the alarm or the timer | Likely | **The alarm re-rolls the code. The elevator issues fresh codes on every run.** The server measures the elevator time. |
| Editing localStorage to mark rooms solved | Possible | The solved state comes only from the server |
| Calling the solve API with made-up answers | Rare | The server recomputes the code and checks |
| Reading the code in the Network tab or React devtools | Rare | (c) never sends or computes the plain code |
| Brute-forcing the position hashes in JS, or blocking attempt reports | Very rare (needs real JS skill) | Accepted. The server flags suspiciously low try counts for the teacher. |
| Joining a rival team to burn its tries | Possible | Lobby review, kick, and an optional team PIN |
| An infinite loop flooding the server | Very likely | Local checks plus batched reports make it harmless. The worker adds a fuse. |
| Asking a chatbot on a phone | Likely | Not technical: classroom rules and puzzle design |

Spend the effort on per-team codes, server-side tries and timing, and server-verified solves. **Don't** spend it on obfuscation, anti-devtools tricks or hiding code in WASM.

#### 2.4 Recommendation

**(c) hybrid, in every phase.**

- In Phase 0, a `LocalBackend` plays the server's part inside the browser, so the worker code is identical.
- (d) gives nothing that (c) doesn't: both need the same HMAC library, and (c) keeps the plain code off the client.
- Keep (b) as an optional **"strict mode" for LAN events only**, built later if the attempt logs ever show cheating.

```ts
// Worker side (the Python runtime section owns the worker; this is only the lock part).
// The lock comes from GET /api/play/state or POST /api/play/runs. Pure JS on purpose:
// crypto.subtle does not exist on http://192.168.x.x.
import { posHash } from "@/lib/heist/derive";

interface Lock { key: Uint8Array; hashes: string[]; length: number }
let lock: Lock;
let seq = 0;

/** What Python's vault.check(guess) calls: instant, and offline-safe. */
export function check(guess: string): boolean[] {
  const right = Array.from({ length: lock.length }, (_, i) =>
    i < guess.length && posHash(lock.key, i, guess[i]) === lock.hashes[i]);
  postMessage({ type: "attempt", seq: ++seq, guess, right });   // the main thread batches these to the server
  return right;
}
```

On the main thread, an **outbox** collects attempts. It sends them every 500 ms, or at once when a guess is fully right. The outbox is mirrored in `localStorage` (`algoheist.outbox`), so a refresh neither loses tries nor resets them. Each attempt carries a client `seq`, so a resent batch is never counted twice.

---

### 3. Seeds: per-team codes the server can always recompute

Each event gets 32 random bytes, `events.secret`, which never leaves the server. Every code is derived from the secret plus a label, so the server stores no codes. It can recompute any code to verify a solve, to show the teacher the answer when debugging, or to replay the attempt log.

```
secret (32 bytes, per event)
  └─ HMAC-SHA256(secret, "code|<teamId>|<room>|<lock>|<gen>")  → byte stream → the code (rejection-sampled from the alphabet)
  └─ HMAC-SHA256(secret, "key|<teamId>|<room>|<lock>|<gen>")   → lockKey (sent to the client)
       └─ hashes[i] = first 4 bytes of HMAC-SHA256(lockKey, "<i>:<code[i]>")  (sent to the client)

gen = 0, 1, 2 …   bumps on every alarm or teacher reset (tries rooms)
gen = "run:<id>"  a fresh code for every press of Run (elevator)
```

```ts
// src/lib/heist/derive.ts — shared by the server and the Phase 0 LocalBackend (npm i @noble/hashes)
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";

const enc = new TextEncoder();
export const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");

export interface LockId { team: string; room: number; lock: number; gen: number | string }
const label = (kind: "code" | "key", id: LockId) => `${kind}|${id.team}|${id.room}|${id.lock}|${id.gen}`;

/** An endless stream of bytes that depends only on (secret, label). */
function bytes(secret: Uint8Array, lbl: string) {
  let block = 0, buf = new Uint8Array(0), i = 0;
  return () => {
    if (i === buf.length) { buf = hmac(sha256, secret, enc.encode(`${lbl}#${block++}`)); i = 0; }
    return buf[i++];
  };
}

/** This team's code for one lock. Rejection sampling keeps every character equally likely. */
export function code(secret: Uint8Array, id: LockId, length: number, alphabet = PRINTABLE): string {
  const next = bytes(secret, label("code", id));
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < length) { const b = next(); if (b < limit) out += alphabet[b % alphabet.length]; }
  return out;
}

export const posHash = (key: Uint8Array, pos: number, ch: string) =>
  bytesToHex(hmac(sha256, key, enc.encode(`${pos}:${ch}`)).subarray(0, 4));   // 32 bits: chance of a false "right" is 1 in 4 billion

/** What the client receives for one lock: no code, only a key and one hash per position. */
export function commitments(secret: Uint8Array, id: LockId, length: number, alphabet = PRINTABLE) {
  const c = code(secret, id, length, alphabet);
  const key = hmac(sha256, secret, enc.encode(label("key", id)));
  return { key: bytesToHex(key), hashes: [...c].map((ch, i) => posHash(key, i, ch)), length };
}
```

- **Teams can't share answers:** the team id is in every label.
- **The alarm is meaningful:** an alarm bumps `gen`, so knowledge of the old code is worthless.
- **The safe (an English sentence)** uses the same scheme. Only the generator changes: pick from a sentence list or fill a template with the byte stream. A small list would let teams share sentences, so the puzzles section needs a large list or templates.
- **Cost:** one HMAC per character checked. Even 950 elevator checks × 6 characters is a few milliseconds in pure JS.

---

### 4. Flags and solving

#### 4.1 Classic flag vs auto-submit

| | Classic flag (`HEIST{…}` pasted into a box) | **Auto-submit when the lock opens** |
|---|---|---|
| Feel | The traditional CTF ritual; teaches the word "flag" | The door just opens in the camera view |
| Friction for beginners | Copy and paste mistakes in VT323, and an extra screen to explain | None |
| Sharing | Flags must be per team, or they get passed around | Nothing to share: the proof is the team's own right guess |
| Verification | Server checks the flag | The server sees an all-right attempt for this team's code and gen, and verifies it itself |

**Recommendation: auto-submit.** The attempt batch that contains the all-right guess is flushed at once. The server confirms `{solved: true, points, firstBlood}`, the camera plays the door opening, and the scoreboard updates. For fun, print a *receipt* in the output pane, such as `LOOT: HEIST{LASER-HALL-7QK2}`, and list it in a "loot" box. It is purely cosmetic and not needed to score.

#### 4.2 Recording tries and the alarm honestly

| Approach | Honest? | Latency | Verdict |
|---|---|---|---|
| Counted by the client only | No: a reload or a new tab resets it | 0 | No |
| **Client counts for instant feedback, the server recounts from the attempt log** | Yes, unless someone blocks requests in devtools | 0 for the student; the server catches up within 0.5 s | **Yes** |
| The server counts each check (strict mode) | Fully | 1 round trip per check | LAN only, optional |

**Rules (the server is the source of truth):**
- **Tries are per team, per room, per gen.** The worker shows `server tries + unsent attempts`.
- When the count reaches the budget without a solve, **the server records an alarm**: `alarms++`, `gen++`, `tries = 0`. It returns the new lock in the same response. The client shows the alarm at once (it knows the budget). If the network is down, it shows "the security system is resetting the lock…" until the server answers.
- **The alarm costs points** (section 5), not waiting time. The design rules say checks have no cooldown, so don't add a lockout.
- **The elevator timer is measured on the server.** `POST /api/play/runs` records `started_at` and returns 10 fresh locks. The solve must arrive within `seconds + grace` (3 s on the LAN, about 8 s hosted). The local countdown starts when the response arrives.
- **Anomaly flags, not blocks:** a solve with suspiciously few reported tries is flagged for the teacher, not rejected. Examples: the laser solved in under 5 tries, or the safe in 1. The puzzles section should supply the minimum plausible count per room.
- **Pause:** while the event is paused, attempts and solves get `409 paused`, and a running elevator attempt is voided.

---

### 5. Scoring

#### 5.1 Options

| Element | Options | Recommendation |
|---|---|---|
| Base points | Equal per room; rising with difficulty; dynamic (fewer points the more teams solve) | **Rising: 100 / 200 / 300 / 400.** The rooms are in order, so points also show progress. Dynamic scoring confuses beginners. |
| Speed | A bonus that decays with time; tie-break only; bonus only when the event is finished | **Tie-break, plus a small finish bonus** (only teams that open the safe). It doesn't punish slow learners for every room. |
| First blood | None; first only; top 3 | **+30 / +20 / +10** for the 1st/2nd/3rd solve of each room. Great to announce on the projector. |
| Alarm penalty | None; fixed; % of the room's value | **−10% of the room's value per alarm** |
| Hint cost | Free; fixed; % of the room's value | **Hint 1: −10%. Hint 2: −25% in total.** The teacher's broadcast hints are free for everyone. |
| Floor | None; 50% | **A room never scores below half its value** once solved |
| Tie-break | Last solve time; fewest alarms; fewest tries | **Earlier last solve (event time, pauses excluded), then fewer alarms, then fewer tries** |

#### 5.2 Formula

```ts
// src/lib/game/score.ts — computed on demand from progress rows, never stored, so it can't drift
const VALUE = [100, 200, 300, 400];
const BLOOD = [30, 20, 10];
const HINT_COST = [0, 0.10, 0.25];          // by the highest hint level bought

export const roomPoints = (room: number, alarms: number, hints: number) =>
  Math.max(VALUE[room] / 2, Math.round(VALUE[room] * (1 - 0.10 * alarms - HINT_COST[hints])));

/** solveRank(room): 0 for the first team to solve that room in this event, 1 for the second… */
export function teamScore(rooms: Progress[], solveRank: (room: number) => number, eventLengthMs: number) {
  let total = 0;
  for (const p of rooms) if (p.solvedAtMs != null) total += roomPoints(p.room, p.alarms, p.hints) + (BLOOD[solveRank(p.room)] ?? 0);
  const safe = rooms[3];
  if (safe?.solvedAtMs != null) total += 2 * Math.floor((eventLengthMs - safe.solvedAtMs) / 60_000);  // +2 per whole minute left
  return total;
}
```

#### 5.3 Example: Senior 1, teams of 3, 60 minutes

| Team | Door | Laser | Elevator | Safe | Room points | First blood | Finish | **Total** |
|---|---|---|---|---|---|---|---|---|
| Loop Legends | 06:10 (2nd) | 19:40 (2nd, 1 alarm) | 31:05 (1st) | 44:30 (1st) | 100+180+300+400 = 980 | 20+20+30+30 = 100 | 15 min left → 30 | **1110** |
| Null Pointers | 05:20 (1st) | 17:55 (1st) | 36:40 (2nd) | 51:10 (2nd, 2 alarms, hint 1) | 100+200+300+280 = 880 | 30+30+20+20 = 100 | 8 min left → 16 | **996** |
| Turbo Interns | 09:02 (3rd) | 28:30 (3rd, 3 alarms) | 47:15 (3rd) | — | 100+140+300 = 540 | 10+10+10 = 30 | — | **570** |
| Silent Toasters | 12:40 (4th) | 39:00 (4th, hint 2) | — | — | 100+150 = 250 | 0 | — | **250** |

Null Pointers led after three rooms, but two alarms and a hint at the safe cost them 120 points. Careful algorithms beat panicking. If another team also had 570, Turbo Interns would win the tie only if its last solve (47:15) came earlier.

**Solo vs team:** the same formula. A solo event is simply teams of one: the server creates a one-person team for each player, so scoring, the board and CSV have one code path. Each event is all solo or all teams of N, so there is no cross-mode fairness to solve. If a team is short-handed because someone is absent, use no handicap and let the teacher rebalance in the lobby.

#### 5.4 The projector scoreboard (`/board/[code]`)

The board is a separate page. Open it on the teacher's laptop (on the LAN that is `http://localhost`) and mirror it to the projector. It uses the `Screen`/`TitleBar`/`Panel` CRT primitives with very large type: 1366×768 projectors are often blurry, so aim for at least 28 px text and at most 10 rows per screen, and page through longer lists automatically every 8 s.

```
┌─ ALGO HEIST · SENIOR 1 · S1-7KQ4 ───────────────────────── 00:23:41 LEFT ─┐
│  #  TEAM              DOOR LASER ELEV SAFE     SCORE   LAST                 │
│  1  LOOP LEGENDS       ■    ■     ■    □        700    31:05               │
│  2  NULL POINTERS      ■    ■     □    □        360    17:55               │
│  3  TURBO INTERNS      ■    ▒     □    □        110    09:02   ▒ = alarm!  │
├─ FEED ──────────────────────────────────────────────────────────────────────┤
│  31:05  FIRST BLOOD  Loop Legends opened the ELEVATOR                       │
│  28:12  ALARM        Turbo Interns tripped the lasers (2)                   │
│  ▌ TRANSMISSION FROM HQ: "try the same character in every place"            │
└─ http://192.168.8.23 · join with S1-7KQ4 ──────────────────────────────────┘
```

- Updates come by SSE (LAN or VPS) or by polling (Vercel). First blood and alarm lines flash inverse for 3 s.
- **Scoreboard freeze (optional):** in the last 10 minutes the board stops updating and shows "SCOREBOARD FROZEN", for suspense. Students still see their own progress.
- In the lobby (before Start) the board shows the join URL, the code, and the teams as they arrive.

#### 5.5 Final results screen

After **End**, the board switches to results:
1. Podium (3, 2, 1, revealed one by one with a key press).
2. First blood per room.
3. Fun awards built from the attempt log, so that non-winners get noticed too:
   - "Sniper": fewest laser tries.
   - "Speedrun": fastest elevator run.
   - "Never Gave Up": the most alarms followed by a solve.
4. Class totals ("you made ADAM's vault check 14,203 guesses").
5. The ADAM reveal (the punchline scene) as the last slide.

---

### 6. Event lifecycle and teacher controls

#### 6.1 States

```
create → LOBBY ──start──► RUNNING ◄──pause/resume──► PAUSED
                             │  (time runs out, or End)
                             ▼
                           ENDED ──(after N days, or Delete)──► purged
```

#### 6.2 Controls (the /host screen grows from today's `HostedEvent`, which already has a `TODO` for this)

| Control | Behaviour |
|---|---|
| **Create** | Group, players (solo / teams of 2-4, as in `HostForm` today), minutes (5-600), and **difficulty preset** (easy / normal / hard; the puzzles section defines what each changes). A snapshot of the task parameters is saved with the event, so later code edits never change a running event. Returns the code and a **host token**. |
| **Lobby** | The list of teams and players as they join, with **rename** (team or player) and **kick**. Option: "lock joining after start" (default: late joiners allowed). |
| **Start / Pause / Resume / End / +5 min** | One server timestamp each. Elapsed event time leaves out pauses. Clients get `remainingMs` with every response and count down from it, so wrong laptop clocks don't matter. |
| **Countdown** | The same `remainingMs` drives the student header, the board and the host screen. At 0 the server rejects attempts and solves. |
| **Broadcast hint / message** | Stored in `announcements` and pushed or polled. Shown in the student output pane as `▌ TRANSMISSION FROM HQ: …` and on the board. Free for everyone. |
| **Reset** a team's room | Either "new code" (`gen++`, `tries = 0`) or "unsolve". For bugs and accidents. |
| **Kick** a player | Sets `kicked = 1`. Their token gets 401, and the client clears `algoheist.player` and shows "The teacher removed you from this event." |
| **Export CSV** | `results.csv`: rank, team, members, score, each room's time, tries, alarms and hints, and flags. Also `attempts.csv` for analysis. It starts with a UTF-8 BOM so Excel shows accented names correctly. **Cells starting with `= + - @` get a leading `'`**, which stops formula injection through team names. |
| **Delete event** | Removes all rows now. See section 8 for automatic deletion. |
| **Show answer** (debug) | Recomputes a team's current code, for checking a bug report. Hidden behind a confirm step. |

**Teacher authentication:** the host token is 24 random bytes. It is returned once, kept in the teacher's `algoheist.hosted`, and sent as `Authorization: Bearer …` on host routes; the server stores only its SHA-256. On the LAN, the server also prints a host link to its console when an event is created, so a lost token can be recovered from the laptop.

#### 6.3 Teams across devices

- **Shared:** solved rooms, the current lock (each member's lock panel shows the team's last guess), the tries and alarms, and the score. These come from the server state that every member polls or streams.
- **Per member:** the editor. Each student types their own Python, which is better for learning and avoids a CRDT and WebSocket stack (Yjs and the like).
- **"Send to team" snapshot (optional):** pushes your file to the server, and teammates see a "Lina shared task2.py · Load" link. This is cheap and useful.
- **Presence:** heartbeats from `Run` show "Lina is running task2.py" on teammates' screens, so two people don't burn the team's tries at the same time.
- **Elevator runs** belong to the player who pressed Run (each run has its own codes), so teammates don't invalidate each other's runs.
- **Joining by team name** (what `teamMembers()` fakes today) stays: typing an existing team name joins it ("You're joining omar and lina"). The teacher reviews the teams in the lobby. Optionally add a 4-character team PIN shown on members' screens, if gate-crashing becomes a problem.
- **Rejoin on another laptop:** the same event, team and name gets a new token for the same player (multiple devices allowed).

---

### 7. Data model and API (Next.js 16.5)

#### 7.1 Tables (SQLite; the same SQL runs on Turso)

```sql
CREATE TABLE IF NOT EXISTS events (
  code        TEXT PRIMARY KEY,                 -- 'S1-7KQ4' (same ALPHABET as createEvent)
  grp         TEXT NOT NULL,                    -- 'Senior 1' | 'Level 2'
  team_size   INTEGER NOT NULL,                 -- 1 = solo
  minutes     INTEGER NOT NULL,
  preset      TEXT NOT NULL,                    -- 'easy' | 'normal' | 'hard'
  tasks_json  TEXT NOT NULL,                    -- snapshot: lengths, alphabet, limits, points
  secret      BLOB NOT NULL,                    -- 32 random bytes; never sent anywhere
  host_hash   TEXT NOT NULL,                    -- sha256(host token)
  status      TEXT NOT NULL DEFAULT 'lobby',    -- lobby | running | paused | ended
  started_at  INTEGER, paused_at INTEGER, paused_ms INTEGER NOT NULL DEFAULT 0,
  freeze_min  INTEGER,                          -- board freeze, minutes before the end
  join_locked INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  delete_after INTEGER NOT NULL                 -- auto-purge time (section 8)
);
CREATE TABLE IF NOT EXISTS teams (
  id         TEXT PRIMARY KEY,
  event_code TEXT NOT NULL REFERENCES events(code) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  name_key   TEXT NOT NULL,                     -- lower-case, trimmed: 'loop legends'
  created_at INTEGER NOT NULL,
  UNIQUE (event_code, name_key)
);
CREATE TABLE IF NOT EXISTS players (
  id         TEXT PRIMARY KEY,
  team_id    TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  nickname   TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,              -- sha256(player token)
  joined_at  INTEGER NOT NULL, last_seen INTEGER,
  kicked     INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS progress (           -- one row per team per room
  team_id      TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  room         INTEGER NOT NULL,                -- index into TASKS
  gen          INTEGER NOT NULL DEFAULT 0,
  tries        INTEGER NOT NULL DEFAULT 0,      -- in this gen
  total_tries  INTEGER NOT NULL DEFAULT 0,
  alarms       INTEGER NOT NULL DEFAULT 0,
  hints        INTEGER NOT NULL DEFAULT 0,      -- highest hint level bought
  solved_at_ms INTEGER,                         -- event time, pauses excluded
  solved_by    TEXT,
  flag         TEXT,                            -- e.g. 'few tries', for the teacher
  PRIMARY KEY (team_id, room)
);
CREATE TABLE IF NOT EXISTS runs (               -- timed rooms: one per press of Run
  id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL, room INTEGER NOT NULL,
  started_at INTEGER NOT NULL, finished_at INTEGER, ok INTEGER
);
CREATE TABLE IF NOT EXISTS attempts (           -- analytics, anomaly flags, replays
  id INTEGER PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL, room INTEGER NOT NULL, lock INTEGER NOT NULL DEFAULT 0,
  gen TEXT NOT NULL,                            -- '3' or 'run:abc'
  seq INTEGER NOT NULL,                         -- client counter: resends are ignored
  guess TEXT NOT NULL,
  right_mask TEXT NOT NULL,                     -- '0110…', recomputed by the server, not trusted from the client
  t_ms INTEGER NOT NULL,                        -- event time
  UNIQUE (player_id, room, gen, seq)
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY, event_code TEXT NOT NULL REFERENCES events(code) ON DELETE CASCADE,
  kind TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS snapshots (          -- optional "send to team"
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL, file TEXT NOT NULL, code TEXT NOT NULL, at INTEGER NOT NULL
);
```

Size: about 45K attempt rows per 60-minute event with 30 players, a few MB.

#### 7.2 API surface (route handlers)

**Why route handlers and not Server Functions:**
- Server Functions are POST-only, are called through React, and "Next.js dispatches Server Actions one at a time per client" (`app/guides/server-actions.md`).
- The Python worker, the outbox, the SSE stream and the CSV download need plain HTTP, so use route handlers throughout for one mental model. (The teacher's forms *could* use Server Actions. Their CSRF check compares `Origin` with `Host`, which passes on `http://192.168.x.x` because both match. There is no need to mix the two.)

| Method & path | Who | Does |
|---|---|---|
| `POST /api/events` | Teacher | Create. Returns `{code, hostToken}` |
| `GET /api/events/[code]` | Anyone | Public info: group, mode, status, `remainingMs`. Replaces `lookupEvent()`. |
| `GET /api/events/[code]/teams?name=` | Anyone | Members of a team name. Replaces `teamMembers()`. |
| `POST /api/events/[code]/join` | Student | `{team?, name}` → `{token, playerId, teamId}` |
| `GET /api/play/state` | Player | Team progress, the current lock commitments, announcements since `?after=`, `remainingMs` |
| `POST /api/play/attempts` | Player | `{room, gen, items:[{seq, lock, guess}]}` → `{tries, alarm?, lock?, solved?, points?, firstBlood?}` |
| `POST /api/play/runs` | Player | Starts a timed run → `{runId, seconds, locks[]}` |
| `POST /api/play/runs/[id]` | Player | `{answers[]}` → verifies the codes and the time |
| `POST /api/play/hint` | Player | `{room, level}` → hint text (from the puzzles section). Records the cost. |
| `POST /api/play/snapshot` | Player | "Send to team" |
| `GET /api/events/[code]/board` | Board | Scoreboard JSON (polling) |
| `GET /api/events/[code]/stream` | Board, players | SSE: board, feed, announcements, state changes (LAN/VPS) |
| `POST /api/events/[code]/control` | Teacher | `{action: start\|pause\|resume\|end\|extend\|freeze\|lockJoin}` |
| `POST /api/events/[code]/announce` | Teacher | `{text}` |
| `PATCH /api/events/[code]/teams/[id]` | Teacher | Rename, or reset `{room, mode: "newCode"\|"unsolve"}` |
| `DELETE /api/events/[code]/players/[id]` | Teacher | Kick |
| `GET /api/events/[code]/export?file=results\|attempts` | Teacher | CSV (link with a plain `<a>`; the docs say route handlers are not `<Link>` targets) |
| `DELETE /api/events/[code]` | Teacher | Purge now |
| `GET /api/lan` | Teacher | The laptop's IPv4 addresses, for the join URL (LAN only) |

**Next.js 16.5 details that matter here** (this project has `cacheComponents: true` in `next.config.ts`):
- **GET handlers are prerendered at build time unless they touch request data or async I/O.** The docs say this explicitly for synchronous databases: "This includes queries to embedded databases with synchronous APIs, such as `better-sqlite3` or Node.js's built-in `node:sqlite`. If you need per-request data from a synchronous source, call `connection()` before the query." (`app/getting-started/caching.md`; also `app/api-reference/functions/connection.md`). **Every GET handler that reads SQLite must `await connection()` first**, or the build bakes a stale scoreboard into the bundle. POST, PATCH and DELETE handlers are never cached.
- `export const dynamic`, `runtime`, `revalidate` and the other segment exports are **not supported with Cache Components** (`app/api-reference/file-conventions/route.md`). Use `connection()` instead. Handlers run on Node.js, which `node:sqlite` needs.
- `ctx.params` is a Promise. Type it with the global `RouteContext<'/api/events/[code]/join'>` helper, which `next dev`, `next build` and `next typegen` generate.
- `@libsql/client` and `better-sqlite3` are already in Next's automatic `serverExternalPackages` list. `node:sqlite` is built in, so nothing needs configuring.
- Module-level singletons can be instantiated more than once across route bundles, so cache the DB handle and the event bus on `globalThis`.
- `instrumentation.ts` `register()` runs once at server start. Use it (behind `process.env.NEXT_RUNTIME === 'nodejs'`) to print "Students open http://192.168.8.23" in the terminal.
- **SSE and compression:** `next start` gzips responses. Next's bundled `compression` package skips responses marked `Cache-Control: no-transform` (checked in `node_modules/next/dist/compiled/compression`), so the stream sets that header and is not buffered.

#### 7.3 Sketches

```ts
// src/lib/server/db.ts — one SQLite file (LAN and VPS). For Turso, swap this file for @libsql/client.
import "server-only";                                   // npm i server-only
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA } from "./schema";                      // the SQL in 7.1

const g = globalThis as unknown as { heistDb?: DatabaseSync };
const FILE = process.env.HEIST_DB ?? "data/heist.sqlite";

export function db(): DatabaseSync {
  if (!g.heistDb) {
    mkdirSync(dirname(FILE), { recursive: true });
    const d = new DatabaseSync(FILE);
    d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2000;");
    d.exec(SCHEMA);
    g.heistDb = d;
  }
  return g.heistDb;
}

/** One write transaction. node:sqlite is synchronous, so no other request runs in between. */
export function tx<T>(fn: () => T): T {
  const d = db();
  d.exec("BEGIN IMMEDIATE");
  try { const r = fn(); d.exec("COMMIT"); return r; } catch (e) { d.exec("ROLLBACK"); throw e; }
}
```

```ts
// src/lib/server/clock.ts — event time leaves out pauses; clients only ever get remainingMs
export function eventClock(ev: EventRow, now = Date.now()) {
  const length = ev.minutes * 60_000;
  if (ev.status === "lobby" || ev.started_at == null) return { state: "lobby" as const, ms: 0, remainingMs: length };
  const paused = ev.paused_ms + (ev.paused_at ? now - ev.paused_at : 0);
  const ms = Math.min(length, Math.max(0, now - ev.started_at - paused));
  const state = ev.status === "ended" || ms >= length ? ("ended" as const) : ev.status;
  return { state, ms, remainingMs: length - ms };
}
```

```ts
// src/app/api/events/[code]/join/route.ts
import { createHash, randomBytes } from "node:crypto";
import { db, tx } from "@/lib/server/db";
import { cleanName } from "@/lib/server/names";        // section 8: length, characters, profanity
import { publish } from "@/lib/server/bus";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const id = () => randomBytes(9).toString("base64url");

export async function POST(req: Request, ctx: RouteContext<"/api/events/[code]/join">) {
  const { code } = await ctx.params;
  const body = (await req.json()) as { team?: string; name?: string };
  const ev = db().prepare("SELECT * FROM events WHERE code = ?").get(code.toUpperCase()) as EventRow | undefined;
  if (!ev || ev.status === "ended") return Response.json({ error: "No event with that code." }, { status: 404 });
  if (ev.join_locked) return Response.json({ error: "This event is closed to new players." }, { status: 403 });

  const name = cleanName(body.name);
  const teamName = ev.team_size > 1 ? cleanName(body.team) : name;   // solo = a team of one
  if (!name.ok || !teamName.ok) return Response.json({ error: name.ok ? teamName.error : name.error }, { status: 422 });

  const token = randomBytes(24).toString("base64url");
  return tx(() => {
    const key = teamName.value.toLowerCase();
    let team = db().prepare("SELECT id FROM teams WHERE event_code = ? AND name_key = ?").get(ev.code, key) as { id: string } | undefined;
    if (team) {
      const n = db().prepare("SELECT COUNT(*) AS n FROM players WHERE team_id = ? AND kicked = 0").get(team.id) as { n: number };
      if (ev.team_size === 1 || n.n >= ev.team_size) return Response.json({ error: "That team is full." }, { status: 409 });
    } else {
      team = { id: id() };
      db().prepare("INSERT INTO teams (id, event_code, name, name_key, created_at) VALUES (?,?,?,?,?)")
        .run(team.id, ev.code, teamName.value, key, Date.now());
    }
    const playerId = id();
    db().prepare("INSERT INTO players (id, team_id, nickname, token_hash, joined_at) VALUES (?,?,?,?,?)")
      .run(playerId, team.id, name.value, sha(token), Date.now());
    publish(ev.code, "lobby");                           // the bus from 7.4
    return Response.json({ token, playerId, teamId: team.id }, { status: 201 });
  });
}
```

```ts
// src/app/api/play/attempts/route.ts — the heart: recount, alarm, auto-solve
import { db, tx } from "@/lib/server/db";
import { auth } from "@/lib/server/auth";              // Bearer token → { player, team, event }
import { eventClock } from "@/lib/server/clock";
import { code, commitments } from "@/lib/heist/derive";
import { publish } from "@/lib/server/bus";

interface Body { room: number; gen: number; items: { seq: number; guess: string }[] }
const mask = (answer: string, guess: string) => [...answer].map((c, i) => (guess[i] === c ? "1" : "0")).join("");

export async function POST(req: Request) {
  const me = auth(req);
  if (!me) return Response.json({ error: "not joined" }, { status: 401 });
  const { room, gen, items } = (await req.json()) as Body;
  const clock = eventClock(me.event);
  if (clock.state !== "running") return Response.json({ error: clock.state }, { status: 409 });
  const task = me.tasks[room];
  if (!task || task.limit?.kind === "time" || items.length > 200) return Response.json({ error: "bad request" }, { status: 400 });
  if (room > 0 && !me.solved(room - 1)) return Response.json({ error: "locked" }, { status: 403 });

  return tx(() => {
    const p = me.progress(room);                          // INSERT OR IGNORE + SELECT
    if (p.solved_at_ms != null) return Response.json({ solved: true });
    if (gen !== p.gen) return Response.json({ stale: true, gen: p.gen, lock: lockFor(me, room, p.gen) });

    const id = { team: me.team.id, room, lock: 0, gen: p.gen };
    const answer = code(me.event.secret, id, task.length, task.alphabet);
    const insert = db().prepare(`INSERT OR IGNORE INTO attempts (team_id, player_id, room, lock, gen, seq, guess, right_mask, t_ms)
                                 VALUES (?,?,?,0,?,?,?,?,?)`);
    let tries = p.tries, solved = false, alarm = false;
    for (const it of items) {
      const guess = String(it.guess).slice(0, task.length + 8);
      if (insert.run(me.team.id, me.player.id, room, String(p.gen), it.seq, guess, mask(answer, guess), clock.ms).changes === 0) continue; // resend
      tries++;
      if (guess === answer) { solved = true; break; }
      if (task.limit?.kind === "tries" && tries >= task.limit.max) { alarm = true; break; }
    }

    if (solved) {
      const flag = tries < (task.minPlausibleTries ?? 0) ? "few tries" : null;
      db().prepare(`UPDATE progress SET tries = ?, total_tries = total_tries + ?, solved_at_ms = ?, solved_by = ?, flag = ?
                    WHERE team_id = ? AND room = ?`).run(tries, tries - p.tries, clock.ms, me.player.id, flag, me.team.id, room);
      publish(me.event.code, "solve", { team: me.team.id, room });
      return Response.json({ solved: true, tries, ...me.pointsFor(room) });   // points + firstBlood rank
    }
    if (alarm) {
      db().prepare(`UPDATE progress SET gen = gen + 1, tries = 0, total_tries = total_tries + ?, alarms = alarms + 1
                    WHERE team_id = ? AND room = ?`).run(tries - p.tries, me.team.id, room);
      publish(me.event.code, "alarm", { team: me.team.id, room });
      return Response.json({ alarm: true, gen: p.gen + 1, tries: 0, lock: lockFor(me, room, p.gen + 1) });
    }
    db().prepare("UPDATE progress SET tries = ?, total_tries = total_tries + ? WHERE team_id = ? AND room = ?")
      .run(tries, tries - p.tries, me.team.id, room);
    return Response.json({ tries });
  });
}

const lockFor = (me: Me, room: number, gen: number) =>
  commitments(me.event.secret, { team: me.team.id, room, lock: 0, gen }, me.tasks[room].length, me.tasks[room].alphabet);
```

```ts
// src/app/api/play/runs/[id]/route.ts — finish a timed elevator run: every lock right, in time
const GRACE_MS = Number(process.env.HEIST_RUN_GRACE_MS ?? 3000);    // ~8000 when hosted

export async function POST(req: Request, ctx: RouteContext<"/api/play/runs/[id]">) {
  const me = auth(req); if (!me) return Response.json({ error: "not joined" }, { status: 401 });
  const { id } = await ctx.params;
  const { answers } = (await req.json()) as { answers: string[] };
  return tx(() => {
    const run = db().prepare("SELECT * FROM runs WHERE id = ? AND player_id = ? AND finished_at IS NULL").get(id, me.player.id) as RunRow | undefined;
    if (!run) return Response.json({ error: "no such run" }, { status: 404 });
    const task = me.tasks[run.room], now = Date.now();
    const inTime = now - run.started_at <= task.limit!.seconds * 1000 + GRACE_MS && !me.event.pausedSince(run.started_at);
    const right = Array.from({ length: task.locks! }, (_, lock) =>
      answers[lock] === code(me.event.secret, { team: me.team.id, room: run.room, lock, gen: `run:${id}` }, task.length, task.alphabet));
    const ok = inTime && right.every(Boolean);
    db().prepare("UPDATE runs SET finished_at = ?, ok = ? WHERE id = ?").run(now, ok ? 1 : 0, id);
    if (ok) markSolved(me, run.room);                    // same path as in attempts: progress row, publish, points
    return Response.json({ ok, inTime, right });
  });
}
```

#### 7.4 Live updates on the LAN: an in-memory bus plus SSE

```ts
// src/lib/server/bus.ts — fine for one process (LAN, VPS); on Vercel, clients poll instead
import { EventEmitter } from "node:events";
const g = globalThis as unknown as { heistBus?: EventEmitter };
const bus = (g.heistBus ??= new EventEmitter().setMaxListeners(0));
export const publish = (event: string, type: string, data: unknown = {}) => bus.emit(event, type, data);
export function subscribe(event: string, fn: (type: string, data: unknown) => void) {
  bus.on(event, fn);
  return () => bus.off(event, fn);
}
```

```ts
// src/app/api/events/[code]/stream/route.ts
import { connection } from "next/server";
import { subscribe } from "@/lib/server/bus";
import { boardFor } from "@/lib/server/board";

export async function GET(req: Request, ctx: RouteContext<"/api/events/[code]/stream">) {
  await connection();                                    // never prerender: this reads SQLite on every request
  const { code } = await ctx.params;
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(c) {
      const send = (type: string, data: unknown) => c.enqueue(enc.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`));
      send("board", boardFor(code));
      const off = subscribe(code, (type, data) => send(type, type === "announce" ? data : { ...(data as object), board: boardFor(code) }));
      const ping = setInterval(() => c.enqueue(enc.encode(": ping\n\n")), 15_000);   // keeps routers from dropping idle connections
      req.signal.addEventListener("abort", () => { off(); clearInterval(ping); c.close(); });
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform" },
  });
}
```

Use at most one `EventSource` per tab. Plain HTTP/1.1 on the LAN allows about 6 connections per origin.

#### 7.5 What changes in the existing client code

- **`src/lib/events.ts`:**
  - `createEvent()` moves to `POST /api/events`. Keep `ALPHABET` and the code shape in a shared helper; the server loops until it finds an unused code.
  - `lookupEvent()` and `teamMembers()` become async fetches. The "accept every code" fallback stays only in Phase 0's `LocalBackend`.
- **`src/lib/storage.ts`:** `Player` gains `token` and `teamId`. `saveHosted` also stores `hostToken`. Add the `algoheist.outbox` helpers.
- **`src/components/game/Game.tsx`:** `cracked` and `locks` come from a `useTeamState()` hook (SSE or polling) instead of local state. `LockState` gains `gen`, and the hook returns the lock commitments that the worker needs.
- **`src/lib/game/tasks.ts`:** add `alphabet`, `points`, and `minPlausibleTries` (puzzles section). The event's `tasks_json` snapshot overrides them for a running event.
- **`src/components/home/HostScreen.tsx`:** `HostedEvent` (which has the `TODO` for the player list and scoreboard) becomes the lobby plus controls, with the join URL from `/api/lan`.
- **One interface the UI talks to**, so that Phase 0, 1 and 2 swap cleanly:

```ts
export interface HeistBackend {
  event(code: string): Promise<EventInfo | null>;
  join(code: string, team: string | null, name: string): Promise<Session>;
  state(after?: number): Promise<TeamState>;                 // progress, lock commitments, announcements, remainingMs
  report(room: number, gen: number, items: Attempt[]): Promise<ReportResult>;
  startRun(room: number): Promise<Run>;
  finishRun(runId: string, answers: string[]): Promise<RunResult>;
}
// LocalBackend (Phase 0): localStorage + derive.ts with a random local secret.
// HttpBackend (Phase 1-2): the routes above.
```

---

### 8. Privacy and safety for minors

**What we store:** a nickname or first name, a team name, a random token hash, attempts (guesses and times), solves, and optional code snapshots.
**What we never store:** emails, passwords, surnames, birthdays, photos, IP addresses, or device fingerprints.

| Topic | Recommendation |
|---|---|
| **Names** | Players: first name or nickname, 2-16 characters, letters, digits, space, `-` and `_`. Teams: 2-18 characters (the current `Field` limits). Shown on the projector, so the join screen says "first name or nickname, no surnames". |
| **Team names: filter vs generator** | Option A: free text with a filter. Option B: **a generated heist-style name with a reroll button**, such as "Silent Toasters" or "Turbo Interns". There is no typing at all and nothing to filter. **Recommend B by default, with A as a per-event switch** for teachers who want free names. |
| **Profanity filter (for free text)** | `obscenity` on npm handles English, including leetspeak ([jo3-l/obscenity](https://context7.com/jo3-l/obscenity)). It is English-only, so it will miss French and Darija. Add a short **teacher-maintained blocklist** (`data/blocklist.txt`) for French, Darija and Arabic transliterations, and normalise names before matching (lower case, strip accents and repeated letters, map 0→o 1→i 3→e 4→a 5→s 7→t @→a $→s). Final safety net: **rename and kick in the lobby**, before the board goes up on the projector. |
| **Who can see what** | Students see only their own team's details. The board shows team names, rooms and scores. The board URL needs the event code, and pages send `noindex`. |
| **Deleting data** | Each event gets `delete_after = end + 7 days` (the teacher can choose 1-30). Hosted: a **lazy purge** runs on every `POST /api/events` and the first request of each hour (`DELETE FROM events WHERE delete_after < now`, which cascades), so no cron is needed. LAN: the same purge, or delete `data/heist.sqlite`. Export the CSV first if you want to keep results. |
| **No third-party tracking** | No analytics scripts, no Vercel Web Analytics or Speed Insights, no external fonts (`next/font` serves them itself), and no CDNs. Note: Vercel keeps runtime logs, including request metadata, for 1 hour on Hobby and 1 day on Pro ([docs](https://vercel.com/docs/plans/hobby)). Log nothing personal in our own code. |
| **Where data lives** | **The LAN keeps all data on the teacher's laptop in Morocco.** Morocco's Law 09-08 (regulator: CNDP) restricts transfers abroad to countries with adequate protection, and using cloud servers abroad counts as a transfer ([summary](https://www.upsilon-consulting.com/en/international-personal-data-transfer-morocco/), [overview](https://www.dpo-consulting.com/blog/morocco-data-protection-law-09-08)). If you host, pick EU regions (Vercel `cdg1`, and an EU database region). The EU is reported to be on the CNDP adequacy list. Keep data minimal and nickname-only. **This is not legal advice: ask the school** whether its existing parental-consent forms cover this. |
| **Safety of free text** | Hints and messages come only from the teacher. There is no chat between students. Shared code snapshots stay within the team. |

---

### 9. Phased roadmap

| | Phase 0: single-device offline demo | Phase 1: LAN event | Phase 2: hosted |
|---|---|---|---|
| **Goal** | Play and test all 4 rooms with the Python runtime | First real class event, no internet needed | Events played from home over days; no laptop setup at school |
| **Build** | `derive.ts`, `LocalBackend` (random local secret in localStorage, local tries, local alarm and re-roll, local elevator timer), the worker `check()` with an `onAttempt` hook, auto-solve and the receipt | `node:sqlite` DB, route handlers (7.2), `HttpBackend` with outbox, join/host flows, lobby, start/pause/end/extend, announcements, kick/rename/reset, SSE board and results screen, CSV, name generator and filter, `/api/lan` and console URL, scoring | A store module for `@libsql/client` (Turso) *or* deploy the same build to a VPS. Polling fallback (Vercel). EU region. Lazy purge. Generous rate limits on `attempts`. Longer run grace. HTTPS (a secure context, which the runtime may want). Multi-day "open until" dates instead of minutes. |
| **Can skip** | Server, DB, auth, scoreboard, privacy work, teams across devices | HTTPS, multiple instances, automatic purge (just delete the file), presence, snapshots, strict mode | WebSockets/BaaS, multi-region, CDN tuning |
| **Event-day checklist** | n/a | Build at home. Laptop plugged in, sleep off. Router up. Firewall rule. `npx next start -p 80`. Open `/host` and check the URL from a second laptop. Board on the projector. Do a 2-minute test event before class. | Open the board 10 min early (warms up DB cold starts). Have the LAN build on the laptop as a fallback. |

---

> ### Recommended setup
> - **Phase 1 hosting:** the teacher's laptop runs `npx next start -p 80` on **your own travel router**, with one `data/heist.sqlite` file (`node:sqlite`). It needs no internet, latency is about 3 ms, and data stays in Morocco.
> - **Codes:** derived per team from a 32-byte event secret: `HMAC(secret, "code|team|room|lock|gen")`. They are never stored and can always be recomputed.
> - **Checks:** local in the worker against per-position hashes, so they are instant and the plain code never reaches the browser. The client sends attempts to the server in batches through an outbox.
> - **Honesty:** the server recounts tries per team, raises alarms (alarm means a new code plus a points penalty), times the elevator with fresh codes per run, and verifies every solve. Low try counts are flagged, not blocked.
> - **Solving:** auto-submit when the lock opens, with a cosmetic `HEIST{…}` receipt as loot.
> - **Points:** 100/200/300/400, plus first blood (+30/+20/+10), minus 10% per alarm and 10%/25% for hints (a solved room keeps at least 50%), plus 2 points per minute left when the safe opens. Ties go to the earlier last solve.
> - **Live:** SSE on the LAN or a VPS, polling every 3-5 s on Vercel. Projector board at `/board/[code]` with first-blood feed, an optional last-10-minute freeze, and a results screen with fun awards.
> - **API:** route handlers only. `await connection()` in every GET that reads SQLite (Cache Components is on).
> - **Privacy:** nicknames only, generated team names by default, the filter plus a FR/Darija blocklist for free text, no trackers, auto-delete 7 days after the event.
> - **Phase 2 (only for events played from home):** the same build on a ~€6/month EU VPS, or Vercel **Pro** + Turso (`cdg1`). Hobby is non-commercial only.

---

### Dependencies on other sections

- **Python runtime:**
  - LAN pages are served over plain HTTP, which is **not a secure context**: no `SharedArrayBuffer`, no `crypto.subtle`. Pyodide interrupts that rely on SharedArrayBuffer won't work there, so stop runaway code with `worker.terminate()` and a reload.
  - `vault.check` must be a **synchronous local function** in the worker that calls `onAttempt(guess, right)`. A synchronous XHR is only needed for the optional strict mode.
  - **Pyodide must be served from `public/`** for offline LAN events.
  - Add a worker fuse against infinite loops, for example stop a run after N checks with "AlgoBot overheated: is there an infinite loop?"
- **Puzzles and difficulty:**
  - Supply: alphabet per room, lengths, budgets, `seconds`, `minPlausibleTries`, hint texts and levels, and what the easy/normal/hard presets change.
  - Decide: **does the alarm re-roll the code** (recommended), and **does every elevator run get fresh codes** (needed, or students will hardcode the answers)?
  - Write a sentence generator with enough variety that teams can't share safe answers.
- **Robot API:**
  - The shape of `vault.check()`'s return value, what happens on a wrong length, and `vault.LOCKS` for the elevator. `vault.LOCKS` maps to `POST /api/play/runs`, which returns one commitment per lock.
  - What the robot does on `solved`, `alarm` and `stale` (the lock changed under you).

### Open questions for the teacher

1. Will events only run in class, or also at home over several days? The example "open until Sat 18:00" suggests at home. This decides whether Phase 2 is needed and whether Create takes a date or minutes.
2. Does the school Wi-Fi let laptops reach each other? Can you bring a travel router (about $25-35)?
3. Is a paid-school event "commercial" for Vercel? If you host, would you rather pay about €6/month for a VPS or $20/month for Vercel Pro?
4. Do you like the scoring (first blood, alarm penalty, finish bonus)? Do you want the last-10-minute scoreboard freeze?
5. Team names: generated names only, or free text with a filter? Can first names appear on the projector?
6. Teams: is one tries budget per team OK, with "Lina is running" warnings? Do teammates need live shared code, or are "send to team" snapshots enough?
7. Hints: should teams buy hints with points, or do you only broadcast free hints?
8. Late joiners after Start: allowed by default?
9. How long should results be kept (7 days by default)? Is a CSV enough, or do you want a printable results page?
10. Does the school have parental consent that covers a game site with first names, or should the game be nickname-only?
11. If the internet drops during a hosted event, should the elevator wait for the network, or allow "unverified" local runs that you can approve later?

### Sources

- Next.js 16.5 docs in `node_modules/next/dist/docs/`:
  - `app/getting-started/route-handlers.md`
  - `app/api-reference/file-conventions/route.md`
  - `app/getting-started/caching.md`
  - `app/api-reference/functions/connection.md`
  - `app/guides/server-actions.md`
  - `app/guides/streaming.md`
  - `app/guides/backend-for-frontend.md`
  - `app/guides/self-hosting.md`
  - `app/api-reference/cli/next.md`
  - `app/api-reference/file-conventions/instrumentation.md`
  - `app/api-reference/components/font.md`
  - `app/api-reference/config/next-config-js/serverExternalPackages.md`
- Vercel: [Hobby plan](https://vercel.com/docs/plans/hobby), [Terms §4](https://vercel.com/legal/terms), [Fair use](https://vercel.com/docs/limits/fair-use-guidelines), [Function regions](https://vercel.com/docs/functions/configuring-functions/region.md)
- [Neon pricing](https://neon.com/pricing) · [Turso pricing](https://turso.tech/pricing) · [Upstash Redis pricing](https://upstash.com/pricing/redis) · [Supabase pricing](https://supabase.com/pricing) · [Firebase pricing](https://firebase.google.com/pricing) · [Firebase Functions need Blaze](https://github.com/firebase/codelab-friendlychat-web/issues/603)
- [PartyKit hosted shutdown](https://blog.partykit.io/posts/hosted-platform-shutdown) · [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Hetzner pricing tracker](https://costgoat.com/pricing/hetzner)
- MDN: [XMLHttpRequest.open (sync allowed in workers)](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/open), [Secure-context features](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts/features_restricted_to_secure_contexts), [getRandomValues](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues), [SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer)
- [Windows hotspot 8-device limit](https://connectify.me/blog/virtual-router/windows-hotspot-device-limit/) · [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/569664/windows-mobile-hotspot)
- mDNS: [Wikipedia: Multicast DNS](https://en.wikipedia.org/wiki/Multicast_DNS), [Chromium issue on Android .local](https://issues.chromium.org/issues/41127207)
- `node:sqlite` status: [mongolite PR noting release-candidate status](https://github.com/semics-tech/mongolite/pull/127)
- Morocco Law 09-08: [Upsilon Consulting](https://www.upsilon-consulting.com/en/international-personal-data-transfer-morocco/), [DPO Consulting](https://www.dpo-consulting.com/blog/morocco-data-protection-law-09-08)
- [obscenity profanity filter](https://context7.com/jo3-l/obscenity)
