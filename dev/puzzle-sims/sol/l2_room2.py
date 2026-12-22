def crack(length, alphabet, check):
    code = []
    for i in range(length):
        code.append(None)
    found = 0
    for c in alphabet:
        guess = []
        for i in range(length):
            if code[i] == None:
                guess.append(c)
            else:
                guess.append(code[i])
        result = check(guess)
        for i in range(length):
            if result[i] and code[i] == None:
                code[i] = c
                found += 1
        if found == length:
            break
    return code

print(crack(vault.LENGTH, vault.ALPHABET, vault.check))
