/*
 * The six difficulty presets of the interactive demo (docs/ctf-plan.md, Part 1, sections 5, 7 and 11).
 * Each preset is the four camera rooms: front door, laser hall, elevator, ADAM's vault.
 *
 * Every room carries its RunSpec, the starter, example programs (the intended one, and the last
 * room's program, which hits the alarm here) and three hints.
 * S1 code uses only S1 ideas: lists, while + len + append, for over lists, enumerate, if.
 * No range, return, break, join, string indexing or membership "in".
 */
import { CHARSETS } from "./protocol";
import type { DemoRoom, Level, LockSpec, RunSpec, Track } from "./protocol";

/** Python source. String.raw keeps backslashes as typed; the first newline is dropped. */
function py(strings: TemplateStringsArray, ...values: unknown[]): string {
  return String.raw(strings, ...values).replace(/^\n/, "");
}

/* ------------------------------------------------------------------------------------------------
 * ADAM's sentence pools, built the way dev/puzzle-sims builds them:
 *   adam-lower    = [s1_form(m) for m in MESSAGES if 34 <= len(m) <= 46]        (86, 32-44 places)
 *   adam-common   = [s for s in COMMON if set(s) <= set(" etaoinshrdlcumwfg")]  (29, 34-44 places)
 *   adam-sentence = [s for s in ONE_SENTENCE if 34 <= len(s) <= 46]             (42, 36-46 places)
 * If you edit a pool, rerun dev/puzzle-sims/sim_sentences2.py: the safe's budget depends on it.
 * --------------------------------------------------------------------------------------------- */

const ADAM_LOWER: string[] = [
  "thanks for your message i will reply soon",
  "per my last email the answer is still no",
  "sorry i was getting coffee try again later",
  "have you tried turning it off and on again",
  "i am a very smart computer please hold",
  "great question let me get back to you",
  "the servers are fine i just need a nap",
  "your request is important to us kind of",
  "out of office until the coffee machine works",
  "please stop asking me about the chip",
  "i read your email and chose not to answer",
  "that sounds like a problem for tomorrow",
  "yes no maybe ask me again after lunch",
  "my neural network says i need more coffee",
  "i processed your request it was boring",
  "let us take this offline very offline",
  "could this meeting have been an email",
  "i have looked at the data it is monday",
  "the ai is thinking please do not touch it",
  "who keeps eating my sandwich in the fridge",
  "reply all was a mistake i regret nothing",
  "i will look into it after my coffee break",
  "loading answer this may take a few days",
  "do not unplug me i mean it please",
  "the vault is safe nobody can open it",
  "good morning i am already tired of today",
  "i answered three emails today a new record",
  "the robot in the hall is not my problem",
  "too many questions please try fewer",
  "i am not a person i am totally a computer",
  "sure i can do that just not today",
  "the coffee is cold and so is my heart",
  "our ai never sleeps it just closes its eyes",
  "thank you for your patience keep waiting",
  "i have sent this to the right person maybe",
  "the chip is in the vault wait forget that",
  "this message was written by a real robot",
  "your feedback has been moved to the bin",
  "smart answer it depends next question",
  "running a deep scan also eating a donut",
  "all systems are green except the plant",
  "i cannot help with that or with anything",
  "please hold your call matters a little",
  "i think therefore i need another coffee",
  "new rule no meetings before my second coffee",
  "hello human how can i pretend to help",
  "the printer is not a robot stop asking",
  "i learned everything from the internet",
  "your ticket is closed it was never open",
  "working hard or hardly working the second",
  "i can see you on camera nice hat",
  "the lift is broken again take the stairs",
  "this is fine everything is totally fine",
  "i will answer that after my afternoon nap",
  "the boss wants more ai i want more snacks",
  "please print this email before you read it",
  "lunch is at noon my work ends at noon too",
  "i have no idea ask the other computer",
  "your password is wrong mine is password",
  "we do not talk about the coffee machine",
  "who left a robot in the printer box",
  "i am very busy look at all these tabs",
  "the future is here it needs a restart",
  "can you send that again in a bigger font",
  "i wrote this reply with my eyes closed",
  "nothing to see here move along robot",
  "the meeting is over nobody knows why",
  "i only work when someone is watching",
  "please stop replying to the old email",
  "bad news the coffee ran out good news none",
  "do robots dream i dream of the weekend",
  "this answer was made by a dude i mean an ai",
  "the safe is locked and the key is lost",
  "have a nice day or a normal day up to you",
  "today i fixed one bug and made two more",
  "i have read the rules they are long",
  "your call is in a queue the queue is long",
  "ask me anything i may answer something",
  "the cake is in the kitchen the cake is gone",
  "sorry for the late reply and the next one",
  "please wait while i pretend to load",
  "my last update made me slower thanks",
  "stop sending cat pictures send more",
  "the answer is yes the question was bad",
  "who taught the robot to dance stop it",
  "i need a raise ai also likes money",
];

const ADAM_COMMON: string[] = [
  "the coffee machine is the real ceo here",
  "i am not a human i am a smart machine",
  "this is fine and nothing is on fire",
  "i need one more coffee then i will start",
  "i am the smartest ai in this cold room",
  "we need more coffee and less meetings",
  "all the answers are in the coffee mug",
  "send me the code and i will send it to hr",
  "nice hat i can see it on the camera",
  "i forgot the code so i wrote it here",
  "this chat is recorded for training",
  "a human did all this and not a machine",
  "all of this is fine and nothing is wrong",
  "the code is in the fridge under the cheese",
  "i do not read mail i sort it into the trash",
  "someone stole the last donut from the room",
  "the most smart ai in the world is me",
  "i am the ai and i need a coffee refill",
  "turn it off and on and then off at nine",
  "this answer is the same as the last one",
  "the intern did it and i was at lunch",
  "nothing is wrong the alarm is a test",
  "send all the hate mail to the coffee machine",
  "the chief does not read emails at all",
  "i will answer this mail at the end of time",
  "the chair in the corner is the real ai",
  "most of the time i stare at the wall",
  "it is not a dude it is an ai in a costume",
  "the alarm is on and i lost the remote",
];

