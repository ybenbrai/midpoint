"""Cuts the sheet of rank masks into one picture per rank.

Usage: python3 art/ranks.py   (needs Pillow, and art/originals/ranks.png)
"""
from pathlib import Path
from PIL import Image

RANKS = ['wood', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'master', 'grandmaster', 'legend', 'nightmare']
HERE = Path(__file__).parent
OUT = HERE.parent / 'public' / 'ranks'
FIRST, STEP, TOP, BOTTOM = 169, 264.7, 552, 924  # centre of the first mask, distance to the next, and the rows above the names

OUT.mkdir(parents=True, exist_ok=True)
sheet = Image.open(HERE / 'originals' / 'ranks.png')
for i, name in enumerate(RANKS):
    mid = FIRST + STEP * i
    box = sheet.crop((round(mid - STEP / 2), TOP, round(mid + STEP / 2), BOTTOM))
    alpha = box.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
    print(name, box.size, alpha)
    box.save(OUT / f'{name}.webp', quality=86, method=6)
