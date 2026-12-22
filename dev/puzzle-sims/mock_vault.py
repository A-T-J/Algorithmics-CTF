"""A stand-in vault to run the student solutions from the plan and count their tries."""
import random, sys
PRINTABLE = [chr(c) for c in range(32, 127)]
DIGITS = list("0123456789")
UPPER_DIGITS = list("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
LETTERS_DIGITS = list("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")

class Alarm(Exception): pass

class Lock:
    def __init__(self, secret, alphabet, max_tries=None, sticky=False):
        self._s, self.ALPHABET, self.LENGTH = secret, list(alphabet), len(secret)
        self.MAX_TRIES, self.tries, self.is_open, self._sticky = max_tries, 0, False, sticky
        self._seen = [False] * len(secret)
    def check(self, guess):
        guess = list(guess)
        if len(guess) != self.LENGTH:
            raise ValueError(f"The keypad has {self.LENGTH} places, your guess has {len(guess)}.")
        if self.is_open:
            return [True] * self.LENGTH
        if self.MAX_TRIES is not None and self.tries >= self.MAX_TRIES:
            raise Alarm("ALARM")
        self.tries += 1
        res = [g == s for g, s in zip(guess, self._s)]
        self._seen = [a or b for a, b in zip(self._seen, res)]
        if all(res) or (self._sticky and all(self._seen)):
            self.is_open = True
        return res

class Vault(Lock):
    def __init__(self, secret, alphabet, max_tries=None, locks=None, words=None, sticky=False):
        super().__init__(secret, alphabet, max_tries, sticky)
        self.LOCKS, self.WORDS = locks or [], words

class Robot:
    def __getattr__(self, name):
        return lambda *a: None

def run(path, vault):
    src = open(path, encoding="utf-8").read()
    g = {"vault": vault, "robot": Robot(), "print": lambda *a, **k: None}
    try:
        exec(compile(src, path, "exec"), g)
    except Alarm:
        return "ALARM"
    if vault.LOCKS:
        return ("open" if all(l.is_open for l in vault.LOCKS) else "SHUT", sum(l.tries for l in vault.LOCKS), max(l.tries for l in vault.LOCKS))
    return ("open" if vault.is_open else "SHUT", vault.tries)
