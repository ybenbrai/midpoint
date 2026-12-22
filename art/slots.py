"""Cuts the supplied number sheets into one picture per slot.

Usage: python3 art/slots.py <folder with the sheets>   (needs Pillow)
"""
import sys
from pathlib import Path
from PIL import Image

SHEETS = {  # id: which copy of the download
    'ivory': '', 'petal': ' (1)', 'visor': ' (2)', 'thorn': ' (3)', 'cogwork': ' (4)', 'sapphire': ' (5)',
    'vortex': ' (6)', 'starlight': ' (7)', 'console': ' (8)', 'crystal': ' (9)',
}
OUT = Path(__file__).parent.parent / 'public' / 'numbers'
PAD = 3


def pieces(alpha):
    """Left and right edge of every separate piece."""
    solid = alpha.point(lambda a: 255 if a > 60 else 0).resize((alpha.width, 1), Image.BOX).tobytes()
    edges = [x for x in range(1, len(solid)) if (solid[x] > 0) != (solid[x - 1] > 0)]
    return list(zip(edges[::2], edges[1::2]))


def main(folder):
    for name, copy in SHEETS.items():
        im = Image.open(Path(folder) / f'Gemini_Generated_Image_8e3543ba65946915{copy}.png')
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


main(sys.argv[1])
