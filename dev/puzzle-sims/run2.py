import random
from run_solutions import many, rng, Vault, PRINTABLE, COMMON, s1_form, MESSAGES
common = [s for s in COMMON if set(s) <= set(" etaoinshrdlcumwfg")]
many("S1 Hard R4 freq + fill-in, common pool, 20", "sol/s1_room4_freq_fill.py", lambda: Vault(rng.choice(common), PRINTABLE, 20))
many("S1 Hard R4 a-z+space + fill-in, common pool, 20", "sol/s1_room4_alpha_fill.py", lambda: Vault(rng.choice(common), PRINTABLE, 20))
s1n = [s1_form(m) for m in MESSAGES if 34 <= len(m) <= 46]
many("S1 Normal R4 freq + fill-in, 30", "sol/s1_room4_freq_fill.py", lambda: Vault(rng.choice(s1n), PRINTABLE, 30))
many("S1 Easy R4 sticky, vault.ALPHABET (should fail 35)", "sol/s1_room2.py", lambda: Vault(rng.choice(s1n), PRINTABLE, 35, sticky=True))