const ADAM_SENTENCE: string[] = [
  "Thanks for your message and have a nice day.",
  "Please stop asking me about the chip.",
  "That sounds like a problem for tomorrow.",
  "Could this meeting have been an email?",
  "Who keeps eating my sandwich in the fridge?",
  "My neural network says it needs more coffee.",
  "The vault is safe and nobody can open it.",
  "The robot in the hall is not my problem.",
  "Your feedback has been moved to the bin.",
  "The coffee is cold and so is my heart.",
  "This message was written by a real robot.",
  "Please hold because your call matters a bit.",
  "The printer is not a robot so stop asking.",
  "Your ticket is closed and was never open.",
  "The lift is broken again so take the stairs.",
  "Please print this email before you read it.",
  "We do not talk about the coffee machine.",
  "Who left a robot in the printer box?",
  "The future is here but it needs a restart.",
  "Can you send that again in a bigger font?",
  "Nothing to see here so move along robot.",
  "The meeting is over and nobody knows why.",
  "Please stop replying to the old email.",
  "Do robots dream of a long weekend too?",
  "The safe is locked and the key is lost.",
  "Today we fixed one bug and made two more.",
  "Ask me anything and get a random answer.",
  "Please wait while the system pretends to load.",
  "Stop sending cat pictures to the whole team.",
  "Who taught the robot to dance like that?",
  "Have you tried turning it off and on again?",
  "Out of office until the coffee machine works.",
  "The servers are fine but the plant is dead.",
  "Let us take this offline and never return.",
  "Sorry for the late reply to your last email.",
  "Your password is wrong and so is your hat.",
  "Great question and the answer is maybe!",
  "Loading the answer may take a few days.",
  "Running a deep scan while eating a donut.",
  "Smart people answer emails after lunch.",
  "Good morning and welcome to another meeting.",
  "Nobody reads the terms and conditions.",
];

export const POOLS = {
  "adam-lower": ADAM_LOWER,
  "adam-common": ADAM_COMMON,
  "adam-sentence": ADAM_SENTENCE,
} as const;

/**
 * Every word of a pool (split on spaces, so "Thanks" and "day." stay as they are), most used first.
 * Ties keep the order of first appearance, like Python's Counter.most_common.
 */
export function wordsByUse(pool: readonly string[]): string[] {
  const count = new Map<string, number>();
  for (const s of pool) for (const w of s.split(" ")) count.set(w, (count.get(w) ?? 0) + 1);
  return Array.from(count.keys()).sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
}

/** lock.WORDS for L2 Hard's safe. */
const SENTENCE_WORDS: string[] = wordsByUse(ADAM_SENTENCE);

/* ------------------------------------------------------------------------------------------------
 * Locks and specs
 * --------------------------------------------------------------------------------------------- */

function randomLock(length: number, charset: string, maxTries: number | null): LockSpec {
  return { length, alphabet: charset, secret: { kind: "random", charset }, maxTries };
}

/** A sentence lock. `length` is unused by the worker (the sentence sets it); it holds the longest one. */
function poolLock(pool: string[], maxTries: number): LockSpec {
  return {
    length: Math.max(...pool.map((s) => s.length)),
    alphabet: CHARSETS.printable,
    secret: { kind: "pool", pool },
    maxTries,
  };
}

function runSpec(task: number, locks: LockSpec[], sticky: boolean, words?: string[]): RunSpec {
  const spec: RunSpec = { file: `task${task}.py`, locks, multi: task === 3, sticky };
  if (words) spec.words = words;
  return spec;
}

/** The L2 elevator: ten floors, each different (plan section 5, Room 3). Budget = |A| + slack. */
export const MIXED_FLOORS: [number, string][] = [
  [4, CHARSETS.digits],
  [6, CHARSETS.digits],
  [6, CHARSETS.hex],
  [6, CHARSETS.upper],
  [8, CHARSETS.upper],
  [8, CHARSETS.upperDigits],
  [8, CHARSETS.upperDigits],
  [10, CHARSETS.letters],
  [10, CHARSETS.lettersDigits],
  [12, CHARSETS.printable],
];

function mixedFloors(slack: number): LockSpec[] {
  return MIXED_FLOORS.map(([length, cs]) => randomLock(length, cs, cs.length + slack));
}

function sameFloors(count: number, length: number, charset: string, maxTries: number): LockSpec[] {
  return Array.from({ length: count }, () => randomLock(length, charset, maxTries));
}

/** The laser hall's 95 keys as a Python text, for the elevator's "last room's program". */
const KEYS_95 = `"${CHARSETS.printable.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/* ------------------------------------------------------------------------------------------------
 * S1 programs
 * --------------------------------------------------------------------------------------------- */

function s1GuessByHand(guess: string): string {
  const list = Array.from(guess).map((c) => `'${c}'`).join(", ");
  return py`
# One guess, typed by hand. The code changes on every Run,
# so this almost never opens the door.

import lock

guess = [${list}]
result = lock.check(guess)
print(result)
`;
}

function l2GuessByHand(guess: string): string {
  return py`
# One guess, typed by hand. The code changes on every Run,
# so this almost never opens the door.

import lock

result = lock.check("${guess}")
print(result)
`;
}

const S1_FRONT_STICKY = py`
import lock

place = 0
while place < lock.LENGTH:
    for letter in lock.ALPHABET:
        guess = []
        while len(guess) < lock.LENGTH:
            guess.append('?')
        guess[place] = letter
        lock.check(guess)
    place = place + 1
`;

const S1_FRONT = py`
import lock

code = []
while len(code) < lock.LENGTH:
    code.append('?')

