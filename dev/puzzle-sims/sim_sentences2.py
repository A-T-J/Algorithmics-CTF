"""Budgets for the safe with the curated pools, and three dictionary variants."""
from collections import Counter
from pools import COMMON, ONE_SENTENCE
from adam_messages import MESSAGES, s1_form
from helpers import PRINTABLE, STD_FREQ, ALPHA_ORDER, SPACE_FIRST, rank, tries_global, pad, stats, by_count

ALLOWED = set(" etaoinshrdlcumwfg")
common = [s for s in COMMON if set(s) <= ALLOWED]
print(f"S1 Hard pool: {len(common)} of {len(COMMON)} use only the 18 common symbols; "
      f"lengths {min(map(len, common))}-{max(map(len, common))}")
print("rejected:", [s for s in COMMON if not set(s) <= ALLOWED])

print("\n== S1 Hard safe (common-letter messages) ==")
for label, order in [("own alphabet a-z then space", ALPHA_ORDER), ("own alphabet space then a-z", SPACE_FIRST),
                     ("English frequency", STD_FREQ), ("vault.ALPHABET as given", PRINTABLE)]:
    print(f"  {label:34} {stats([tries_global(order, s) for s in common], (16, 18, 19, 20, 21, 22, 24, 27))}")

# ------------------------------------------------------------------ L2 Normal
one = [s for s in ONE_SENTENCE if 34 <= len(s) <= 46]
bad = [s for s in one if not (s[0].isupper() and s[-1] in ".?!" and all(c.islower() or c == " " for c in s[1:-1]))]
print(f"\nL2 one-sentence pool: {len(one)} messages, lengths {min(map(len, one))}-{max(map(len, one))}, rule breakers: {bad}")
first_counted = "".join(dict.fromkeys(by_count("".join(s[0] for s in one)) + "ABCDEFGHIJKLMNOPQRSTUVWXYZ"))
print("first letters, most common first:", first_counted[:12])
CAPS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
LOW = "abcdefghijklmnopqrstuvwxyz"

def per_place(first, middle, last):
    return lambda s: max(rank(pad(first) if i == 0 else pad(last) if i == len(s) - 1 else pad(middle), c) for i, c in enumerate(s))

print("\n== L2 Normal safe (one sentence: Capital ... lowercase ... .?!) ==")
for label, f in [
    ("vault.ALPHABET as given", lambda s: tries_global(PRINTABLE, s)),
    ("one own alphabet: a-z, space, A-Z, .?!", lambda s: tries_global(LOW + " " + CAPS + ".?!", s)),
    ("one own alphabet: space, freq a-z, .?!, A-Z", lambda s: tries_global(STD_FREQ + ".?!" + CAPS, s)),
    ("per place: A-Z / space+a-z / .?!", per_place(CAPS, " " + LOW, ".?!")),
    ("per place: A-Z / English freq / .?!", per_place(CAPS, STD_FREQ, ".?!")),
    ("per place: counted caps / freq / .?!", per_place(first_counted, STD_FREQ, ".?!")),
]:
    print(f"  {label:44} {stats([f(s) for s in one], (20, 22, 24, 26, 27, 28, 30, 32))}")

# ------------------------------------------------------------------ dictionary variants
def dictionary(sentence, vocab, mode):
    """mode 0: each word slot just walks its own list of same-length words
       mode 1: skip words that clash with letters already known to be right
       mode 2: also skip words with a letter the lock already said is wrong there"""
    n = len(sentence)
    tries = 1                                        # try 1: all spaces
    spaces = [i for i, c in enumerate(sentence) if c == " "]
    slots, start = [], 0
    for i in spaces + [n]:
        slots.append((start, i)); start = i + 1
    known = {i: " " for i in spaces}
    banned = {i: set() for i in range(n)}
    cand = {sl: [w for w in vocab if len(w) == sl[1] - sl[0]] for sl in slots}
    pos = {sl: 0 for sl in slots}
    while not all(all(i in known for i in range(*sl)) for sl in slots):
        guess = [" "] * n
        for sl in slots:
            a, b = sl
            if all(i in known for i in range(a, b)):
                guess[a:b] = [known[i] for i in range(a, b)]; continue
            if mode == 0:
                w = cand[sl][pos[sl]] if pos[sl] < len(cand[sl]) else "?" * (b - a)
                pos[sl] += 1
            else:
                ok = [w for w in cand[sl] if all(known.get(a + k, w[k]) == w[k] and (mode == 1 or w[k] not in banned[a + k]) for k in range(b - a))]
                ok = [w for w in ok if w not in cand.get(("tried", sl), [])]
                cand.setdefault(("tried", sl), [])
                w = ok[0] if ok else "?" * (b - a)
                cand[("tried", sl)].append(w)
            guess[a:b] = list(w)
        tries += 1
        for i, c in enumerate(guess):
            if sentence[i] == c: known[i] = c
            else: banned[i].add(c)
        if tries > 300: return 999
    return tries

for label, pool in [("S1 Normal pool (ADAM's 86 messages, lowercase)", [s1_form(m) for m in MESSAGES if 34 <= len(m) <= 46]),
                    ("L2 one-sentence pool", one)]:
    words = Counter(w for m in pool for w in m.split(" "))
    vocab = [w for w, _ in words.most_common()]
    longest = Counter(len(w) for w in vocab)
    print(f"\n== Dictionary attack on the {label}: {len(vocab)} words; words per length {dict(sorted(longest.items()))}")
    for mode, name in [(0, "walk the list, no filtering"), (1, "skip words that clash with known letters"), (2, "also skip words with a known-wrong letter")]:
        print(f"  {name:44} {stats([dictionary(m, vocab, mode) for m in pool], (6, 8, 10, 12, 15, 20, 30))}")
