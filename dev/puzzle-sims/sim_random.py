"""Exact try counts for random codes (uniform characters, repeats allowed).

Strategies (tries counted until the lock opens):
  naive     one place at a time, stop that place when it lights up, keep found
            places filled in, so the last discovery opens the lock:
            tries = sum of the ranks of the code's characters      (rank = 1..n)
  naive_all one place at a time, never stops early: L*n (+1 final check)
  par_all   same letter in every place, whole alphabet, then one final check: n + 1
  par_stop  same letter in every unknown place, known places filled in, so the lock
            opens on the try that finds the last place: max rank
            (= par_all if the code uses the last letter of the alphabet)
Exact distributions: sum of L uniform(1..n) by convolution, max via (k/n)^L.
"""
import sys

def sum_dist(L, n):
    d = {0: 1.0}
    for _ in range(L):
        nd = {}
        for s, p in d.items():
            for r in range(1, n + 1):
                nd[s + r] = nd.get(s + r, 0) + p / n
        d = nd
    return d

def cdf(d, x):
    return sum(p for s, p in d.items() if s <= x)

def quantile(d, q):
    acc = 0
    for s in sorted(d):
        acc += d[s]
        if acc >= q:
            return s
    return max(d)

def max_cdf(L, n, k):
    return (min(k, n) / n) ** L

def max_quantile(L, n, q):
    for k in range(1, n + 1):
        if max_cdf(L, n, k) >= q:
            return k
    return n

ALPHABETS = {"digits": 10, "A-Z": 26, "A-Z+0-9": 36, "letters+digits": 62, "printable": 95}
LENGTHS = [3, 4, 6, 8, 10, 16, 20]

print("== Tries to open one lock (mean / 90th pct / worst) ==")
print(f"{'alphabet':16} {'L':>3} | {'naive mean':>10} {'p90':>5} {'worst':>6} | {'par_all':>7} | {'par_stop mean':>13} {'p90':>4}")
for name, n in ALPHABETS.items():
    for L in LENGTHS:
        if n == 95 and L == 3:
            pass
        d = sum_dist(L, n)
        mean = L * (n + 1) / 2
        pmean = sum(k * (max_cdf(L, n, k) - max_cdf(L, n, k - 1)) for k in range(1, n + 1))
        print(f"{name:16} {L:>3} | {mean:>10.1f} {quantile(d, .9):>5} {L*n:>6} | {n+1:>7} | {pmean:>13.1f} {max_quantile(L, n, .9):>4}")
    print()

def report(label, L, n, budget, locks=1):
    """P(pass) for each strategy when each of `locks` locks has its own budget."""
    d = sum_dist(L, n)
    p_naive = cdf(d, budget) ** locks
    p_par_all = (1.0 if n + 1 <= budget else 0.0)
    p_par_stop = max_cdf(L, n, budget) ** locks
    print(f"{label:44} budget {budget:>4}  P(naive passes)={p_naive:.2e}  "
          f"P(par_all passes)={p_par_all:.0f}  P(par_stop passes)={p_par_stop:.4f}")

print("== Candidate budgets (per lock) ==")
report("Room 2 S1: 12 places, printable 95", 12, 95, 110)
report("Room 2 S1: 12 places, printable 95", 12, 95, 120)
report("Room 2 S1/L2: 16 places, printable 95", 16, 95, 120)
report("Room 2 L2: 20 places, printable 95", 20, 95, 110)
report("Room 2 L2: 20 places, printable 95", 20, 95, 100)
report("Room 2 easy: 10 places, A-Z+0-9", 10, 36, 50)
report("Room 3 S1: floor, 6 digits", 6, 10, 15)
report("Room 3 S1: floor, 6 digits", 6, 10, 14)
report("Room 3 S1: 10 floors, 6 digits, 15 each", 6, 10, 15, locks=10)
report("Room 3 L2: floor, 8 chars A-Z+0-9", 8, 36, 42)
report("Room 3 L2: 10 floors, 8 chars A-Z+0-9", 8, 36, 42, locks=10)
report("Room 3 L2: floor, 8 chars letters+digits", 8, 62, 70)
report("Room 3 L2: 10 floors, 8 ch letters+digits", 8, 62, 70, locks=10)
report("Room 3 L2 hard: floor, 8 printable", 8, 95, 100)
report("Room 3 L2 hard: 12 floors, 8 printable", 8, 95, 100, locks=12)
report("Room 1 if it had a budget: 6, A-Z+0-9", 6, 36, 60)

# total budget across 10 floors (one pool of tries instead of per floor)
def total_pass(L, n, budget, locks, strategy):
    one = sum_dist(L, n) if strategy == "naive" else None
    if strategy == "par_stop":
        one = {k: max_cdf(L, n, k) - max_cdf(L, n, k - 1) for k in range(1, n + 1)}
    if strategy == "par_all":
        one = {n + 1: 1.0}
    tot = {0: 1.0}
    for _ in range(locks):
        nt = {}
        for s, p in tot.items():
            for t, q in one.items():
                nt[s + t] = nt.get(s + t, 0) + p * q
        tot = nt
    return cdf(tot, budget), sum(s * p for s, p in tot.items())

print()
print("== One shared budget for all floors ==")
for (L, n, locks, budget) in [(6, 10, 10, 120), (6, 10, 10, 130), (8, 36, 10, 380), (8, 36, 10, 330)]:
    out = []
    for s in ("naive", "par_all", "par_stop"):
        p, m = total_pass(L, n, budget, locks, s)
        out.append(f"{s}: P={p:.3f} mean={m:.0f}")
    print(f"{locks} floors x {L} chars, alphabet {n}, shared budget {budget}:  " + " | ".join(out))
