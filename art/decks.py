"""Cuts the supplied deck sheets into cards and avatars.

Usage: python3 art/decks.py <folder with the sheets>   (needs Pillow)
Each sheet is 2720x1530: A-7 on the first row, 8-K and the Joker on the second.
"""
import sys
from pathlib import Path
from PIL import Image

A, B = 'Gemini_Generated_Image_6e6a726036b8547f', 'Gemini_Generated_Image_23c4de611a8d3fbe'
# id: file, then rough left edge, card width, distance between cards, and top/bottom of each row
SHEETS = {
    'gilded': (f'{A} (4)', 106, 326, 363.8, (239, 727), (801, 1310)),
    'wildwood': (f'{A} (3)', 86, 333, 369.4, (215, 741), (793, 1336)),
    'pharaoh': (f'{A} (2)', 164, 311, 346.7, (280, 747), (783, 1251)),
    'frost': (f'{A} (1)', 82, 333, 370.4, (231, 732), (798, 1314)),
    'clockwork': (A, 105, 328, 363.8, (253, 743), (788, 1285)),
    'cathedral': (f'{B} (4)', 105, 326, 364, (186, 737), (793, 1378)),
    'jade': (f'{B} (3)', 73, 338, 372.5, (213, 741), (791, 1344)),
    'celestial': (f'{B} (2)', 133, 321, 355.6, (225, 748), (784, 1320)),
    'neon': (f'{B} (1)', 106, 323, 364, (229, 737), (793, 1310)),
    'ember': (B, 52, 341, 379.3, (227, 734), (798, 1316)),
    'luminary': ('Gemini_Generated_Image_7b142cb9964acdd0', 131, 325, 355.6, (217, 746), (783, 1344)),
}
SIZE = (320, 499)  # 5:7.8, close to the average of the sheets
# Square around each face, as centre x, centre y and side, in card widths / heights / widths
FACE = {
    'default': (.5, .23, .56), 'gilded': (.5, .235, .56), 'gilded-0': (.5, .26, .6),
    'wildwood': (.5, .30, .62), 'wildwood-12': (.5, .33, .62), 'wildwood-13': (.5, .33, .64), 'wildwood-0': (.53, .37, .66),
    'frost-0': (.5, .43, .72), 'celestial': (.5, .30, .58), 'celestial-0': (.52, .32, .6),
    'neon': (.5, .27, .6), 'neon-0': (.5, .44, .8),
}
OUT = Path(__file__).parent.parent / 'public' / 'decks'


def edge(im, guess, lo, hi, vertical):
    """The strongest step in brightness within a few pixels of the guess, averaged along the edge."""
    g = round(guess)
    box = (g - 9, lo, g + 10, hi) if vertical else (lo, g - 9, hi, g + 10)
    strip = im.crop(box).resize((19, 1) if vertical else (1, 19), Image.BOX)
    px = [sum(p) for p in strip.getdata()]
    steps = [abs(px[i + 1] - px[i]) for i in range(18)]
    return g - 9 + max(range(18), key=lambda i: steps[i] - abs(i - 9) * .15) + 1


def main(folder):
    for deck, (file, left, width, pitch, *rows) in SHEETS.items():
        im = Image.open(Path(folder) / f'{file}.jpeg').convert('RGB')
        out = OUT / deck
        out.mkdir(parents=True, exist_ok=True)
        for i in range(14):
            rank = (i + 1) % 14  # the Joker is 0, as in the engine
            x, (top, bottom) = left + pitch * (i % 7), rows[i // 7]
            x0, x1 = (edge(im, v, top + 60, bottom - 60, True) for v in (x, x + width))
            y0, y1 = (edge(im, v, round(x) + 60, round(x + width) - 60, False) for v in (top, bottom))
            if abs((x1 - x0) - width) > 9 or abs((y1 - y0) - (bottom - top)) > 9:
                print(deck, rank, 'odd size', x1 - x0, y1 - y0, 'expected', width, bottom - top)
            card = im.crop((x0 + 1, y0 + 1, x1 - 1, y1 - 1))
            card.resize(SIZE, Image.LANCZOS).save(out / f'{rank}.webp', quality=82, method=6)
            if rank in (0, 11, 12, 13):
                cx, cy, side = FACE.get(f'{deck}-{rank}', FACE.get(deck, FACE['default']))
                w, h = card.size
                s = side * w / 2
                box = [round(v) for v in (cx * w - s, cy * h - s, cx * w + s, cy * h + s)]
                card.crop(box).resize((192, 192), Image.LANCZOS).save(out / f'face-{rank}.webp', quality=82, method=6)


main(sys.argv[1])
