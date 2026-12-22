code = []
while len(code) < vault.LENGTH:
    code.append('?')

place = 0
while place < vault.LENGTH:
    for letter in vault.ALPHABET:
        guess = []
        while len(guess) < vault.LENGTH:
            guess.append('?')
        guess[place] = letter
        result = vault.check(guess)
        if result[place]:
            code[place] = letter
    place = place + 1

vault.check(code)
print(code)
