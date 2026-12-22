import mock_vault as mv
from mock_vault import Vault, run, PRINTABLE, LETTERS_DIGITS, UPPER_DIGITS, DIGITS
import random, statistics
from collections import Counter
rng = random.Random(2)
def rnd(a, L): return "".join(rng.choice(a) for _ in range(L))
def many(label, path, make, n=300):
    out = [run(path, make()) for _ in range(n)]
    st = Counter(o[0] if isinstance(o, tuple) else o for o in out)
    t = [o[1] for o in out if isinstance(o, tuple)]
    print(f"{label:48} {dict(st)}  " + (f"tries mean {statistics.mean(t):.1f} max {max(t)}" if t else ""))
many("L2 R1 8 x letters+digits, per place + break", "sol/l2_room1.py", lambda: Vault(rnd(LETTERS_DIGITS, 8), LETTERS_DIGITS))
many("L2 R2 20 x printable, 100", "sol/l2_room2.py", lambda: Vault(rnd(PRINTABLE, 20), PRINTABLE, 100))
many("L2 Hard R2 24 x printable, 100", "sol/l2_room2.py", lambda: Vault(rnd(PRINTABLE, 24), PRINTABLE, 100))
many("S1 Easy R2 sticky, 10 x A-Z0-9, 50", "sol/s1_easy_room2.py", lambda: Vault(rnd(UPPER_DIGITS, 10), UPPER_DIGITS, 50, sticky=True))
many("S1 Easy R2 same code, strict lock (never opens)", "sol/s1_easy_room2.py", lambda: Vault(rnd(UPPER_DIGITS, 10), UPPER_DIGITS, 50))
many("Room 0 digit loop, 3 digits (solves via sticky)", "sol/s1_room0.py", lambda: Vault(rnd(DIGITS, 3), DIGITS, None, sticky=True))
