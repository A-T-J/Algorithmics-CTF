# AlgoBot: how he works

How AlgoBot behaves in the game today (27 December 2026). If you change a rule in the code, change it here too.

There is **one AlgoBot for the whole team**. Players control him with Python, from the PC in the office. He walks through the same rooms the players can walk into.

A normal program:

```python
import algobot
import lock

algobot.disconnect_from_lock()     # let go of the lock he is at
algobot.goto("room2")              # walk to the next room
algobot.connect_to_lock()          # connect to the lock there
lock.check(["A", "A", "A", "A", "A", "A"])
```

## The rules

1. **He has to be in the room.** `lock.check()` only works when he is in the room of that program. (Every room has its own program, like `task2.py`.)
2. **He has to be connected.** `lock.check()` only works after `algobot.connect_to_lock()`.
3. **Connected, he can't leave.** `goto()` to another room, `walk()` and turning give an error until somebody runs `algobot.disconnect_from_lock()`. Dancing, waving, talking and so on still work.
4. **He stays connected** when the program ends, when the lock opens, and after a page reload. Only the alarm lets go of him (rule 6).
5. **He never goes to the next room by himself.** When a lock opens, somebody disconnects him and sends him on.
6. **The alarm sends everybody back to room 1.** It goes off when somebody, by program or by hand, tries a lock more often than it allows. Every lock of the team shuts, AlgoBot is at the lock of room 1 at once, not connected, and so is every player who was behind a lock. The team keeps its points, and gets none for opening the same lock again.

Breaking rule 1, 2 or 3 stops the program with a message that says which line to add. It never costs a try.

| | Connected | Not connected |
|---|---|---|
| `lock.check()` | works | error |
| `goto()` to another room, `walk()`, `turn_left()`, `turn_right()` | error | works |
| `dance()`, `wave()`, `say()`, `face()` and the other fun ones | works | works |
| A player trying the lock by hand | works | works |
| The keypad in the room | says ALGOBOT, amber light | empty, red light |

Once a lock is open, its light is green in both cases.

## His functions

None of them returns anything. In the game, `help(algobot)` prints this list and F2 shows it.

| Function | What he does |
|---|---|
| `algobot.goto("room2")` | Walks to a room whose way is open, forwards or backwards. `"Room 2"` works too. He can't go back to the office. |
| `algobot.connect_to_lock()` | Walks to the keypad, presses 3 keys and nods. |
| `algobot.disconnect_from_lock()` | Presses 1 key, and he is free. Works from any room's program. |
| `algobot.walk(3)` | 3 steps of half a metre, from -20 to 20. A negative number walks backwards. He stops at the walls. |
| `algobot.turn_left()`, `algobot.turn_right()` | A quarter turn. |
| `algobot.say("Hi!")` | A speech bubble, and a line in the output. 120 characters at most. |
| `algobot.face("sad")` | `"normal"`, `"angry"`, `"sad"` or `"surprised"`. |
| `wave` `dance` `jump` `yes` `no` `thumbs_up` `punch` `sit` `fall` | Just for fun. They never open a lock or cost a try. |

- `connect_to_lock()`, `disconnect_from_lock()` and `goto()` do nothing if there is nothing to do. So the same program can run twice without an error.
- A room opens for `goto()` when the lock before it is open. A program that opens a lock can go on to the next room straight away, after disconnecting him.
- `"room2"` is the second room the team plays. If the host left a room out, that is not always the second room on the map.
- What the screen shows is a separate module: `camera.show("room1")` or `camera.show("all")`.

He types every `lock.check()` himself, and reacts by himself too: a nod for a new best try, a thumbs up when the lock opens. At the alarm he shakes his head and sits down, and then he is back in room 1. He looks sad when the program has an error.

## What happens when

| Situation | Result |
|---|---|
| **The first program** | He is switched off in the office. The first program wakes him up, and `goto("room1")` sends him to the rooms. That program can also connect him, but it has no lock to check. |
| **The program ends** | He stays where he is, connected or not. |
| **Run is pressed again during the playback** | The rest of the old playback is dropped. If he was walking to a room, he is there at once. A lock the old program opened stays open. |
| **Esc skips the playback** | Everything left is shown at once, but he still walks, connects and disconnects. |
| **A teammate disconnects him while your program is trying codes** | Your program breaks, the lock stays shut, and the output says `Your program stopped: sara disconnected AlgoBot from the lock.` |
| **A teammate disconnects him at another moment** | Your program goes on. The output only says who did it. |
| **A player comes to the keypad** | He steps aside, and comes back when they leave. He stays connected. |
| **A player opens the lock by hand** | It counts. The door is open for everybody, and for him. |
| **The alarm goes off** | See rule 6. The programs of teammates break: `Your program stopped: sara set off the alarm.` Players in the office or in room 1 stay where they are. |
| **The alarm goes off while he is connected in room 1** | He stays there, connected, and programs that try that lock go on. Any open lock shuts. If none was open, nothing happens to the team. |
| **Run is pressed again before the playback gets to the alarm** | It goes off all the same. |
| **The page is reloaded** | He is at the lock of the same room, connected or not as before. |
| **A new game starts on /crew** | Everything about him is forgotten. |