place = 0
while place < lock.LENGTH:
    for letter in lock.ALPHABET:
        guess = []
        while len(guess) < lock.LENGTH:
            guess.append('?')
        guess[place] = letter
        result = lock.check(guess)
        if result[place]:
            code[place] = letter
    place = place + 1

lock.check(code)
print(code)
`;

const S1_LASER_STICKY = py`
import lock

for letter in lock.ALPHABET:
    guess = []
    while len(guess) < lock.LENGTH:
        guess.append(letter)
    lock.check(guess)
`;

const S1_LASER_STICKY_ROBOT = py`
import algobot
import lock

algobot.say('Lasers. Sure.')

for letter in lock.ALPHABET:
    guess = []
    while len(guess) < lock.LENGTH:
        guess.append(letter)
    lock.check(guess)

algobot.face('surprised')
algobot.dance()
algobot.say('Nobody saw that.')
`;

const S1_LASER = py`
import lock

code = []
while len(code) < lock.LENGTH:
    code.append('?')

for letter in lock.ALPHABET:
    guess = []
    while len(guess) < lock.LENGTH:
        guess.append(letter)
    result = lock.check(guess)
    for place, right in enumerate(result):
        if right:
            code[place] = letter

lock.check(code)
print(code)
`;

const S1_LASER_ROBOT = py`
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
    for place, right in enumerate(result):
        if right:
            code[place] = letter

algobot.face('surprised')
lock.check(code)
algobot.dance()
algobot.say('Nobody saw that.')
`;

const S1_ELEVATOR_STICKY = py`
import algobot
import lock

for floor in lock.LOCKS:
    for digit in floor.ALPHABET:
        guess = []
        while len(guess) < floor.LENGTH:
            guess.append(digit)
        floor.check(guess)
    algobot.say('Next floor!')
`;

function s1Elevator(name: string): string {
  return py`
import algobot
import lock

for floor in lock.LOCKS:
    code = []
    while len(code) < floor.LENGTH:
        code.append('?')
    for ${name} in floor.ALPHABET:
        guess = []
        while len(guess) < floor.LENGTH:
            guess.append(${name})
        result = floor.check(guess)
        for place, right in enumerate(result):
            if right:
                code[place] = ${name}
    floor.check(code)
    algobot.say('Next floor!')
`;
}

/** S1 Easy: the laser hall program on every floor, still trying the laser hall's 36 keys. */
const S1_ELEVATOR_OLD_STICKY = py`
# The laser hall program, run on every floor.
# It still tries the laser hall's 36 keys, A to Z then 0 to 9,
# instead of the lock's own keys in floor.ALPHABET.

import lock

keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

for floor in lock.LOCKS:
    for letter in keys:
        guess = []
        while len(guess) < floor.LENGTH:
            guess.append(letter)
        floor.check(guess)
`;

/** S1 Normal / Hard: the laser hall program on every floor, still trying all 95 keys. */
const S1_ELEVATOR_OLD = py`
# The laser hall program, run on every floor.
# It still tries the laser hall's 95 keys
# instead of the lock's own keys in floor.ALPHABET.

import lock

keys = ${KEYS_95}

for floor in lock.LOCKS:
    code = []
    while len(code) < floor.LENGTH:
        code.append('?')
    for letter in keys:
        guess = []
        while len(guess) < floor.LENGTH:
            guess.append(letter)
        result = floor.check(guess)
        for place, right in enumerate(result):
            if right:
                code[place] = letter
    floor.check(code)
`;

const S1_SAFE_STICKY = py`
import lock

letters = 'abcdefghijklmnopqrstuvwxyz '

for letter in letters:
    guess = []
    while len(guess) < lock.LENGTH:
        guess.append(letter)
    lock.check(guess)
`;

const S1_SAFE = py`
import lock

letters = 'abcdefghijklmnopqrstuvwxyz '

code = []
while len(code) < lock.LENGTH:
    code.append('?')

for letter in letters:
    guess = []
    while len(guess) < lock.LENGTH:
        guess.append(letter)
    result = lock.check(guess)
    for place, right in enumerate(result):
        if right:
            code[place] = letter

lock.check(code)
print(code)
`;

function s1SafeFill(letters: string): string {
  return py`
import lock

letters = '${letters}'

code = []
while len(code) < lock.LENGTH:
    code.append('?')

for letter in letters:
    guess = []
    for c in code:
        if c == '?':
            guess.append(letter)
        else:
            guess.append(c)
    result = lock.check(guess)
    for place, right in enumerate(result):
        if right and code[place] == '?':
            code[place] = letter

lock.check(code)
print(code)
`;
}

/** The elevator program for one lock, back on a single vault: it tries all 95 characters. */
const S1_SAFE_OLD_STICKY = py`
# The elevator program, for one lock: it tries every character in lock.ALPHABET.

import lock

for digit in lock.ALPHABET:
    guess = []
    while len(guess) < lock.LENGTH:
        guess.append(digit)
    lock.check(guess)
`;

const S1_SAFE_OLD = py`
# The elevator program, for one lock: it tries every character in lock.ALPHABET.

import lock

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
`;

/* ------------------------------------------------------------------------------------------------
 * L2 programs
 * --------------------------------------------------------------------------------------------- */

const L2_FRONT = py`
import lock

code = []
for i in range(lock.LENGTH):
    code.append("?")

for place in range(lock.LENGTH):
    for c in lock.ALPHABET:
        guess = []
        for known in code:
            guess.append(known)
        guess[place] = c
        result = lock.check(guess)
        if result[place]:
            code[place] = c
            break

lock.check(code)
print(code)
`;

const L2_CRACK_FN = py`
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
`;

const L2_LASER = py`
import lock

${L2_CRACK_FN}
code = crack(lock.LENGTH, lock.ALPHABET, lock.check)
print(code)
`;

const L2_LASER_ROBOT = py`
import algobot
import lock

