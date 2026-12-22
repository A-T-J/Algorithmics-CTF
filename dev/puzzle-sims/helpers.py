from collections import Counter
PRINTABLE = "".join(chr(c) for c in range(32, 127))
STD_FREQ = " etaoinshrdlcumwfgypbvkjxqz"
ALPHA_ORDER = "abcdefghijklmnopqrstuvwxyz "
SPACE_FIRST = " abcdefghijklmnopqrstuvwxyz"

def rank(order, c):
    i = order.find(c)
    return i + 1 if i >= 0 else 10**6

def pad(order):
    return order + "".join(c for c in PRINTABLE if c not in order)

def tries_global(order, s):
    full = pad(order)
    return max(rank(full, c) for c in s)

def stats(xs, budgets=(20, 22, 24, 26, 28, 30, 35, 40)):
    xs = sorted(xs)
    n = len(xs)
    p90 = xs[int(0.9 * (n - 1))]
    ok = "  ".join(f"<={b}:{sum(x <= b for x in xs) / n:4.0%}" for b in budgets)
    return f"mean {sum(xs) / n:6.1f}  p90 {p90:4}  worst {xs[-1]:4}  | {ok}"

def by_count(text, keep=lambda c: True):
    cnt = Counter(c for c in text if keep(c))
    return "".join(c for c, _ in sorted(cnt.items(), key=lambda kv: (-kv[1], kv[0])))
