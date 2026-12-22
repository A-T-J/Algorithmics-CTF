def crack(lock):
    code = []
    for i in range(lock.LENGTH):
        code.append(None)
    found = 0
    for c in lock.ALPHABET:
        guess = []
        for i in range(lock.LENGTH):
            if code[i] == None:
                guess.append(c)
            else:
                guess.append(code[i])
        result = lock.check(guess)
        for i in range(lock.LENGTH):
            if result[i] and code[i] == None:
                code[i] = c
                found += 1
        if found == lock.LENGTH:
            break
    return code

for lock in vault.LOCKS:
    lock.check(crack(lock))
