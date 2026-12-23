"""Makes the rank progress bars: the frame, and the shape of the channel that the liquid fills.

Usage: python3 art/bars.py   (needs Pillow, and one picture per rank in art/originals/bars)
"""
from multiprocessing import Pool
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

RANKS = ['wood', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'master', 'grandmaster', 'legend', 'nightmare']
HERE = Path(__file__).parent
OUT = HERE.parent / 'public' / 'ranks'
BOX = (60, 400, 2660, 1050)      # the same crop for all, so every bar lines up
CHANNEL = (490, 694, 2480, 836)  # the channel lies inside this
WIDTH = 1200

NEAR = (440, 640, 2530, 890)     # the channel with some room around it


def cut(name):
    im = Image.open(HERE / 'originals' / 'bars' / f'{name}.png').convert('RGBA')
    # The channel is dark, with a bright rim around it. Spread out from its middle until the rim.
    r, g, b, _ = im.split()
    bright = ImageChops.lighter(ImageChops.lighter(r, g), b)
    middle = sorted(bright.getpixel((x, y)) for x in range(700, 2300, 20) for y in range(745, 790, 5))
    limit = middle[len(middle) * 95 // 100] + (35 if name in ('diamond', 'grandmaster') else 14)
    dark = bright.point(lambda v: 255 if v <= limit else 0).filter(ImageFilter.MinFilter(3))
    fence = Image.new('L', im.size, 0)
    fence.paste(dark.crop(CHANNEL), CHANNEL[:2])
    for x in range(620, 2400, 20):
        if fence.getpixel((x, 765)) == 255:
            ImageDraw.floodfill(fence, (x, 765), 128)
    shape = fence.point(lambda v: 255 if v == 128 else 0)
    shape, whole = shape.crop(NEAR), shape
    # Close small gaps, cut off thin leaks along the rim, then soften the edge a little.
    shape = shape.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9))
    shape = shape.filter(ImageFilter.MinFilter(25)).filter(ImageFilter.MaxFilter(27)).filter(ImageFilter.GaussianBlur(2))
    whole.paste(shape, NEAR[:2])
    size = (WIDTH, round(WIDTH * (BOX[3] - BOX[1]) / (BOX[2] - BOX[0])))
    small = whole.crop(BOX).resize(size, Image.LANCZOS)
    im.crop(BOX).resize(size, Image.LANCZOS).save(OUT / f'{name}-bar.webp', quality=84, method=6)
    x0, y0, x1, y1 = small.point(lambda v: 255 if v > 40 else 0).getbbox()
    white = Image.new('RGBA', size, (255, 255, 255, 0))
    white.putalpha(small)
    white.crop((x0, y0, x1, y1)).save(OUT / f'{name}-fill.webp', quality=80, method=6)
    # Where the channel sits on the frame, for CHANNELS in src/ui/RankBar.tsx: left, top, width, height in %.
    spots = (x0 / size[0], y0 / size[1], (x1 - x0) / size[0], (y1 - y0) / size[1])
    return (f"  {name}: [{', '.join(str(round(v * 100, 2)) for v in spots)}],")


if __name__ == '__main__':
    with Pool(3) as pool:
        print('\n'.join(pool.imap(cut, RANKS)))
