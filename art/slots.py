"""Cuts the supplied number sheets into one picture per slot.

Usage: python3 art/slots.py   (needs Pillow, and the sheets in art/originals/numbers)
"""
from pathlib import Path
from PIL import Image

SHEETS = ['ivory', 'petal', 'visor', 'thorn', 'cogwork', 'sapphire',
          'vortex', 'starlight', 'console', 'crystal']
SOURCE = Path(__file__).parent / 'originals' / 'numbers'
OUT = Path(__file__).parent.parent / 'public' / 'numbers'
PAD = 3


def pieces(alpha):
    """Left and right edge of every separate piece."""
    solid = alpha.point(lambda a: 255 if a > 60 else 0).resize((alpha.width, 1), Image.BOX).tobytes()
    edges = [x for x in range(1, len(solid)) if (solid[x] > 0) != (solid[x - 1] > 0)]
    return list(zip(edges[::2], edges[1::2]))


def main():
    for name in SHEETS:
        im = Image.open(SOURCE / f'{name}.png')
        alpha = im.getchannel('A')
        found = pieces(alpha)
        assert len(found) == 13, (name, found)
        _, top, _, bottom = alpha.point(lambda a: 255 if a > 40 else 0).getbbox()
        half = max(b - a for a, b in found) // 2 + PAD
        (OUT / name).mkdir(parents=True, exist_ok=True)
        for rank, (a, b) in enumerate(found, 1):
            mid = (a + b) // 2
            im.crop((mid - half, top - PAD, mid + half, bottom + PAD)).save(OUT / name / f'{rank}.webp', quality=82, method=4)
        print(name, half * 2, bottom - top + PAD * 2)


main()
