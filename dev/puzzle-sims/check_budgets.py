"""A few more exact numbers for the preset tables."""
from sim_random import sum_dist, cdf, max_cdf
from helpers import STD_FREQ, rank, pad, tries_global
from pools import ONE_SENTENCE
CAPS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
def naive_p(L, n, b, locks=1): return cdf(sum_dist(L, n), b) ** locks
print("S1 Easy R3: 5 floors x 4 digits, 15 each:", f"{naive_p(4, 10, 15):.3f} per floor, {naive_p(4, 10, 15, 5):.1e} all")
print("S1 Easy R2: 10 x A-Z0-9, budget 50:", f"{naive_p(10, 36, 50):.1e}")
print("S1 Easy R1 (no budget)")
print("S1 Hard R2: 20 x printable, budget 105:", f"{naive_p(20, 95, 105):.1e}")
print("S1 Hard R3: 10 floors x 8 A-Z0-9, 42 each:", f"{naive_p(8, 36, 42, 10):.1e}")
print("L2 Easy R2: 16 x printable, 115:", f"{naive_p(16, 95, 115):.1e}")
print("L2 Hard R2: 24 x printable, 100:", f"{naive_p(24, 95, 100):.1e}")
floors = [(4,10,15),(6,10,15),(6,16,21),(6,26,31),(8,26,31),(8,36,41),(8,36,41),(10,52,57),(10,62,67),(12,95,100)]
p = 1
for L, n, b in floors: p *= naive_p(L, n, b)
print("L2 Normal R3 mixed floors (|A|+5 each): naive passes all", f"{p:.1e}", " budgets sum", sum(b for *_, b in floors), " par_all sum", sum(n + 1 for _, n, _ in floors))
p = 1
for L, n, b in floors: p *= naive_p(L, n, n + 2)
print("L2 Hard R3 mixed floors (|A|+2 each): naive passes all", f"{p:.1e}")
one = [s for s in ONE_SENTENCE if 34 <= len(s) <= 46]
per = lambda s: max(rank(pad(CAPS) if i == 0 else pad(".?!") if i == len(s) - 1 else pad(STD_FREQ), c) for i, c in enumerate(s))
for b in (12, 14, 15, 16, 18, 20):
    print(f"L2 one-sentence: per-place letters (English freq) pass within {b}: {sum(per(s) + 1 <= b for s in one) / len(one):.0%} (with final check)")
