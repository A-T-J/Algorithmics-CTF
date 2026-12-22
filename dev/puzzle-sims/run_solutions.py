import random, statistics
from collections import Counter
from mock_vault import *
from adam_messages import MESSAGES, s1_form
from pools import COMMON, ONE_SENTENCE
rng = random.Random(1)
def rnd(alpha, L): return "".join(rng.choice(alpha) for _ in range(L))
def many(label, path, make, n=300):
    out = [run(path, make()) for _ in range(n)]
    st = Counter(o[0] if isinstance(o, tuple) else o for o in out)
    t = [o[1] for o in out if isinstance(o, tuple)]
    extra = ""
    tup = [o for o in out if isinstance(o, tuple)]
    if tup and len(tup[0]) == 3:
        extra = f" worst floor {max(o[2] for o in tup)}"
    tt = f"tries mean {statistics.mean(t):.1f} max {max(t)}" if t else ""
    print(f"{label:52} {dict(st)}  {tt}{extra}")
many("S1 R1 6 x A-Z0-9, no limit", "sol/s1_room1.py", lambda: Vault(rnd(UPPER_DIGITS, 6), UPPER_DIGITS))
many("S1 R2 16 x printable, 120", "sol/s1_room2.py", lambda: Vault(rnd(PRINTABLE, 16), PRINTABLE, 120))
many("S1 R2 fill-in version, 120", "sol/s1_room2_fill.py", lambda: Vault(rnd(PRINTABLE, 16), PRINTABLE, 120))
many("S1 R1 code reused in R2 (naive), 120", "sol/s1_room1.py", lambda: Vault(rnd(PRINTABLE, 16), PRINTABLE, 120))
many("S1 R3 10 floors x 6 digits, 15 each", "sol/s1_room3.py", lambda: Vault("x", DIGITS, locks=[Lock(rnd(DIGITS, 6), DIGITS, 15) for _ in range(10)]))
many("S1 R2 code with vault.ALPHABET in R3 (95 > 15)", "sol/s1_room2.py", lambda: Vault(rnd(PRINTABLE, 6), PRINTABLE, 15))
s1n = [s1_form(m) for m in MESSAGES if 34 <= len(m) <= 46]
many("S1 R4 own alphabet a-z+space, 30", "sol/s1_room4.py", lambda: Vault(rng.choice(s1n), PRINTABLE, 30))
many("S1 R2 code (vault.ALPHABET) in R4, 30", "sol/s1_room2.py", lambda: Vault(rng.choice(s1n), PRINTABLE, 30))
common = [s for s in COMMON if set(s) <= set(" etaoinshrdlcumwfg")]
many("S1 Hard R4 freq order, common pool, 20", "sol/s1_room4_freq.py", lambda: Vault(rng.choice(common), PRINTABLE, 20))
many("S1 Hard R4 a-z+space, common pool, 20", "sol/s1_room4.py", lambda: Vault(rng.choice(common), PRINTABLE, 20))
floors = [(4,DIGITS),(6,DIGITS),(6,list("0123456789ABCDEF")),(6,list("ABCDEFGHIJKLMNOPQRSTUVWXYZ")),(8,list("ABCDEFGHIJKLMNOPQRSTUVWXYZ")),
          (8,UPPER_DIGITS),(8,UPPER_DIGITS),(10,[c for c in LETTERS_DIGITS if not c.isdigit()]),(10,LETTERS_DIGITS),(12,PRINTABLE)]
many("L2 R3 mixed floors, |A|+5 each", "sol/l2_room3.py", lambda: Vault("x", DIGITS, locks=[Lock(rnd(a, L), a, len(a) + 5) for L, a in floors]))
many("L2 R3 mixed floors, |A|+2 each (Hard)", "sol/l2_room3.py", lambda: Vault("x", DIGITS, locks=[Lock(rnd(a, L), a, len(a) + 2) for L, a in floors]))
one = [s for s in ONE_SENTENCE if 34 <= len(s) <= 46]
many("L2 R4 per-place orders, one-sentence pool, 30", "sol/l2_room4.py", lambda: Vault(rng.choice(one), PRINTABLE, 30))
many("S1 R4 code (one alphabet) on L2 pool, 30", "sol/s1_room4.py", lambda: Vault(rng.choice(one), PRINTABLE, 30))
wl = [w for w, _ in Counter(w for m in one for w in m.split(" ")).most_common()]
many("L2 Hard R4 dictionary, one-sentence pool, 12", "sol/l2_room4_hard.py", lambda: Vault(rng.choice(one), PRINTABLE, 12, words=wl))
many("L2 R4 per-place letters vs budget 12", "sol/l2_room4.py", lambda: Vault(rng.choice(one), PRINTABLE, 12))