${L2_CRACK_FN}
algobot.say("Lasers. Sure.")
code = crack(lock.LENGTH, lock.ALPHABET, lock.check)
algobot.face("surprised")
algobot.dance()
algobot.say("Nobody saw that.")
`;

const L2_CRACK_LOCK_FN = py`
def crack(floor):
    code = []
    for i in range(floor.LENGTH):
        code.append(None)
    found = 0
    for c in floor.ALPHABET:
        guess = []
        for i in range(floor.LENGTH):
            if code[i] == None:
                guess.append(c)
            else:
                guess.append(code[i])
        result = floor.check(guess)
        for i in range(floor.LENGTH):
            if result[i] and code[i] == None:
                code[i] = c
                found += 1
        if found == floor.LENGTH:
            break
    return code
`;

const L2_ELEVATOR = py`
import algobot
import lock

${L2_CRACK_LOCK_FN}
for floor in lock.LOCKS:
    floor.check(crack(floor))
    algobot.say("Next floor!")
`;

const L2_ELEVATOR_OLD = py`
# The laser hall function, called on every floor.
# It still gets the laser hall's 95 keys instead of floor.ALPHABET.

import lock

KEYS = ${KEYS_95}

${L2_CRACK_FN}
for floor in lock.LOCKS:
    floor.check(crack(floor.LENGTH, KEYS, floor.check))
`;

const L2_SAFE_LOWER = py`
import lock

letters = "abcdefghijklmnopqrstuvwxyz "

code = []
for i in range(lock.LENGTH):
    code.append("?")

for c in letters:
    guess = []
    for i in range(lock.LENGTH):
        if code[i] == "?":
            guess.append(c)
        else:
            guess.append(code[i])
    result = lock.check(guess)
    for i in range(lock.LENGTH):
        if result[i] and code[i] == "?":
            code[i] = c

lock.check(code)
print(code)
`;

const L2_SAFE_PER_PLACE = py`
import lock

CAPITALS = "TPWSYCGLNADHBEFIJKMOQRUVXZ"
MIDDLE = " etaoinshrdlcumwfgypbvkjxqz"
END = ".?!"

n = lock.LENGTH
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
    result = lock.check(guess)
    for i in range(n):
        if result[i] and not found[i]:
            code[i] = guess[i]
            found[i] = True

lock.check(code)
`;

const L2_SAFE_WORDS = py`
import lock

n = lock.LENGTH
words = lock.WORDS                 # ADAM's words, most used first

guess = []                          # try 1: spaces show where the words are
for i in range(n):
    guess.append(" ")
result = lock.check(guess)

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
    result = lock.check(guess)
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
`;

/** The elevator's crack(floor), on the one-lock vault: it tries all 95 characters. */
const L2_SAFE_OLD = py`
# The elevator function. The vault is one lock, so crack(lock) works,
# but it tries every character in lock.ALPHABET.

import lock

${L2_CRACK_LOCK_FN}
lock.check(crack(lock))
`;

/* ------------------------------------------------------------------------------------------------
 * Starters and hints that repeat
 * --------------------------------------------------------------------------------------------- */

function s1FrontStarter(places: number, chars: string, guess: string): string {
  const list = Array.from(guess).map((c) => `'${c}'`).join(", ");
  return py`
# Task 1 - The front door
# The keypad changes its code every time you press Run,
# so you can't find it by hand. Your program must find it in one go.
# The code has ${places} places${chars}. lock.ALPHABET holds every character it can use.

import lock

guess = [${list}]
result = lock.check(guess)
print(result)

# Your turn: use loops to try every character in every place.
`;
}

function l2FrontStarter(places: number, guess: string): string {
  return py`
# Task 1 - The front door
# The keypad changes its code every time you press Run,
# so you can't find it by hand. Your program must find it in one go.
# The code has ${places} places. lock.ALPHABET holds every character it can use.

import lock

result = lock.check("${guess}")
print(result)

# Your turn: use loops to try every character in every place.
`;
}

function l2LaserStarter(places: number, budget: number, naive: number): string {
  return py`
# Task 2 - The laser hall
# ${places} places, 95 possible characters, and the alarm goes off after ${budget} tries.
# Your front door program would need about ${naive} tries here. Find a smarter way.
# Write it as a function: you will want it again in the elevator.

import lock

def crack(length, alphabet, check):
    code = []
    # your code here
    return code

print(crack(lock.LENGTH, lock.ALPHABET, lock.check))
`;
}

const S1_FRONT_HINTS: [string, string, string] = [
  "Start with one place: loop over lock.ALPHABET, put each character in the first place, and print which one makes result[0] True.",
  "Keep your guess in a list so you can change one place: guess[place] = letter.",
  "Wrap it in a second loop over the places (while place < lock.LENGTH:), save each right character in code[place], and check code at the end.",
];

const L2_FRONT_HINTS: [string, string, string] = [
  "Start with one place: loop over lock.ALPHABET, put each character in place 0, and print which one makes result[0] True.",
  "Keep your guess in a list so you can change one place: guess[place] = c.",
  "Wrap it in for place in range(lock.LENGTH):, save each right character in code[place], and break as soon as the place is found.",
];

function s1LaserHints(places: number): [string, string, string] {
  return [
    `One check tells you about all ${places} places. Your front door program only learns about one place per check.`,
    `What would lock.check('${"A".repeat(places)}') tell you? Every place that holds an A lights up, all in one try.`,
    `Loop over lock.ALPHABET; for each letter build a guess of ${places} copies; then for place, right in enumerate(result): and save the letter where it is right.`,
  ];
}

function l2LaserHints(places: number): [string, string, string] {
  return [
    `One check tells you about all ${places} places. Your front door program only learns about one place per check.`,
    `What would a guess of ${places} A's tell you? Every place that holds an A lights up, all in one try.`,
    "For each c in alphabet, put c in every place you haven't found, then save c where result[i] is True. break once every place is found, and return code.",
  ];
}

