"""Prepares the supplied table paintings: a full image, a thumbnail, and the light that moves along its glowing lines.

The first table was painted by art/render.mjs and only gets a thumbnail and its light.

Usage: python3 art/tables.py <folder with the paintings>   (needs Pillow)
"""
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageFilter, ImageOps

G = 'Gemini_Generated_Image_ea14d9803e70e779'
# id: file, then which pixels count as light: hue range (0-255, may wrap), least saturation and brightness
CYAN = ((118, 146), 95, 165)
TABLES = {
    'crimson': (None, ((130, 158), 125, 115)),
    'circuit': (f'{G} (5)', CYAN),
    'dragonbone': (f'{G} (4)', ((222, 18), 125, 165)),
    'brassworks': (f'{G} (3)', ((18, 36), 60, 205)),
    'tidewater': (f'{G} (2)', CYAN),
    'lotus': (f'{G} (1)', CYAN),
    'hive': (G, ((236, 28), 140, 165)),
    'midnight': ('Gemini_Generated_Image_727b204fb1b53cf2', CYAN),
}
PUBLIC = Path(__file__).parent.parent / 'public'
OUT = PUBLIC / 'tables'


def ramp(least, soft=35):
    return lambda v: max(0, min(255, round((v - least) * 255 / soft)))


def main(folder):
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (file, ((lo, hi), sat, bright)) in TABLES.items():
        im = Image.open(Path(folder) / f'{file}.jpeg' if file else PUBLIC / 'art' / 'table.webp').convert('RGB')
        if file:
            im.save(OUT / f'{name}.webp', quality=80, method=6)
        ImageOps.fit(im, (360, 202), Image.LANCZOS).save(OUT / f'{name}-small.webp', quality=80, method=6)
        h, s, v = im.convert('HSV').split()
        inside = (lambda x: 255 if lo <= x <= hi else 0) if lo <= hi else (lambda x: 255 if x >= lo or x <= hi else 0)
        mask = ImageChops.multiply(h.point(inside), ImageChops.multiply(s.point(ramp(sat)), v.point(ramp(bright))))
        mask = mask.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(3))
        light = Image.composite(im, Image.new('RGB', im.size), mask).resize((960, round(960 * im.height / im.width)), Image.LANCZOS)
        # The halo around each line.
        light = ImageChops.screen(light, light.filter(ImageFilter.GaussianBlur(7)).point(lambda x: min(255, round(x * 1.5))))
        light.save(OUT / f'{name}-light.webp', quality=78, method=6)
        print(name, im.size)


main(sys.argv[1])
