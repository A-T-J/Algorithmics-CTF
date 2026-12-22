for letter in vault.ALPHABET:
    guess = []
    while len(guess) < vault.LENGTH:
        guess.append(letter)
    vault.check(guess)