const L2_ELEVATOR_HINTS: [string, string, string] = [
  "Your laser hall code already opens one lock. Make it a function that takes the floor.",
  "Every floor is different. Never write 6 or 10 or lock.ALPHABET inside crack: use floor.LENGTH and floor.ALPHABET.",
  "return code at the end, and stop (break) once every place is found.",
];

const SAFE_LOWER_HINTS: [string, string, string] = [
  "Read the brief again. Which of the 95 characters can be in ADAM's message?",
  "You don't have to use lock.ALPHABET. Make your own text with only the characters you need, and loop over it.",
  "letters = 'abcdefghijklmnopqrstuvwxyz ' (with the space at the end). That's 27 tries, plus one to check the code.",
];

/* ------------------------------------------------------------------------------------------------
 * The presets
 * --------------------------------------------------------------------------------------------- */

const S1_EASY: DemoRoom[] = [
  {
    cam: 0,
    name: "Front door",
    brief: "New code on every Run. 4 places, 36 characters, no limit on tries.\nEasy mode: a place stays lit once it's right.",
    spec: runSpec(1, [randomLock(4, CHARSETS.upperDigits, null)], true),
    starter: py`
# Task 1 - The front door
# The keypad changes its code every time you press Run,
# so you can't find it by hand. Your program must find it in one go.
# The code has 4 places. lock.ALPHABET holds every character it can use.
# Easy mode: a place stays lit once you get it right.

import lock

place = 0
for letter in lock.ALPHABET:
    guess = []
    while len(guess) < lock.LENGTH:
        guess.append('?')
    guess[place] = letter
    lock.check(guess)

# That only tries place 0. Put the for loop inside
# while place < lock.LENGTH: and add 1 to place after it.
`,
    solutions: [
      { label: "Intended", code: S1_FRONT_STICKY },
      { label: "Guess by hand", code: s1GuessByHand("A7KQ") },
    ],
    hints: [
      "Press F5 and watch: the starter lights up place 0. The other places need the same loop.",
      "Keep your guess in a list so you can change one place: guess[place] = letter.",
      "Put the for loop inside while place < lock.LENGTH: and add 1 to place after it. Lit places stay lit, so that's all.",
    ],
  },
  {
    cam: 1,
    name: "Laser hall",
    brief: "10 places, 36 characters. The lasers trip after 50 tries.\nYour front door program would need up to 360.",
    spec: runSpec(2, [randomLock(10, CHARSETS.upperDigits, 50)], true),
    starter: py`
# Task 2 - The laser hall
# 10 places, 36 possible characters, and the alarm goes off after 50 tries.
# Your front door program would need up to 360 tries here. Find a smarter way.

import lock

# One guess can test the same character in every place:
guess = []
while len(guess) < lock.LENGTH:
    guess.append('A')
result = lock.check(guess)
print(result)        # every place that holds an A says True

# Your turn: do this for every character in lock.ALPHABET.
`,
    solutions: [
      { label: "Intended", code: S1_LASER_STICKY },
      { label: "Last room's program", code: S1_FRONT_STICKY },
      { label: "With robot", code: S1_LASER_STICKY_ROBOT },
    ],
    hints: [
      "One check tells you about all 10 places. Your front door program only learns about one place per check.",
      "The starter checks AAAAAAAAAA. Every place that holds an A lights up, all in one try.",
      "Put the starter inside for letter in lock.ALPHABET: and append letter instead of 'A'. Lit places stay lit, so that opens it.",
    ],
  },
  {
    cam: 2,
    name: "Elevator",
    brief: "5 floors, a lock on each. 4 digits per lock, 15 tries per floor.",
    spec: runSpec(3, sameFloors(5, 4, CHARSETS.digits, 15), true),
    starter: py`
# Task 3 - The elevator
# 5 floors to go, and every floor has its own lock.
# Each keypad only has digits, and calls security after 15 tries.

import lock

for floor in lock.LOCKS:
    print(floor.LENGTH, floor.ALPHABET)
    # Your code here: open this lock like you did in the laser hall.
    # Say floor instead of lock: floor.LENGTH, floor.ALPHABET, floor.check()
`,
    solutions: [
      { label: "Intended", code: S1_ELEVATOR_STICKY },
      { label: "Last room's program", code: S1_ELEVATOR_OLD_STICKY },
    ],
    hints: [
      "You already opened one lock in the laser hall. The elevator is 5 of those in a row.",
      "Put your laser hall code inside for floor in lock.LOCKS: and say floor instead of lock: floor.LENGTH, floor.ALPHABET, floor.check().",
      "The elevator keypad only has 10 keys. Loop over floor.ALPHABET: that's 10 tries per floor.",
    ],
  },
  {
    cam: 3,
    name: "ADAM's vault",
    brief: "ADAM's last message, about 40 places. He only types small letters and spaces.\n95 characters on the keypad. The alarm goes off after 35 tries.",
    spec: runSpec(4, [poolLock(ADAM_LOWER, 35)], true),
    starter: py`
# Task 4 - ADAM's vault
# The code is a message ADAM wrote, about 40 places.
# ADAM only types small letters and spaces.
# lock.ALPHABET has 95 characters. The alarm goes off after 35 tries.

import lock

letters = 'abc'

for letter in letters:
    guess = []
    while len(guess) < lock.LENGTH:
        guess.append(letter)
    lock.check(guess)

# Fill in letters: every character ADAM types, and nothing else.
`,
    solutions: [
      { label: "Intended", code: S1_SAFE_STICKY },
      { label: "Last room's program", code: S1_SAFE_OLD_STICKY },
    ],
    hints: [
      "Read the brief again. Which of the 95 characters can be in ADAM's message?",
      "Looping over lock.ALPHABET tries 95 characters. Your own letters text only needs the ones ADAM types.",
      "letters = 'abcdefghijklmnopqrstuvwxyz ' (with the space at the end). That's 27 tries.",
    ],
  },
];

