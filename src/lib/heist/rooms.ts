/*
 * The four rooms: front door, laser hall, elevator, ADAM's vault. What each one is called, the code its editor
 * starts with, and the dev demo's hints and example programs. The locks' numbers are in settings.ts, and the
 * program that opens a room in solution.ts.
 *
 * The code only uses what every student knows: lists, while + len + append, for over lists, enumerate, if.
 * No range, return, break, join, string indexing or membership "in".
 */
import type { DemoRoom } from "./protocol";

export interface BaseRoom extends Omit<DemoRoom, "brief" | "spec"> {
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

import lock

guess = ['A', '7', 'K', 'Q', '2', 'X']
result = lock.check(guess)
print(result)
`;

const FRONT = py`
import lock

code = []
while len(code) < lock.LENGTH:
    code.append('?')

i = 0
while i < lock.LENGTH:
    for letter in lock.ALPHABET:
        guess = []
        while len(guess) < lock.LENGTH:
            guess.append('?')
        guess[i] = letter
        result = lock.check(guess)
        if result[i]:
            code[i] = letter
    i = i + 1

lock.check(code)
print(code)
`;

const LASER_ROBOT = py`
import algobot
import lock

algobot.say('Lasers. Sure.')

code = []
while len(code) < lock.LENGTH:
    code.append('?')

for letter in lock.ALPHABET:
    guess = []
    while len(guess) < lock.LENGTH:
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
# The laser hall program: the same character everywhere, for every key in lock.ALPHABET.

import lock

code = []
while len(code) < lock.LENGTH:
    code.append('?')
for letter in lock.ALPHABET:
    guess = []
    while len(guess) < lock.LENGTH:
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
# The keypad changes its code every time you press Run,
# so you can't find it by hand. Your program must find it in one go.
# The lock is a list of 6 characters. lock.ALPHABET holds every one it can use.

import lock

guess = ['A', '7', 'K', 'Q', '2', 'X']
result = lock.check(guess)
print(result)

# Your turn: use loops to try every character everywhere in the list.
`,
    solutions: [
      { label: "Guess by hand", code: GUESS_BY_HAND },
    ],
    hints: [
      "Start with guess[0]: loop over lock.ALPHABET, put each character there, and print which one makes result[0] True.",
      "Keep your guess in a list so you can change one character: guess[i] = letter.",
      "Wrap it in a second loop (while i < lock.LENGTH:), save each right character in code[i], and check code at the end.",
    ],
  },
  {
    cam: 1,
    name: "Laser hall",
    file: "task2.py",
    starter: py`
# Task 2 - The laser hall
# 16 characters, 95 possible keys, and the alarm goes off after 120 tries.
# Your front door program would need well over 700 tries here. Find a smarter way.

import lock

code = []
while len(code) < lock.LENGTH:
    code.append('?')

# Your code here

lock.check(code)
print(code)
`,
    solutions: [
      { label: "Last room's program", code: FRONT },
      { label: "With robot", code: LASER_ROBOT },
    ],
    hints: [
      "One check tells you about all 16 characters. Your front door program only learns about one of them per check.",
      "What would lock.check('AAAAAAAAAAAAAAAA') tell you? Every A in the code lights up, all in one try.",
      "Loop over lock.ALPHABET; for each letter build a guess of 16 copies; then for i, right in enumerate(result): and save the letter where it is right.",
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

import lock

guess = []
while len(guess) < lock.ROWS:
    row = []
    while len(row) < lock.LENGTH:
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
      "Put the starter inside for letter in lock.ALPHABET: and append letter instead of '0'. That's 10 tries for the whole lock.",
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
# lock.ALPHABET has 95 characters. The alarm goes off after 32 tries.

import lock

code = []
while len(code) < lock.LENGTH:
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
      "You don't have to use lock.ALPHABET. Make your own text with only the characters you need, and loop over it.",
      "letters = 'abcdefghijklmnopqrstuvwxyz ' (with the space at the end). That's 27 tries, plus one to check the code.",
    ],
  },
];
