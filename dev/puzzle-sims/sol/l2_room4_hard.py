n = vault.LENGTH
words = vault.WORDS                 # ADAM's words, most used first

# Try 1: spaces everywhere. The places that light up are the gaps between words.
guess = []
for i in range(n):
    guess.append(" ")
result = vault.check(guess)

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
    result = vault.check(guess)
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
