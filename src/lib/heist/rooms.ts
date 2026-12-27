/*
 * The four rooms: front door, laser hall, elevator, ADAM's vault. What each one is called, the code its editor
 * starts with, and the dev demo's hints and example programs. The locks' numbers are in settings.ts, and the
 * program that opens a room in solution.ts.
 *
 * The code only uses what every student knows: lists, while + len + append, for over lists, enumerate, if.
 * No range, return, break, join, string indexing or membership "in".
 */
import type { DemoRoom } from "./protocol";

export interface BaseRoom extends Omit<DemoRoom, "brief" | "byHand" | "spec"> {
  /** the student's file */
  file: string;
}

/** Python source. String.raw keeps backslashes as typed; the first newline is dropped. */
function py(strings: TemplateStringsArray, ...values: unknown[]): string {
  return String.raw(strings, ...values).replace(/^\n/, "");
}

/* ---------- example programs ---------- */

const GUESS_BY_HAND = py`
# One guess, typed by hand. The code changes on every Run,
# so this almost never opens the door.

import algobot
import lock

algobot.connect_to_lock()
guess = ['A', '7', 'K', 'Q', '2', 'X']
result = lock.check(guess)
print(result)
`;

const FRONT = py`
# The front door program. It finds every character,
# but nothing stays lit here.

import algobot
import lock

algobot.connect_to_lock()
for letter in lock.possible_characters:
    lock.check([letter, letter, letter, letter, letter, letter])
`;

const LASER_ROBOT = py`
import algobot
import lock

algobot.say('Lasers. Sure.')
algobot.connect_to_lock()

code = []
while len(code) < lock.length:
    code.append('?')

for letter in lock.possible_characters:
    guess = []
    while len(guess) < lock.length:
        guess.append(letter)
    result = lock.check(guess)
    for i, right in enumerate(result):
        if right:
            code[i] = letter

algobot.face('surprised')
lock.check(code)
algobot.dance()
algobot.say('Nobody saw that.')
`;

const LASER = py`
# The laser hall program: the same character everywhere,
# for every key in lock.possible_characters.

import algobot
import lock

algobot.connect_to_lock()

code = []
while len(code) < lock.length:
    code.append('?')
for letter in lock.possible_characters:
    guess = []
    while len(guess) < lock.length:
        guess.append(letter)
    result = lock.check(guess)
    for i, right in enumerate(result):
        if right:
            code[i] = letter
lock.check(code)
`;

/* ---------- the rooms ---------- */

/** The starters and hints state the default numbers (settings.ts): change them together. */
export const ROOMS: readonly BaseRoom[] = [
  {
    cam: 0,
    name: "Front door",
    file: "task1.py",
    starter: py`
# Task 1 - The front door
# By hand, this lock takes ages. AlgoBot is much faster.
# He gets a new code every time you press Run.
# Any A in the code lights up and stays lit.
# When all 6 are lit, the door opens.

import algobot
import lock

algobot.connect_to_lock()
lock.check(['A', 'A', 'A', 'A', 'A', 'A'])

# Your turn: try every character, not only A.
# They are all in lock.possible_characters.
`,
    solutions: [
      { label: "Guess by hand", code: GUESS_BY_HAND },
    ],
    hints: [
      "Add a second line that checks 'B' everywhere, then press Run. What was right stays lit, so every line gets you closer.",
      "Nobody wants to write 36 of those lines. A for loop can go through lock.possible_characters for you.",
      "Start with for letter in lock.possible_characters: and put your lock.check line inside it, with letter instead of 'A' (no quotes).",
    ],
  },
  {
    cam: 1,
    name: "Laser hall",
    file: "task2.py",
    starter: py`
# Task 2 - The laser hall
# Like the front door, but here the lights go out again.
# Your program has to remember the right letters.
# The alarm goes off after 50 tries.

import algobot
import lock

algobot.connect_to_lock()
code = ['?', '?', '?', '?', '?', '?']

for letter in lock.possible_characters:
    result = lock.check([letter, letter, letter, letter, letter, letter])
    # If result[0] is True, save the letter in code[0].

lock.check(code)
print(code)
`,
    solutions: [
      { label: "Last room's program", code: FRONT },
      { label: "With robot", code: LASER_ROBOT },
    ],
    hints: [
      "result is a list with True where the letter is right, and result[0] is the first one. Inside the loop, write if result[0]: and under it code[0] = letter.",
      "Press Run: the first character of code is right now. The same two lines work for 1, 2, 3, 4 and 5.",
      "Or do all six at once: for i, right in enumerate(result): then if right: then code[i] = letter.",
    ],
  },
  {
    cam: 2,
    name: "Elevator",
    file: "task3.py",
    starter: py`
# Task 3 - The elevator
# This lock has 10 rows of 6 digits, so it is a list of lists:
# [[...], [...], ...] with one list for every row.
# It calls security after 15 tries.

import algobot
import lock

algobot.connect_to_lock()

guess = []
while len(guess) < lock.number_of_rows:
    row = []
    while len(row) < lock.length:
        row.append('0')
    guess.append(row)

result = lock.check(guess)
print(result[0])        # the first row: True where the 0 is right

# Your turn: open every row.
`,
    solutions: [
      { label: "Last room's program", code: LASER },
    ],
    hints: [
      "It is your laser hall lock, 10 times under each other. The starter already checks a 0 everywhere, in one try.",
      "Put the starter inside for letter in lock.possible_characters: and append letter instead of '0'. That's 10 tries for the whole lock.",
      "result is a list of lists too: for r, row in enumerate(result): then inside it for i, right in enumerate(row): and save the letter in code[r][i].",
    ],
  },
  {
    cam: 3,
    name: "ADAM's vault",
    file: "task4.py",
    starter: py`
# Task 4 - ADAM's vault
# The code is a message ADAM wrote, 34 characters long.
# ADAM only types small letters and spaces.
# lock.possible_characters has 95 characters.
# The alarm goes off after 32 tries.

import algobot
import lock

algobot.connect_to_lock()

code = []
while len(code) < lock.length:
    code.append('?')

# Your code here

lock.check(code)
print(code)
`,
    solutions: [
      { label: "The laser hall's program", code: LASER },
    ],
    hints: [
      "Read the brief again. Which of the 95 characters can be in ADAM's message?",
      "You don't have to use lock.possible_characters. Make your own text with only the characters you need, and loop over it.",
      "letters = 'abcdefghijklmnopqrstuvwxyz ' (with the space at the end). That's 27 tries, plus one to check the code.",
    ],
  },
];
