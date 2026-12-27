# Multiplayer: the plan

Written on 24 December 2026.

> **Built on 27 December 2026, differently:** the shared doors, one AlgoBot, the waiting line, the clock, the scores and teammates
> walking around. How it works is in [algobot.md](algobot.md). There is no Cloudflare relay: Supabase carries the messages,
> with a limit. Teams have up to 6 players. What is still only a plan: sections "Your cubicle" and "Reasons to get up".

> **Changed on 27 December 2026.** The rooms are now real places behind the office, on one map: you can walk into them and
> try the locks by hand (`src/lib/game/map.ts`). So some of this plan is out of date:
>
> - There is **one AlgoBot for the whole team**, not one on each laptop. `algobot.connect_to_lock()` connects him to the
>   lock of the room he is in, and he stays connected, also after the program ends, until somebody's program says
>   `algobot.disconnect_from_lock()`.
>   - **Connected:** everybody tries their own guesses at the same time, each against their own code. Nobody waits.
>   - **Not connected:** what he does with his body (walking, `goto`) is shared, so a second player waits in line for it.
>   - If a teammate disconnects him while your program is still trying codes, your program breaks and prints their name.
>     The page already does this (`disconnected` in `src/components/game/useRun.ts`); the message from the teammate's laptop
>     has to call `heist.connect(false, name)`. The waiting line is not built yet.
> - He doesn't walk on by himself when a door opens. Somebody disconnects him and sends him: `algobot.goto("room2")`.
> - The elevator ride is a short scene that each player sees alone.
> - "What the rooms need" in section 2 is done. There is no second 3D view for the cameras any more.
> - What a team shares (open locks, AlgoBot's room, whether he is connected) is in one place: `src/lib/game/heist.ts`.

A team of up to 4 shares one office and one heist. You see your teammates walk, sit and stand up. There is one AlgoBot: everybody watches him on their own screen, and when one of you opens a door, he goes through it on every screen.

## Decided

1. Each player has their own cubicle.
2. Students get reasons to leave their PC and walk around.
3. You only see your own team, never the whole class.
4. Every screen shows one robot. When one player opens the door, it opens on every teammate's screen and the robot walks in. It looks like the same robot; really each laptop plays its own.

Everything else here is a proposal. The choices that are yours are under [Questions](#questions).

---

## 1. The office

### Your cubicle

The front row has exactly 4 cubicles, and a team has at most 4 players, so the team sits side by side:

| Seat | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| Cubicle | the current one | next to it | across the aisle | the far one |
| x (metres) | 0 | 1.66 | -3.2 | -4.86 |

All four have open floor behind them, so the camera moves for sitting down work the same at every seat. Only x changes.

**The catch:** the office is built in the background while the student is still on the home page, before we know their team. So your desk must be able to move after the office is built:

- Your things (monitor, keyboard, mug, poster, chair) become one group that is placed at your seat.
- The other three seats show a simpler desk, which is hidden at your own seat.
- All four chairs are left in the same position, so the "what can I bump into" map is right for every seat.
- The code that assumes your screen is at x = 0 reads it from the seat instead (`world.ts`, `sitting.ts`, `engine.ts`, `explore.ts`).

### Your teammates

`player.ts` does two jobs today: the body (model, animations) and the driving (keys, collisions, camera). They get split, so teammates can reuse the body:

| File | What it does |
|---|---|
| `office/character.ts` (new) | a character: loads it, picks idle or walk from its speed, plays sit and stand |
| `office/player.ts` | you: keys, collisions, camera |
| `office/mates.ts` (new) | up to 3 teammates, moved by the messages that arrive, with a name over each head |

Teammates walk through each other. Pushing people around would cause more trouble than fun.

### Reasons to get up

| Idea | How it works |
|---|---|
| **Waiting room** | Until you press Start, the PCs say "waiting for the teacher". The team meets in the office. |
| **Visit a desk** | Press E at a teammate's PC to read their last program (read only). |
| **Desks show progress** | A teammate's monitor is dark when they are away, green when they work, and flashes when they open a room. |
| **Quick messages** | Keys 1-4: wave, "need help", "look at this", "yes". No free chat. |
| **Finale** | After room 4, the vault scene starts once the whole team is standing. |

The office is not drawn while you sit at your PC, so teammates cost nothing while students write code.

---

## 2. The robot and the doors

### In a room

Nothing changes on the cameras: one robot, one keypad. Each student runs their own program against their own codes, and their robot types their own guesses. The laptops only share one thing: **this door is open**.

So no robot movements are sent between laptops, and four players cost no more to draw than one.

### Going through a door

1. Omar's program opens the last lock. The server checks it, as already planned.
2. On Omar's screen, his robot finishes typing and the door opens.
3. His teammates read **"omar opened the front door"**, and the door opens on their screens too.
4. On every screen, the robot walks through the door.
5. The camera cuts to the next room and he walks in.

Rules for the awkward cases:

| Case | What happens |
|---|---|
| Omar's robot is still typing when the server says "open" | The others wait for his door to open on screen, but 30 seconds at most. Otherwise their door would open before his. |
| Your own program is running | It finishes first. Then the door opens and your robot goes in. |
| Two players open it at the same moment | The first one gets the points. That is how the database already works. |
| You refresh, or join late | You start in the team's current room, with no walk. |
| You are walking in the office | You see it on your monitor when you sit down. |
| Solo event | The same, without the message. |

### What the rooms need

Behind every door there is only a flat picture today, so the robot has nowhere to go.

| Room | To build |
|---|---|
| Front door | a short dark corridor behind the glass doors |
| Laser hall | the door behind the lasers never opens: make it slide, and add a corridor. The robot walks around the laser post. |
| Elevator | a real cabin. The doors close behind him. |
| Safe | the round opening starts 33 cm above the floor, so he jumps in (the animation exists) |

---

## 3. How laptops talk to each other

| What | Travels through | Why |
|---|---|---|
| Teams, seats, characters, opened rooms, points | **Supabase** | It must be right, and nobody should be able to fake it. |
| Walking, sitting, waving, "my door is opening now" | **a small relay on Cloudflare** | It must be fast. Losing a message doesn't matter. |

A door only opens when **Supabase** says so. The relay's message only picks the right moment to show it.

If the relay is blocked or down, you don't see teammates move, but doors, points and the scoreboard still work.

**Why not Supabase for walking too?** Its free plan allows 100 messages a second for the whole project, and each receiver counts. One team of 4 walking uses about 160. Going over the limit disconnects people, scoreboard included.

**Is Cloudflare's free plan enough?** Yes. It allows 100,000 requests a day, and 20 messages count as one. 28 students walking non-stop for an hour would use about 50,000.

### The messages

```ts
interface Pose {
  t: number;                        // when, on the sender's clock (ms)
  x: number; z: number;             // where on the floor
  face: number;                     // which way they look
  act: "walk" | "sit" | "stand";    // what the body is doing
  chair: number;                    // how far their chair has turned
}

type TeamMessage =
  | { k: "pose"; pose: Pose }                                // 10 a second while moving, none when still
  | { k: "say"; what: "wave" | "help" | "look" | "yes" }
  | { k: "door"; room: number };                             // my door is opening on screen now
```

- Teammates are drawn about 0.15 s late, gliding between the last two positions, so uneven Wi-Fi doesn't look jumpy.
- If someone jumps more than 2 m, they are placed there directly.
- When somebody connects, the others send their pose once. This must work while they sit at the PC too.
- The relay adds the sender's seat to each message, so nobody can pretend to be a teammate.

All of this sits behind one small file, `src/lib/team/link.ts`. In the first test it connects two browser windows on one laptop. Later it connects to the relay, and the rest of the game doesn't notice.

### Changes in Supabase

| Where | Change |
|---|---|
| `players` | a `seat` (0-3), given by `join_event`: the lowest free one. It stays yours if someone leaves. |
| `players` | tell the team when someone picks a character. Today only joining and leaving are announced. |
| `event_state` | add `mates`: name, character and seat of your own team |
| `event_state` | say who opened each room, for "omar opened the front door" |
| `player_programs` | let teammates read it too (question 2) |
| new `team_ticket` | a signed pass that lets you into your team's relay, and no other |

---

## 4. Build order

Each step can be tried before the next one starts.

### Step 1. Two windows, one office

No server needed. Open `/play?seat=0` and `/play?seat=1` side by side (development only).

- [ ] Split `player.ts` into body and driving. The game must look exactly the same afterwards.
- [ ] Your desk can stand at any of the 4 seats
- [ ] `link.ts` between two windows
- [ ] Teammates walk, sit, stand up and leave, with their name over their head
- [ ] `/play?mates=3`: three pretend teammates in one window, to measure speed

**Done when** both windows show each other correctly, and `?mates=3` runs smoothly on a real school laptop (plugged in, no other game tabs open). If it is too slow, stop here and make the characters lighter first.

### Step 2. The door opens for everyone

- [ ] Something behind each door, and a path through it
- [ ] The robot walks through, and into the next room
- [ ] A door opened in one window opens in the other

**Done when** a solve in one window sends the robot through the door in both.

### Step 3. Real teams

- [ ] Join, crew, host and game screens use `src/lib/api.ts`. No screen does yet.
- [x] The Python runner works on the real game page
- [ ] The Supabase changes from section 3
- [ ] Doors open because of a real solve

**Done when** two laptops join the same team, and a solve on one opens the door on both.

### Step 4. The relay

- [ ] The Cloudflare relay: one small room per team
- [ ] `link.ts` connects to it, and reconnects by itself
- [ ] Test it on the school's Wi-Fi

**Done when** two laptops at school see each other walk, and the game still works with the relay switched off.

### Step 5. Reasons to get up

- [ ] Waiting room, desk monitors, quick messages
- [ ] Visit a desk
- [ ] Finale with the whole team

---

## Questions

1. **A student is still working on task 1 when a teammate opens the door. What happens to their page?**
   The plan says it moves to task 2 with the robot. Their code is saved, and they can go back to task 1 and finish it, for no points. The other option is that the door opens, but the robot and the page wait until they press a key. The risk either way: one strong student can pull the whole team through without the others learning the task.
2. **May teammates read each other's code?** The plan says yes, read only, because it is good teamwork. They could still type it over by hand.
3. **Is a free Cloudflare account OK?** It is only needed at step 4.

## Not in this plan

Voice, free chat, seeing other teams, pushing each other, and two students typing in the same file.
