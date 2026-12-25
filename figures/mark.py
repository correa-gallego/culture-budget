"""The logo at the sizes of a browser.

The disk of logo.py keeps its three bands down to about 24 pixels. Below that the gaps close, so the
smallest cut has two bands, one whole and one in halves, with wider gaps. It is the same disk at the
same turn, saying the same thing with fewer pieces.

Writes web/assets/favicon.svg (chooses the cut by the size it is drawn at, and follows the light or
dark scheme of the browser), web/favicon.ico (16 in the small cut, 32 and 48 in the full one, for
browsers that ask for that name), web/assets/mark.svg (one color, the mask of the navigation capsule)
and web/assets/apple-touch-icon.png (on the paper of the site).
"""

import math
import re

from PIL import Image, ImageDraw

from logo import pieces
from style import DARK, LIGHT, ROOT, WEB, number, write

SMALL = {"rows": (1, 2), "gap": 0.24, "corner": 0.06}
FULL = {"rows": (1, 2, 3), "gap": 0.17, "corner": 0.055}


def group(cut, radius, name=None, color=None):
    """The pieces as an SVG group, painted by class or all in one color."""
    out = "".join(
        (f'<path fill="{color}" stroke="{color}" d="{d}"/>' if color else
         f'<path class="{"own" if row == 0 else "ink"}" d="{d}"/>')
        for row, d in pieces(radius, **cut)
    )
    label = f' id="{name}"' if name else ""
    return (
        f'<g{label} stroke-width="{number(2 * radius * cut["corner"])}" '
        f'stroke-linejoin="round">{out}</g>'
    )


def favicon():
    def scheme(theme):
        return f'.own{{color:{theme["own"]}}}.ink{{color:{theme["ink"]}}}'

    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100">\n'
        "<title>culture-budget</title>\n"
        f"<style>{scheme(LIGHT)}path{{fill:currentColor;stroke:currentColor}}#full{{display:none}}"
        "@media(min-width:24px){#small{display:none}#full{display:inline}}"
        f"@media(prefers-color-scheme:dark){{{scheme(DARK)}}}</style>\n"
        f'{group(SMALL, 50, "small")}\n{group(FULL, 50, "full")}\n</svg>\n'
    )


def polygon(data, steps=48):
    """The points of a path of logo.outline, its arcs about the origin sampled."""
    points = []
    for letter, body in re.findall(r"([MLA])([^MLAZ]*)", data):
        values = [float(v) for v in body.split()]
        if letter == "A":
            (x0, y0), (x1, y1), r = points[-1], values[-2:], values[0]
            start, end = math.atan2(y0, x0), math.atan2(y1, x1)
            end += 2 * math.pi if end < start else 0
            points += [
                (r * math.cos(start + (end - start) * i / steps), r * math.sin(start + (end - start) * i / steps))
                for i in range(1, steps + 1)
            ]
        else:
            points.append(tuple(values[-2:]))
    return points


def raster(size, cut, share=1.0, ground=None):
    """The cut as pixels, drawn eight times larger and reduced."""
    k = 8
    full = size * k
    radius = full * share / 2
    image = Image.new("RGBA", (full, full), ground or (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    corner = radius * cut["corner"]
    for row, data in pieces(radius, **cut):
        color = LIGHT["own"] if row == 0 else LIGHT["ink"]
        points = [(x + full / 2, y + full / 2) for x, y in polygon(data)]
        draw.polygon(points, fill=color)
        draw.line([*points, points[0]], fill=color, width=round(2 * corner), joint="curve")
        for x, y in points:
            draw.ellipse((x - corner, y - corner, x + corner, y + corner), fill=color)
    return image.resize((size, size), Image.Resampling.BOX)


def main():
    write(WEB / "favicon.svg", favicon())
    write(
        WEB / "mark.svg",
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100">'
        f'{group(FULL, 50, color="#000")}</svg>\n',
    )
    touch = WEB / "apple-touch-icon.png"
    raster(180, FULL, 0.62, LIGHT["ground"]).convert("RGB").save(touch)
    ico = WEB.parent / "favicon.ico"
    raster(48, FULL).save(
        ico, sizes=[(16, 16), (32, 32), (48, 48)], append_images=[raster(16, SMALL), raster(32, FULL)]
    )
    for path in (touch, ico):
        print(f"  {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