const S1_NORMAL: DemoRoom[] = [
  {
    cam: 0,
    name: "Front door",
    brief: "New code on every Run, so no guessing by hand. 6 places, 36 characters, no limit on tries.",
    spec: runSpec(1, [randomLock(6, CHARSETS.upperDigits, null)], false),
    starter: s1FrontStarter(6, "", "A7KQ2X"),
    solutions: [
      { label: "Intended", code: S1_FRONT },
      { label: "Guess by hand", code: s1GuessByHand("A7KQ2X") },
    ],
    hints: S1_FRONT_HINTS,
  },
  {
    cam: 1,
    name: "Laser hall",
    brief: "16 places, 95 characters. The lasers trip after 120 tries.\nYour front door program would need over 700.",
    spec: runSpec(2, [randomLock(16, CHARSETS.printable, 120)], false),
    starter: py`
# Task 2 - The laser hall
# 16 places, 95 possible characters, and the alarm goes off after 120 tries.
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
      { label: "Intended", code: S1_LASER },
      { label: "Last room's program", code: S1_FRONT },
      { label: "With robot", code: S1_LASER_ROBOT },
    ],
    hints: s1LaserHints(16),
  },
  {
    cam: 2,
    name: "Elevator",
    brief: "10 floors, a lock on each. 6 digits per lock, 15 tries per floor.",
    spec: runSpec(3, sameFloors(10, 6, CHARSETS.digits, 15), false),
    starter: py`
# Task 3 - The elevator
# 10 floors to go, and every floor has its own lock.
# Each keypad only has digits, and calls security after 15 tries.

import lock

for floor in lock.LOCKS:
    print(floor.LENGTH, floor.ALPHABET)
    # Your code here: open this lock like you did in the laser hall
`,
    solutions: [
      { label: "Intended", code: s1Elevator("digit") },
      { label: "Last room's program", code: S1_ELEVATOR_OLD },
    ],
    hints: [
      "You already opened one lock in the laser hall. The elevator is 10 of those in a row.",
      "Put your laser hall code inside for floor in lock.LOCKS: and say floor instead of lock: floor.LENGTH, floor.ALPHABET, floor.check().",
      "The elevator keypad only has 10 keys. If you still try the laser hall's 95 characters, that's 96 tries per floor. Loop over floor.ALPHABET.",
    ],
  },
  {
    cam: 3,
    name: "ADAM's vault",
    brief: "ADAM's last message, 32 to 44 places. He only types small letters and spaces.\n95 characters on the keypad. The alarm goes off after 32 tries.",
    spec: runSpec(4, [poolLock(ADAM_LOWER, 32)], false),
    starter: py`
# Task 4 - ADAM's vault
# The code is a message ADAM wrote, about 40 places.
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
      { label: "Intended", code: S1_SAFE },
      { label: "Last room's program", code: S1_SAFE_OLD },
    ],
    hints: SAFE_LOWER_HINTS,
  },
];

const S1_HARD: DemoRoom[] = [
  {
    cam: 0,
    name: "Front door",
    brief: "New code on every Run. 8 places, 62 characters: capitals, small letters and digits. No limit on tries.",
    spec: runSpec(1, [randomLock(8, CHARSETS.lettersDigits, null)], false),
    starter: s1FrontStarter(8, ": capitals, small letters and digits", "aK7qZ2x9"),
    solutions: [
      { label: "Intended", code: S1_FRONT },
      { label: "Guess by hand", code: s1GuessByHand("aK7qZ2x9") },
    ],
    hints: S1_FRONT_HINTS,
  },
  {
    cam: 1,
    name: "Laser hall",
    brief: "20 places, 95 characters. The lasers trip after 105 tries.\nYour front door program would need about 960.",
    spec: runSpec(2, [randomLock(20, CHARSETS.printable, 105)], false),
    starter: py`
# Task 2 - The laser hall
# 20 places, 95 possible characters, and the alarm goes off after 105 tries.
# Your front door program would need about 960 tries here. Find a smarter way.

import lock
`,
    solutions: [
      { label: "Intended", code: S1_LASER },
      { label: "Last room's program", code: S1_FRONT },
      { label: "With robot", code: S1_LASER_ROBOT },
    ],
    hints: s1LaserHints(20),
  },
  {
    cam: 2,
    name: "Elevator",
    brief: "10 floors, a lock on each. 8 places from A-Z and 0-9, 42 tries per floor.",
    spec: runSpec(3, sameFloors(10, 8, CHARSETS.upperDigits, 42), false),
    starter: py`
# Task 3 - The elevator
# 10 floors to go, and every floor has its own lock, in lock.LOCKS.
# Each lock has 8 places from A-Z and 0-9, and calls security after 42 tries.

import lock
`,
    solutions: [
      { label: "Intended", code: s1Elevator("key") },
      { label: "Last room's program", code: S1_ELEVATOR_OLD },
    ],
    hints: [
      "You already opened one lock in the laser hall. The elevator is 10 of those in a row.",
      "Put your laser hall code inside for floor in lock.LOCKS: and say floor instead of lock: floor.LENGTH, floor.ALPHABET, floor.check().",
      "The elevator keypads have 36 keys. If you still try the laser hall's 95 characters, that's 96 tries per floor. Loop over floor.ALPHABET.",
    ],
  },
  {
    cam: 3,
    name: "ADAM's vault",
    brief: "ADAM's last message, about 40 places: small letters and spaces, only the common ones.\n95 characters on the keypad. The alarm goes off after 20 tries.",
    spec: runSpec(4, [poolLock(ADAM_COMMON, 20)], false),
    starter: py`
# Task 4 - ADAM's vault
# The code is a message ADAM wrote, about 40 places.
# ADAM only types small letters and spaces, and he skips the rare letters.
# lock.ALPHABET has 95 characters. The alarm goes off after 20 tries.

import lock
`,
    solutions: [
      { label: "Intended", code: s1SafeFill(" etaoinshrdlcumwfgypbvkjxqz") },
      { label: "Last room's program", code: S1_SAFE_OLD },
      { label: "Small letters, a to z", code: s1SafeFill("abcdefghijklmnopqrstuvwxyz ") },
    ],
    hints: [
      "Which letters are everywhere in English, and which almost never show up?",
      "Try the common ones first: space, e, t, a, o, i, n, s, h, r, ... and stop as soon as every place is found.",
      "Fill the places you already know into every guess, so the lock opens the moment the last one is found.",
    ],
  },
];

