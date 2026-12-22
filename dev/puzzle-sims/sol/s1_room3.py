for lock in vault.LOCKS:
    code = []
    while len(code) < lock.LENGTH:
        code.append('?')
    for digit in lock.ALPHABET:
        guess = []
        while len(guess) < lock.LENGTH:
            guess.append(digit)
        result = lock.check(guess)
        for place, right in enumerate(result):
            if right:
                code[place] = digit
    lock.check(code)
    robot.say('Next floor!')