## How a run is played

Python runs the whole program at once, in a moment. After that, AlgoBot plays it back so that it can be watched:

- Tries 1 to 3 play at normal speed, 4 to 10 at 3x. The rest is sped up to take about 8 seconds.
- When it goes very fast (8x and more) he stops typing every guess. The lock on the screen still shows them.
- The try that opens the lock, the alarm, `goto`, `connect` and `disconnect` always play at normal speed and are never left out.
- The first 12 other moves (dancing, walking, talking) always play. Later ones are left out while the playback is fast, but what he says is still printed.

**What counts is the playback.** The team's state (his room, connected or not) changes when he really gets there on the screen, not when Python runs the line.

Limits for one program: 200 moves, 200 orders (`goto`, connect, disconnect), 20,000 tries and 15 seconds of Python. Moves and orders over the limit are ignored; the other two stop the program.

## Where it is in the code

| File | What it does |
|---|---|
| [prelude.ts](../src/lib/heist/prelude.ts) | The Python side: his functions, the rules above, every error message, `help()` |
| [protocol.ts](../src/lib/heist/protocol.ts) | The types everybody shares: what a program knows when it starts, and his commands |
| [director.ts](../src/lib/heist/director.ts) | The playback: speeds, skipping, what is left out |
| [robot.ts](../src/lib/game/robot.ts) | His body: walking, typing, gestures, stepping aside |
| [heist.ts](../src/lib/game/heist.ts) | What the team shares, as this browser knows it: open locks, his room, connected or not |
| [map.ts](../src/lib/game/map.ts) | Where the rooms and keypads are, and the ways he walks |
| [useRun.ts](../src/components/game/useRun.ts) | One press of Run, and what a teammate's disconnect prints |
| [hints.ts](../src/lib/heist/hints.ts), [modules.ts](../src/lib/heist/modules.ts) | The hints under an error; the F2 list and the completion in the editor |
| [rooms.ts](../src/lib/heist/rooms.ts), [settings.ts](../src/lib/heist/settings.ts), [solution.ts](../src/lib/heist/solution.ts) | The starter programs and solutions |
| [story.ts](../src/lib/prologue/story.ts), [StartDesk.tsx](../src/components/play/StartDesk.tsx) | Him in the office, and the first program |

**A new function** needs four files: `protocol.ts` (the command), `prelude.ts` (the Python and its `help()`), `robot.ts` (what his body does) and `modules.ts` (the F2 list). For a move he should also do in the office, before he leaves for the rooms, add it to `story.ts`. If it moves him from room to room, or decides whether he can try the lock, also add it to `ORDERS` in `director.ts`, so that it is never skipped.

**The preview on /host and the page /dev/heist** have an AlgoBot of their own. He is already in the room, and every run starts not connected.

**To play the teammate** while developing, open the browser's console on /play while a program is trying codes:

```js
__heist.connect(false, "sara")
__heist.alarm("sara")               // in open practice
```

## In a team event

The server decides (Supabase): the rooms, the codes, which doors are open, where AlgoBot is, the clock and the points.

- **Everything he does with his body waits in line:** `goto`, connecting, disconnecting, walking, dancing. The output says `AlgoBot is busy. You are after omar.` A turn ends when the program is over, or as soon as he is connected if the program doesn't send him away again.
- **Connected, nobody waits.** A program without `goto` or `disconnect_from_lock` runs at once, each with its own code.
- **He does the same on every screen.** If he left while somebody was still in the office or watching the film, their PC goes over to the rooms too.
- **A door opens for the whole team**, by program or by hand. Only the first one gets the points.
- **The alarm is the whole team's too.** The browser tells the server that a run set it off (`finish_run`), and the server shuts the doors and tells everyone (`set_off_alarm` in 3___teams_table.sql).
- **Teammates see each other walk**, with their names. At their PC they sit at a desk near yours.
- **Messages are limited.** A browser sends the way it walked every 0.4 to 5 seconds, depending on how many play, so that a whole class stays under the 100 messages a second of Supabase's free plan (`WALKING` in session.ts).
- **If the school blocks live messages**, doors and AlgoBot still arrive every 20 seconds, but teammates are not seen walking.

| File | What it does |
|---|---|
| [session.ts](../src/lib/team/session.ts) | One player's side of an event: news from the server, the line, runs and results |
| [mates.ts](../src/lib/team/mates.ts) | Teammates walking around |
| [api.ts](../src/lib/api.ts) | Every call to the server |
| [8___robots_table.sql](../supabase/migrations/8___robots_table.sql), [9___turns_table.sql](../supabase/migrations/9___turns_table.sql) | Where he is, and the line |

Without an event code (open practice) there is no server and no team: everything stays in the browser.

## Not built yet

- **A speed key on /play.** Only /dev/heist has one (F4). In an event, F4 shows the scores.
- **Teammates' own programs on screen**, quick messages and the other ideas in [multiplayer-plan.md](multiplayer-plan.md).
