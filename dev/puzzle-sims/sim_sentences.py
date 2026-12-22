"""Tries needed to open the safe when the code is one of ADAM's messages.

Every strategy is the parallel trick with a different ORDER of characters, except the
dictionary one. Count = tries until the lock opens, with found places filled in (the lock
opens on the try that finds the last place). Add 1 if a student leaves found places out
and checks the assembled code at the end.
"""
import re
from collections import Counter
from adam_messages import MESSAGES, s1_form

PRINTABLE = "".join(chr(c) for c in range(32, 127))
STD_FREQ = " etaoinshrdlcumwfgypbvkjxqz"           # the usual English order, space first
ALPHA_ORDER = "abcdefghijklmnopqrstuvwxyz "
SPACE_FIRST = " abcdefghijklmnopqrstuvwxyz"

msgs = [m for m in MESSAGES if 34 <= len(m) <= 46]
mid_caps = [m for m in msgs if re.search(r"(?<!^)(?<![.!?] )\b(?!I\b)[A-Z]", m)]
print(f"{len(MESSAGES)} messages, {len(msgs)} with 34-46 characters")
print("capitals in the middle (other than I or after . ! ?):", mid_caps)
s1 = [s1_form(m) for m in msgs]
print("S1 lengths:", min(map(len, s1)), "-", max(map(len, s1)), " L2 lengths:", min(map(len, msgs)), "-", max(map(len, msgs)))

def rank(order, c):
    i = order.find(c)
    return i + 1 if i >= 0 else 10**6

def tries_global(order, s):
    full = order + "".join(c for c in PRINTABLE if c not in order)
    return max(rank(full, c) for c in s)

def tries_positional(orders, s):
    """orders(i, n) -> the order used at place i of an n-place code"""
    n = len(s)
    return max(rank(orders(i, n), c) for i, c in enumerate(s))

def pad(order):
    return order + "".join(c for c in PRINTABLE if c not in order)

def stats(xs, budgets=(20, 22, 24, 26, 28, 30, 35, 40)):
    xs = sorted(xs)
    n = len(xs)
    p90 = xs[int(0.9 * (n - 1))]
    ok = "  ".join(f"<={b}:{sum(x <= b for x in xs) / n:4.0%}" for b in budgets)
    return f"mean {sum(xs) / n:6.1f}  p90 {p90:4}  worst {xs[-1]:4}  | {ok}"

def by_count(text, keep=lambda c: True):
    cnt = Counter(c for c in text if keep(c))
    return "".join(c for c, _ in sorted(cnt.items(), key=lambda kv: (-kv[1], kv[0])))

# ---------------------------------------------------------------- S1: lowercase + spaces
print("\n== S1 safe: lowercase letters and spaces ==")
pool_order_s1 = by_count(" ".join(s1))
print("order counted from ADAM's messages:", repr(pool_order_s1))
for label, order in [
    ("vault.ALPHABET as given (ASCII order, 95)", PRINTABLE),
    ("own alphabet a-z then space", ALPHA_ORDER),
    ("own alphabet space then a-z", SPACE_FIRST),
    ("English frequency (given in a hint)", STD_FREQ),
    ("frequency counted from ADAM's messages", pool_order_s1),
]:
    print(f"  {label:44} {stats([tries_global(order, s) for s in s1])}")

rarest = Counter()
for s in s1:
    worst = max(s, key=lambda c: rank(STD_FREQ, c))
    rarest[worst] += 1
print("  rarest letter per message (English order):", dict(rarest.most_common()))

# ---------------------------------------------------------------- L2: real sentences
print("\n== L2 safe: capital first, punctuation, the word I ==")
first_order = by_count("".join(m[0] for m in msgs)) + "".join(chr(c) for c in range(65, 91))
first_order = "".join(dict.fromkeys(first_order))
last_order = by_count("".join(m[-1] for m in msgs)) + ".!?"
last_order = "".join(dict.fromkeys(last_order))
middle_order = by_count("".join(m[1:-1] for m in msgs))
global_order = by_count("".join(msgs))
print("first places:", repr(first_order[:12]), " last place:", repr(last_order), " middle:", repr(middle_order))
print("one order for everything:", repr(global_order))

