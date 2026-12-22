letters = 'abcdefghijklmnopqrstuvwxyz '

code = []
while len(code) < vault.LENGTH:
    code.append('?')

for letter in letters:
    guess = []
    while len(guess) < vault.LENGTH:
        guess.append(letter)
    result = vault.check(guess)
    for place, right in enumerate(result):
        if right:
            code[place] = letter

vault.check(code)