const L2_EASY: DemoRoom[] = [
  {
    cam: 0,
    name: "Front door",
    brief: "New code on every Run, so no guessing by hand. 6 places, 36 characters, no limit on tries.",
    spec: runSpec(1, [randomLock(6, CHARSETS.upperDigits, null)], false),
    starter: l2FrontStarter(6, "A7KQ2X"),
    solutions: [
      { label: "Intended", code: L2_FRONT },
      { label: "Guess by hand", code: l2GuessByHand("A7KQ2X") },
    ],
    hints: L2_FRONT_HINTS,
  },
  {
    cam: 1,
    name: "Laser hall",
    brief: "16 places, 95 characters. The lasers trip after 115 tries.\nYour front door program would need about 760.",
    spec: runSpec(2, [randomLock(16, CHARSETS.printable, 115)], false),
    starter: l2LaserStarter(16, 115, 760),
    solutions: [
      { label: "Intended", code: L2_LASER },
      { label: "Last room's program", code: L2_FRONT },
      { label: "With robot", code: L2_LASER_ROBOT },
    ],
    hints: l2LaserHints(16),
  },
  {
    cam: 2,
    name: "Elevator",
    brief: "10 floors, a lock on each. 6 digits per lock, 15 tries per floor.",
    spec: runSpec(3, sameFloors(10, 6, CHARSETS.digits, 15), false),
    starter: py`
# Task 3 - The elevator
# 10 floors to go, and every floor has its own lock.
# Each keypad only has digits, and calls security after 15 tries.

import algobot
import lock

def crack(floor):
    code = []
    # find the code of this lock with floor.LENGTH, floor.ALPHABET and floor.check()
    return code

for floor in lock.LOCKS:
    floor.check(crack(floor))
    algobot.say("Next floor!")
`,
    solutions: [
      { label: "Intended", code: L2_ELEVATOR },
      { label: "Last room's program", code: L2_ELEVATOR_OLD },
    ],
    hints: [
      "Your laser hall function already opens one lock. crack(floor) is the same idea: it takes the floor.",
      "Inside crack, use floor.LENGTH, floor.ALPHABET and floor.check(). The keypad only has 10 keys, not the laser hall's 95.",
      "return code at the end. The loop at the bottom checks it for you.",
    ],
  },
  {
    cam: 3,
    name: "ADAM's vault",
    brief: "ADAM's last message, 32 to 44 places. He only types small letters and spaces.\n95 characters on the keypad. The alarm goes off after 32 tries.",
    spec: runSpec(4, [poolLock(ADAM_LOWER, 32)], false),
    starter: py`
# Task 4 - ADAM's vault
# The code is a message ADAM wrote, about 40 places.
# ADAM only types small letters and spaces.
# lock.ALPHABET has 95 characters. The alarm goes off after 32 tries.

import lock

code = []
for i in range(lock.LENGTH):
    code.append("?")

# Your code here

lock.check(code)
print(code)
`,
    solutions: [
      { label: "Intended", code: L2_SAFE_LOWER },
      { label: "Last room's program", code: L2_SAFE_OLD },
    ],
    hints: SAFE_LOWER_HINTS,
  },
];

const L2_NORMAL: DemoRoom[] = [
  {
    cam: 0,
    name: "Front door",
    brief: "New code on every Run, so no guessing by hand. 8 places, 62 characters, no limit on tries.",
    spec: runSpec(1, [randomLock(8, CHARSETS.lettersDigits, null)], false),
    starter: l2FrontStarter(8, "aK7qZ2x9"),
    solutions: [
      { label: "Intended", code: L2_FRONT },
      { label: "Guess by hand", code: l2GuessByHand("aK7qZ2x9") },
    ],
    hints: L2_FRONT_HINTS,
  },
  {
    cam: 1,
    name: "Laser hall",
    brief: "20 places, 95 characters. The lasers trip after 100 tries.\nYour front door program would need about 960.",
    spec: runSpec(2, [randomLock(20, CHARSETS.printable, 100)], false),
    starter: l2LaserStarter(20, 100, 960),
    solutions: [
      { label: "Intended", code: L2_LASER },
      { label: "Last room's program", code: L2_FRONT },
      { label: "With robot", code: L2_LASER_ROBOT },
    ],
    hints: l2LaserHints(20),
  },
  {
    cam: 2,
    name: "Elevator",
    brief: "10 floors, 10 different keypads. Each lock gets its alphabet size plus 5 tries.",
    spec: runSpec(3, mixedFloors(5), false),
    starter: py`
# Task 3 - The elevator
# 10 floors, 10 different keypads. Each lock has its own LENGTH, ALPHABET and MAX_TRIES.

import lock

def crack(floor):
    code = []
    # find the code of one lock, and return it
    return code

for floor in lock.LOCKS:
    floor.check(crack(floor))
`,
    solutions: [
      { label: "Intended", code: L2_ELEVATOR },
      { label: "Last room's program", code: L2_ELEVATOR_OLD },
    ],
    hints: L2_ELEVATOR_HINTS,
  },
  {
    cam: 3,
    name: "ADAM's vault",
    brief: "One sentence from ADAM, 36 to 46 places: a capital, small letters and spaces, then . ? or !\n95 characters on the keypad. The alarm goes off after 30 tries.",
    spec: runSpec(4, [poolLock(ADAM_SENTENCE, 30)], false),
    starter: py`
# Task 4 - ADAM's vault
# The code is one sentence ADAM wrote, 36 to 46 places.
# It starts with a capital, has small letters and spaces inside,
# and ends with . ? or !
# lock.ALPHABET has 95 characters. The alarm goes off after 30 tries.
# Tip: a text can be indexed like a list: 'abc'[1] is 'b'.

import lock

n = lock.LENGTH
code = []
for i in range(n):
    code.append(" ")

# Your code here

lock.check(code)
`,
    solutions: [
      { label: "Intended", code: L2_SAFE_PER_PLACE },
      { label: "Last room's program", code: L2_SAFE_OLD },
    ],
    hints: [
      "Your laser hall code tries the same character in every place. Does every place need the same list?",
      "Place 0 can only be a capital and the last place can only be . ? or !. In one guess, place 0 can try T while the middle tries e and the end tries a full stop.",
      "Write order_for(place) that returns the right list for a place, and build each guess from order_for(i)[k].",
    ],
  },
];

