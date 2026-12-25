"""The logo: a culture seen from above, and its budget divided.

A disk cut into three bands of equal area. The first is whole, the second is in halves and the third
in thirds, so the same amount is spent three ways. Every calculator of the project asks some form of
that question, whether the amount is carbon, nitrogen, wells of a plate or generations. The whole is
navy, as what the reader sets is on the pages, and what follows from it is ink.

The cuts are found by bisection on the area of the disk, before the gaps are taken out. The disk is
turned by 28 degrees, which keeps it from reading as a wall of bricks.

Writes the symbol, the banner of the README, the card for link previews and the logo of the contents
page. mark.py makes the small sizes from the same pieces.
"""

import math

from style import IMAGES, LIGHT, SANS, SERIF, THEMES, WEB, number, outlines, svg, write

TURN = -28  # degrees; negative is counterclockwise on the page
GAP, CORNER = 0.15, 0.055  # in radii
ROWS = (1, 2, 3)


def bisect(f, low, high):
    """Where an increasing function crosses zero."""
    for _ in range(60):
        middle = (low + high) / 2
        low, high = (middle, high) if f(middle) < 0 else (low, middle)
    return (low + high) / 2


def area(x, top, foot, steps=2000):
    """Area of the unit disk left of x between two heights, by the midpoint rule."""
    h = (foot - top) / steps
    total = 0.0
    for i in range(steps):
        half = math.sqrt(max(0.0, 1 - (top + (i + 0.5) * h) ** 2))
        total += max(0.0, min(x, half) + half)
    return total * h


def cells(rows=ROWS):
    """Row and bounds of every piece: rows of equal area, each in equal parts."""
    segment = lambda t: t * math.sqrt(1 - t * t) + math.asin(t) + math.pi / 2  # noqa: E731
    cut = [bisect(lambda t, k=k: segment(t) - math.pi * k / len(rows), -1, 1) for k in range(1, len(rows))]
    heights = [-1, *cut, 1]
    for row, parts in enumerate(rows):
        top, foot = heights[row], heights[row + 1]
        share = math.pi / len(rows) / parts
        xs = [-1, *(bisect(lambda x, k=k: area(x, top, foot) - share * k, -1, 1) for k in range(1, parts)), 1]
        for part in range(parts):
            yield row, xs[part], xs[part + 1], top, foot


def outline(x0, x1, y0, y1, radius):
    """Path of a rectangle where it lies inside a circle, with true arcs where it does not."""
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    runs = []
    for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
        dx, dy = bx - ax, by - ay
        a, b, c = dx * dx + dy * dy, 2 * (ax * dx + ay * dy), ax * ax + ay * ay - radius * radius
        root = b * b - 4 * a * c
        if root <= 0:
            continue
        t0 = max(0.0, (-b - math.sqrt(root)) / (2 * a))
        t1 = min(1.0, (-b + math.sqrt(root)) / (2 * a))
        if t1 - t0 > 1e-9:
            runs.append(((ax + dx * t0, ay + dy * t0), (ax + dx * t1, ay + dy * t1)))
    turn = math.radians(TURN)

    def at(point):
        x, y = point
        return (
            f"{number(x * math.cos(turn) - y * math.sin(turn))} "
            f"{number(x * math.sin(turn) + y * math.cos(turn))}"
        )

    data = f"M{at(runs[0][0])}"
    for i, (_, end) in enumerate(runs):
        data += f"L{at(end)}"
        following = runs[(i + 1) % len(runs)][0]
        if math.dist(end, following) > 1e-6:
            data += f"A{number(radius)} {number(radius)} 0 0 1 {at(following)}"
    return data + "Z"


def pieces(radius, rows=ROWS, gap=GAP, corner=CORNER):
    """Row and path of every piece, about the origin. Each is drawn smaller by the radius of its
    corners and then stroked with twice that, which is what rounds them."""
    inset = gap / 2 + corner
    for row, x0, x1, y0, y1 in cells(rows):
        inner = [
            -2 if x0 == -1 else x0 + inset,
            2 if x1 == 1 else x1 - inset,
            -2 if y0 == -1 else y0 + inset,
            2 if y1 == 1 else y1 - inset,
        ]
        yield row, outline(*(radius * v for v in inner), radius * (1 - corner))


def symbol(cx, cy, radius, theme, **shape):
    """The disk centered on a point."""
    stroke = number(2 * radius * shape.get("corner", CORNER))
    paths = {theme["own"]: "", theme["ink"]: ""}
    for row, data in pieces(radius, **shape):
        paths[theme["own"] if row == 0 else theme["ink"]] += data
    body = "".join(
        f'<path d="{data}" fill="{color}" stroke="{color}"/>' for color, data in paths.items()
    )
    return (
        f'<g transform="translate({number(cx)} {number(cy)})" stroke-width="{stroke}" '
        f'stroke-linejoin="round">{body}</g>'
    )


def line(text, x, y, size, face, color, tracking=0.0):
    """One line of text as outlines. Returns the element and its width."""
    data, width = outlines(text, x, y, size, face, tracking)
    return f'<path d="{data}" fill="{color}"/>', width


def lockup(theme, name_size, x, y):
    """Symbol and name side by side. The disk is a little taller than the ascender and centered on
    the lowercase and the ascender together, as a round letter would be."""
    radius = 0.47 * name_size
    mark = symbol(x + radius, y - 0.36 * name_size, radius, theme)
    start = x + 2 * radius + 0.3 * name_size
    name, width = line("culture-budget", start, y, name_size, SERIF, theme["ink"], -0.015)
    return f"{mark}\n{name}", start + width - x


def banner(theme):
    """The head of the README, on a transparent ground."""
    body, width = lockup(theme, 104, 4, 96)
    return svg(width + 8, 128, body, "culture-budget")


def card():
    """The link preview, 1280 by 640, with the 40 px margin GitHub asks for."""
    theme, x = LIGHT, 118
    body, _ = lockup(theme, 120, x, 318)
    first, _ = line(
        "Calculators for designing", x, 424, 36, SANS, theme["muted"], -0.005
    )
    second, _ = line(
        "microbial growth experiments", x, 474, 36, SANS, theme["muted"], -0.005
    )
    ground = f'<rect width="1280" height="640" fill="{theme["ground"]}"/>'
    return svg(1280, 640, "\n".join([ground, body, first, second]), "culture-budget")


def main():
    for name, theme in THEMES.items():
        write(IMAGES / f"logo-{name}.svg", svg(200, 200, symbol(100, 100, 88, theme), "culture-budget"))
        write(IMAGES / f"banner-{name}.svg", banner(theme))
    write(IMAGES / "social-card.svg", card())
    # In the colors of paper only: the site is light by design, and a drawing that followed a dark
    # system would be pale on a pale page.
    write(WEB / "logo.svg", svg(200, 200, symbol(100, 100, 100, LIGHT), "culture-budget"))


if __name__ == "__main__":
    main()
