CAPITALS = "TPWSYCGLNADHBEFIJKMOQRUVXZ"
MIDDLE = " etaoinshrdlcumwfgypbvkjxqz"
END = ".?!"

n = vault.LENGTH
code = []
found = []
for i in range(n):
    code.append(" ")
    found.append(False)

def order_for(place):
    if place == 0:
        return CAPITALS
    if place == n - 1:
        return END
    return MIDDLE

for k in range(len(MIDDLE)):
    guess = []
    for i in range(n):
        order = order_for(i)
        if found[i] or k >= len(order):
            guess.append(code[i])
        else:
            guess.append(order[k])
    result = vault.check(guess)
    for i in range(n):
        if result[i] and not found[i]:
            code[i] = guess[i]
            found[i] = True

vault.check(code)
