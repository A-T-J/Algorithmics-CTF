# Temple of the Python

**Pitch:** An explorer's expedition into a lost jungle temple, where a giant stone serpent guards eight carved tablets — and your Python is the key.

## Theme names
| Real thing | Temple name |
|---|---|
| Challenge | Tablet (a chamber on the temple map) |
| Points | Gold (shown as "pts" for clarity) |
| Flag `ALGO{...}` | Relic code |
| Hint | Torch light ("Light a torch · −20 pts") |
| Scoreboard | Hall of Explorers |
| Team | Crew |
| First solve | First Find (torch badge) |
| Locked challenge | Sealed chamber ("Unlocks later") |
| Join screen | The Gate |

## Palette
- Jungle darks: `#081409`, `#0c1d12`, `#12281a`, `#1c3826`
- Moss greens: `#5d8f57`, `#8fc97f`
- Warm stone: `#f2e8cf`, `#e6d8b6`, `#d3c199`, `#a3906a`, `#6d5f42`; ink on stone `#33291a`
- Gold relic accents: `#f2b134`, `#ffd76a`, `#b97e14`
- Torch glow: `#ff8a3d`; friendly "not quite" clay: `#c65f3a`; code teal: `#7fd4c1`

**Fonts:** Cinzel (900/700) for carved headings; Nunito Sans (400–800) for body; Fira Code for code.

## Motion & sound
- Success: two carved stone doors slide apart, a gold relic medallion glows and scales in, "+N gold".
- Torch flames flicker; faint gold fireflies drift; torch-glow pulses on the gate. Hint reveal fades in warm.
- Wrong flag: gentle shake + friendly message, never a harsh error.
- All motion disabled under `prefers-reduced-motion` (doors open instantly).
- Optional sound: low stone rumble + soft chime on solve, crackle on hint. Off by default.

## Why it fits (12–16, beginner Python, Morocco)
Adventure, not horror: warm torchlight and gold feel like a treasure hunt, not a haunted house. The serpent is a friendly guardian and a Python nod. Tablets, maps and crews match how kids already play games; "gold" makes points tangible. Short simple English ("Open the door", "Relic found") suits ESL learners. Jungle-temple stone and glyph patterns read as universal adventure, with a warm earthy palette that feels at home in Agadir.

## Risks
- Light stone cards on dark jungle keep contrast high, but gold-on-stone chips need the darker `#b97e14` border/text (done).
- Cinzel is all-caps-styled; keep it for short headings only, body stays Nunito Sans ≥16px.
- Could feel childish if overdone — no cartoon characters, just carved glyphs and real stone textures.
- Temple map needs horizontal scroll on phones (handled).

## Effort to build properly (Next.js + Tailwind): **Medium**
Mostly static UI: one design system (stone panels, fret borders, chips), a tablet grid, a modal, a scoreboard. The door-slide success and SVG glyph set are custom but small. Real backend (events, teams, flag checks, hint costs, first-solve race) is the usual CTF work, not theme-specific. Estimate: ~3–5 days for the theme layer on top of existing CTF logic.
