code = []
for i in range(vault.LENGTH):
    code.append("?")

for place in range(vault.LENGTH):
    for c in vault.ALPHABET:
        guess = list(code)
        guess[place] = c
        result = vault.check(guess)
        if result[place]:
            code[place] = c
            break

print(code)