after_space = by_count("".join(m[i] for m in msgs for i in range(1, len(m) - 1) if m[i - 1] == " "))
inside = by_count("".join(m[i] for m in msgs for i in range(1, len(m) - 1) if m[i - 1] != " "))

L2_STRATS = [
    ("vault.ALPHABET as given (ASCII order, 95)", lambda s: tries_global(PRINTABLE, s)),
    ("English frequency, then the rest in ASCII", lambda s: tries_global(STD_FREQ, s)),
    ("English freq + '.' + 'I' + ',' then ASCII", lambda s: tries_global(STD_FREQ + ".I,", s)),
    ("one order counted from all messages", lambda s: tries_global(global_order, s)),
    ("3 orders: first / middle / last (counted)", lambda s: tries_positional(
        lambda i, n: pad(first_order) if i == 0 else pad(last_order) if i == n - 1 else pad(middle_order), s)),
    ("3 orders, middle = English freq + '.,I?!'", lambda s: tries_positional(
        lambda i, n: pad("TIASWHMOYPCGDNBLE") if i == 0 else pad(".?!") if i == n - 1 else pad(STD_FREQ + ".,I?!:"), s)),
]
for label, f in L2_STRATS:
    print(f"  {label:44} {stats([f(m) for m in msgs])}")

# what makes the 3-order strategy slow?
slow = Counter()
for m in msgs:
    n = len(m)
    worst = max(range(n), key=lambda i: rank(pad(first_order) if i == 0 else pad(last_order) if i == n - 1 else pad(middle_order), m[i]))
    slow[(m[worst], "first" if worst == 0 else "last" if worst == n - 1 else "middle")] += 1
print("  slowest place per message (3 counted orders):", dict(slow.most_common(8)))

# ---------------------------------------------------------------- dictionary attack
def dictionary(sentence, vocab, first_try_spaces=True):
    """Try 1: all spaces, to find the words. Then every unsolved word slot tries its
    next candidate word that agrees with everything the lock has said so far."""
    n = len(sentence)
    right = [False] * n
    tries = 0
    if first_try_spaces:
        tries += 1
    spaces = [i for i, c in enumerate(sentence) if c == " "]
    slots, start = [], 0
    for i in spaces + [n]:
        slots.append((start, i))
        start = i + 1
    known = {i: " " for i in spaces}
    banned = {i: set() for i in range(n)}
    cand = {sl: [w for w in vocab if len(w) == sl[1] - sl[0]] for sl in slots}
    solved = {sl: False for sl in slots}
    while not all(solved.values()):
        guess = [" "] * n
        for sl in slots:
            a, b = sl
            ok = [w for w in cand[sl]
                  if all((known.get(a + k, w[k]) == w[k]) and w[k] not in banned[a + k] for k in range(b - a))]
            cand[sl] = ok
            w = ok[0] if ok else "?" * (b - a)
            guess[a:b] = list(w)
        tries += 1
        for i, c in enumerate(guess):
            if sentence[i] == c:
                known[i] = c
            else:
                banned[i].add(c)
        for sl in slots:
            solved[sl] = all(i in known for i in range(*sl))
        if tries > 200:
            return 999
    return tries

for label, msgs_used in [("S1 (lowercase words)", s1), ("L2 (words keep capitals and . , ? !)", msgs)]:
    words = Counter(w for m in msgs_used for w in m.split(" "))
    by_freq = [w for w, _ in words.most_common()]
    alpha = sorted(words)
    print(f"\n== Dictionary attack, {label}: {len(words)} different words in vault.WORDS ==")
    print(f"  WORDS in frequency order   {stats([dictionary(m, by_freq) for m in msgs_used], (4, 5, 6, 8, 10, 12, 15))}")
    print(f"  WORDS in alphabetical order {stats([dictionary(m, alpha) for m in msgs_used], (4, 5, 6, 8, 10, 12, 15))}")
