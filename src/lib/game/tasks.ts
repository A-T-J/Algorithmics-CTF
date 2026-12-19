/*
 * The four locks between AlgoBot and ADAM. One mechanic everywhere: the lock says which
 * places of a guess are right. What changes per task is the constraint that forces a better
 * algorithm. Lengths and limits are placeholders until the real difficulty is set.
 */

export type Limit = { kind: "tries"; max: number } | { kind: "time"; seconds: number };

export interface Task {
  room: string;
  file: string;
  brief: string;
  /** characters in the code */
  length: number;
  /** several locks in a row (the elevator has one per floor) */
  locks?: number;
  limit?: Limit;
  starter: string;
}

export const TASKS: Task[] = [
  {
    room: "Front door",
    file: "task1.py",
    brief: "The keypad tells you which places are right. Find the 6-character code.",
    length: 6,
    starter: `# Task 1 - The front door
# The keypad tells you which places are right.

guess = "A7#Q2!"
result = vault.check(guess)
print(result)

# Your turn: use a loop to try every character.
`,
  },
  {
    room: "Laser hall",
    file: "task2.py",
    brief: "Lasers block the hall. The panel has 16 places, and the alarm goes off after 120 tries.",
    length: 16,
    limit: { kind: "tries", max: 120 },
    starter: `# Task 2 - The laser panel
# 16 places. The alarm goes off after 120 tries.

code = ["?"] * vault.LENGTH

# Your code here

print("".join(code))
`,
  },
  {
    room: "Elevator",
    file: "task3.py",
    brief: "10 floors, and each floor has its own lock. You have 60 seconds.",
    length: 6,
    locks: 10,
    limit: { kind: "time", seconds: 60 },
    starter: `# Task 3 - The elevator
# 10 floors. Each floor has its own lock.
# You have 60 seconds.

def crack(lock):
    # find the code for one lock
    return code

for lock in vault.LOCKS:
    lock.open(crack(lock))
`,
  },
  {
    room: "Safe",
    file: "task4.py",
    brief: "The safe code is an English sentence of 40 places. The alarm goes off after 30 tries.",
    length: 40,
    limit: { kind: "tries", max: 30 },
    starter: `# Task 4 - The safe
# The code is an English sentence. 40 places.
# The alarm goes off after 30 tries.

code = ["?"] * vault.LENGTH

# Your code here
`,
  },
];

/** What the lock shows: the last guess and which of its places were right. */
export interface LockState {
  guess: string;
  right: boolean[];
  tries: number;
  /** which lock of a multi-lock task, from 1 */
  lock: number;
}

export const emptyLock = (): LockState => ({ guess: "", right: [], tries: 0, lock: 1 });