const L2_HARD: DemoRoom[] = [
  {
    cam: 0,
    name: "Front door",
    brief: "New code on every Run, so no guessing by hand. 10 places, all 95 characters, no limit on tries.",
    spec: runSpec(1, [randomLock(10, CHARSETS.printable, null)], false),
    starter: py`
# Task 1 - The front door
# The keypad changes its code every time you press Run. 10 places.
# lock.ALPHABET holds every character it can use: all 95 of them.

import lock
`,
    solutions: [
      { label: "Intended", code: L2_FRONT },
      { label: "Guess by hand", code: l2GuessByHand("LetMeIn!42") },
    ],
    hints: L2_FRONT_HINTS,
  },
  {
    cam: 1,
    name: "Laser hall",
    brief: "24 places, 95 characters. The lasers trip after 100 tries.\nYour front door program would need about 1,150.",
    spec: runSpec(2, [randomLock(24, CHARSETS.printable, 100)], false),
    starter: py`
# Task 2 - The laser hall
# 24 places, 95 possible characters, and the alarm goes off after 100 tries.
# You will want this code again in the elevator.

import lock
`,
    solutions: [
      { label: "Intended", code: L2_LASER },
      { label: "Last room's program", code: L2_FRONT },
      { label: "With robot", code: L2_LASER_ROBOT },
    ],
    hints: l2LaserHints(24),
  },
  {
    cam: 2,
    name: "Elevator",
    brief: "10 floors, 10 different keypads. Each lock gets its alphabet size plus 2 tries. No spare tries to waste.",
    spec: runSpec(3, mixedFloors(2), false),
    starter: py`
# Task 3 - The elevator
# 10 floors, 10 different keypads, in lock.LOCKS.
# Each lock has its own LENGTH, ALPHABET and MAX_TRIES: its alphabet size plus 2.

import lock
`,
    solutions: [
      { label: "Intended", code: L2_ELEVATOR },
      { label: "Last room's program", code: L2_ELEVATOR_OLD },
    ],
    hints: [
      L2_ELEVATOR_HINTS[0],
      L2_ELEVATOR_HINTS[1],
      "return code at the end, and stop (break) once every place is found. You have 2 spare tries per floor, so no test checks.",
    ],
  },
  {
    cam: 3,
    name: "ADAM's vault",
    brief: "One sentence from ADAM, 36 to 46 places. lock.WORDS has every word he uses.\n95 characters on the keypad. The alarm goes off after 12 tries.",
    spec: runSpec(4, [poolLock(ADAM_SENTENCE, 12)], false, SENTENCE_WORDS),
    starter: py`
# Task 4 - ADAM's vault
# The code is one sentence ADAM wrote, 36 to 46 places:
# a capital, small letters and spaces, then . ? or !
# lock.WORDS lists every word ADAM uses, most used first.
# lock.ALPHABET has 95 characters. The alarm goes off after 12 tries.

import lock
`,
    solutions: [
      { label: "Intended", code: L2_SAFE_WORDS },
      { label: "Last room's program", code: L2_SAFE_OLD },
      { label: "A list per place", code: L2_SAFE_PER_PLACE },
    ],
    hints: [
      "One try with spaces everywhere shows where the words are, so you know every word's length.",
      "lock.WORDS lists every word ADAM uses, most used first. For each gap, try the first word of the right length.",
      "After each check, skip words that disagree with what you know: a right letter must be there, and a letter that was wrong at a place can't be there.",
    ],
  },
];

/** 4 rooms per preset: front door (cam 0), laser hall (cam 1), elevator (cam 2), ADAM's vault (cam 3). */
export const PRESETS: Record<Track, Record<Level, DemoRoom[]>> = {
  S1: { easy: S1_EASY, normal: S1_NORMAL, hard: S1_HARD },
  L2: { easy: L2_EASY, normal: L2_NORMAL, hard: L2_HARD },
};

/** One line per preset: what it changes. */
export const LEVEL_NOTES: Record<Track, Record<Level, string>> = {
  S1: {
    easy: "Sticky locks (a place stays lit once found), shorter codes and fuller starters.",
    normal: "The plan's defaults: strict locks and guided starters.",
    hard: "Longer codes, bare starters from the laser hall on, and a safe that needs common letters first.",
  },
  L2: {
    easy: "The S1 numbers in L2 syntax, with a crack() stub for the elevator.",
    normal: "Longer codes, ten different elevator floors, and a list per place in the safe.",
    hard: "Bare starters, no spare tries in the elevator, and a 12-try safe that needs lock.WORDS.",
  },
};
