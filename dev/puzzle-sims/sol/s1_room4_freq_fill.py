code = []
while len(code) < vault.LENGTH:
    code.append('?')

letters = " etaoinshrdlcumwfgypbvkjxqz"

for letter in letters:
    guess = []
    for c in code:
        if c == '?':
            guess.append(letter)
        else:
            guess.append(c)
    result = vault.check(guess)
    for place, right in enumerate(result):
        if right and code[place] == '?':
            code[place] = letter

vault.check(code)
