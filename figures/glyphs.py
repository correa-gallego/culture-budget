"""One small drawing per calculator, and the icons of the export row.

Each glyph is the result its calculator exists to show, computed by the engine and reduced to a
line. Navy marks what the reader sets there and ink what follows from it, as on the pages.

  carbon      six carbons as one glucose, two glycerols or three ethanols
  design      a plate with its outer ring left empty; one treatment where the shuffle put it
  buffers     a titration, level where the buffer resists; the pH that is set in navy
  stocks      a twofold dilution series, each step half the one before; the stock in navy
  limiting    biomass against nitrogen supplied: it rises until carbon runs out first
  counting    a plate; the colonies are what is entered. Their positions are drawn, not data
  transfer    three cycles at the transfer that adapts fastest (1 : 4.92); the dilutions in navy
  chemostat   biomass and residual substrate against dilution rate, up to washout
  lookup      a formula in navy, the four properties it reaches and the four it does not
  record      nine categories to report; three results close five, the last of them in navy

Writes web/assets/glyphs/ (pages), docs/images/glyphs/ (README, light and dark) and
web/assets/icons/ (one color, used as masks).
"""

import math
import re

import numpy as np

from style import IMAGES, LIGHT, ROOT, THEMES, WEB, engine, number, polyline, svg, write

SIZE = 64
LEFT, RIGHT, TOP, BOTTOM = 7, 57, 12, 52
WEIGHT = 1.9

# The carbon skeletons, in bond lengths.
BUDGET = 6
ROWS = ["glucose", "glycerol", "ethanol"]
STEP = math.cos(math.radians(30))  # bond angle of 120 degrees, bond length 1
RISE = math.sin(math.radians(30))
PITCH = 1.05  # distance between rows, in bond lengths
WIDTH = (BUDGET - 1) * STEP
HEIGHT = RISE + PITCH * (len(ROWS) - 1)


def path(d, color, weight=WEIGHT, extra=""):
    """A stroke with round ends."""
    return (
        f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{weight:g}" '
        f'stroke-linecap="round" stroke-linejoin="round"{extra}/>'
    )


def dot(x, y, r, color):
    """A filled disk."""
    return f'<circle cx="{number(x)}" cy="{number(y)}" r="{r:g}" fill="{color}"/>'


def across(values):
    """Values from their own range to the width of the glyph."""
    v = np.asarray(values, float)
    return LEFT + (v - v.min()) / (v.max() - v.min()) * (RIGHT - LEFT)


def up(values, top):
    """Values from zero to `top` to the height of the glyph."""
    return BOTTOM - np.asarray(values, float) / top * (BOTTOM - TOP)


def chains():
    """For every molecule of every row, the row and the positions of its carbons."""
    carbons = engine()["carbons"]
    for row, name in enumerate(ROWS):
        size = carbons[name]
        if BUDGET % size:
            raise ValueError(f"{name} has {size} carbons, which do not divide {BUDGET}")
        for first in range(0, BUDGET, size):
            yield row, [
                (i * STEP, row * PITCH + (0 if i % 2 else RISE)) for i in range(first, first + size)
            ]


def carbon(theme):
    """One budget of six carbons, as one glucose, two glycerols or three ethanols.

    Skeletons in the notation of organic chemistry, a carbon at every end and every corner. The
    carbons keep their places from row to row and only the bonds between them change. The counts
    come from the engine, and the script stops if a row does not add up to six. Glucose is drawn
    open, as its chain, and not as the ring it mostly forms in water."""
    bond = (RIGHT - LEFT) / WIDTH
    top = (SIZE - HEIGHT * bond) / 2
    return "\n".join(
        path(
            polyline([(LEFT + bond * a, top + bond * b) for a, b in points]),
            theme["own"] if row == 0 else theme["ink"],
            3,
        )
        for row, points in chains()
    )


def stocks(theme):
    steps = np.arange(4)
    x, y = across(steps), up(0.5**steps, 1)
    stems = [
        path(f"M{number(a)} {BOTTOM}V{number(b)}", theme["own"] if i == 0 else theme["ink"])
        + dot(a, b, 2.9, theme["own"] if i == 0 else theme["ink"])
        for i, (a, b) in enumerate(zip(x, y))
    ]
    return "\n".join(stems)


def limiting(theme):
    supply, ceiling = np.array(engine()["limiting"]).T
    x, y = across(supply), up(ceiling, ceiling.max() * 1.5)
    turn = int(np.argmax(ceiling >= ceiling.max() - 1e-9))
    own = turn // 2
    rise = (y[turn] - y[0]) / (x[turn] - x[0])
    reach = x[turn] + (TOP - y[turn]) / rise
    return "\n".join(
        [
            path(
                polyline([(x[turn], y[turn]), (reach, TOP)]),
                theme["soft"],
                1.4,
                ' stroke-dasharray="0.1 3.4"',
            ),
            path(polyline([(x[0], y[0]), (x[turn], y[turn]), (x[-1], y[-1])]), theme["ink"]),
            dot(x[own], y[own], 3.4, theme["own"]),
        ]
    )


def counting(theme):
    """Colonies at random, with centers at least two diameters apart."""
    rng = np.random.default_rng(4)
    radius, colony, placed = 25, 2.1, []
    while len(placed) < 13:
        r, t = (radius - 5.5) * math.sqrt(rng.random()), 2 * math.pi * rng.random()
        point = (32 + r * math.cos(t), 32 + r * math.sin(t))
        if all(math.dist(point, other) > 4 * colony for other in placed):
            placed.append(point)
    ring = (
        f'<circle cx="32" cy="32" r="{radius}" fill="none" stroke="{theme["ink"]}" '
        f'stroke-width="{WEIGHT}"/>'
    )
    return "\n".join([ring] + [dot(x, y, colony, theme["own"]) for x, y in placed])


def transfer(theme):
    fold, cycles = engine()["transfer"]["fold"], 3
    span = (RIGHT - LEFT) / cycles
    t = np.linspace(0, 1, 25)
    size = fold**t / fold
    out = []
    for c in range(cycles):
        x, y = LEFT + span * (c + t), up(size, 1.0)
        out.append(path(polyline(list(zip(x, y))), theme["ink"]))
        if c < cycles - 1:
            out.insert(0, path(f"M{number(x[-1])} {number(y[-1])}V{number(y[0])}", theme["own"]))
    return "\n".join(out)


def chemostat(theme):
    data = engine()["chemostat"]
    rate, biomass, residual = np.array(data["curve"]).T
    x = across(rate)
    own = 0.52 * data["critical"]
    at = float(np.interp(own, rate, x))
    level = up(np.interp(own, rate, biomass), biomass.max() * 1.25)
    return "\n".join(
        [
            path(polyline(list(zip(x, up(residual, data["feed"])))), theme["soft"], 1.4),
            path(polyline(list(zip(x, up(biomass, biomass.max() * 1.25)))), theme["ink"]),
            path(f"M{number(at)} {BOTTOM}V{TOP}", theme["own"], 1.4),
            dot(at, level, 3.4, theme["own"]),
        ]
    )


def design(theme):
    """A 48-well plate seen from above, at the engine's own randomized layout.

    Three facts and no more: the plate, with the corner cut at A1 that every plate has; the outer
    ring left empty, which is the blank margin inside the outline; and one treatment, in navy, in
    the wells the shuffle gave it. The other treatments are only positions, so they are points."""
    data = engine()["design"]
    rows, columns = data["rows"], data["columns"]
    pitch = (RIGHT - LEFT) / columns
    height = pitch * rows
    top, cut, round_ = (SIZE - height) / 2, 5.5, 2.5
    foot = top + height
    plate = (
        f"M{LEFT + cut} {number(top)}H{RIGHT - round_}"
        f"q{round_} 0 {round_} {round_}V{number(foot - round_)}"
        f"q0 {round_} -{round_} {round_}H{LEFT + round_}"
        f"q-{round_} 0 -{round_} -{round_}V{number(top + cut)}Z"
    )
    marked = min(t for _, _, t in data["wells"] if t)
    out = [path(plate, theme["ink"])]
    for row, column, treatment in data["wells"]:
        if treatment is None:
            continue
        x, y = LEFT + pitch * (column + 0.5), top + pitch * (row + 0.5)
        own = treatment == marked
        out.append(dot(x, y, 2.4 if own else 1.05, theme["own"] if own else theme["ink"]))
    return "\n".join(out)


def buffers(theme):
    """A titration: pH against the base added, for acetate at the ionic strength of a medium.

    Steep where nothing resists and nearly level around the apparent pKa, which is all a buffer
    does. The base is the engine's capacity summed over pH, since capacity is base per unit of
    pH. The pH in navy is the one that resists most."""
    ph, _, capacity = np.array(engine()["buffers"]["curve"], float).T
    peak = int(np.argmax(np.where((ph > 3.5) & (ph < 6.5), capacity, 0)))
    near = np.abs(ph - ph[peak]) <= 2.25
    base = np.cumsum(capacity[near])
    x, y = across(base), BOTTOM - (across(ph[near]) - LEFT) / (RIGHT - LEFT) * (BOTTOM - TOP)
    at = int(np.argmin(np.abs(ph[near] - ph[peak])))
    return "\n".join(
        [
            path(f"M{LEFT} {number(y[at])}H{RIGHT}", theme["own"], 1.4),
            path(polyline(list(zip(x, y))), theme["ink"]),
            dot(x[at], y[at], 3.4, theme["own"]),
        ]
    )


# What the Lookup page can say of any compound, and what it reports as missing.
FOLLOWS = ["molar mass", "carbon atoms", "degree of reduction", "dissolved particles"]
MISSING = ["pKa", "solubility", "density", "purity"]

# The categories that three calculators fill, as each declares them in src/core/documents.ts.
# No calculator fills more than two.
KEPT = {
    "equal-carbon-media": ["media-components", "media-properties"],
    "experimental-design": ["container-geometry", "media-components"],
    "serial-transfer": ["time", "inoculum"],
}


def circle(x, y, r, color, weight=1.4):
    """An open circle, which on the pages is the mark of what is missing."""
    return (
        f'<circle cx="{number(x)}" cy="{number(y)}" r="{r:g}" fill="none" '
        f'stroke="{color}" stroke-width="{weight:g}"/>'
    )


def lookup(theme):
    """A formula and the edge of what it determines.

    Four properties follow from it and are reached. Four are measured or not known at all, and
    no line goes to them. They keep their places, because the page names what it lacks."""
    reach, every = 22, FOLLOWS + MISSING
    lines, ends = [], []
    for i, name in enumerate(every):
        angle = math.pi * (2 * (i + 0.5) / len(every) - 1)
        x, y = 32 + reach * math.cos(angle), 32 + reach * math.sin(angle)
        if name in FOLLOWS:
            lines.append(path(f"M32 32L{number(x)} {number(y)}", theme["ink"]))
            ends.append(dot(x, y, 3, theme["ink"]))
        else:
            ends.append(circle(x, y, 2.5, theme["soft"]))
    return "\n".join(lines + ends + [dot(32, 32, 4.4, theme["own"])])


def record(theme):
    """The nine categories of the reporting standard as one ring, closed as far as results do.

    An arc is heavy once a result fills it. The two in navy are the last result kept, and they
    are two because that is the most any calculator gives. The ring does not close, because the
    rest is for the reader to write down. The order is that of the standard."""
    source = (ROOT / "src" / "core" / "reporting.ts").read_text()
    union = re.search(r"type MieoCategory =(.*?);", source, re.S).group(1)
    categories = re.findall(r"'([a-z-]+)'", union)
    filled = {name for names in KEPT.values() for name in names}
    if len(categories) != 9 or not filled <= set(categories):
        raise ValueError("the categories of the standard changed; redraw the record")
    last = list(KEPT.values())[-1]
    radius, step, gap = 23, 360 / len(categories), 6.5
    out = []
    for i, name in enumerate(categories):
        a, b = (math.radians(step * i - 90 + d) for d in (gap, step - gap))
        (x0, y0), (x1, y1) = (
            (32 + radius * math.cos(t), 32 + radius * math.sin(t)) for t in (a, b)
        )
        out.append(
            path(
                f"M{number(x0)} {number(y0)}"
                f"A{radius} {radius} 0 0 1 {number(x1)} {number(y1)}",
                theme["own"] if name in last else theme["ink"] if name in filled else theme["soft"],
                3.8 if name in filled else 1.2,
            )
        )
    return "\n".join(out)


GLYPHS = {
    "carbon": carbon,
    "design": design,
    "buffers": buffers,
    "stocks": stocks,
    "limiting": limiting,
    "counting": counting,
    "transfer": transfer,
    "chemostat": chemostat,
    "lookup": lookup,
    "record": record,
}

# Sixteen units square, strokes of 1.3 on half units, so they stay sharp beside 14 px text.
ICONS = {
    "copy": "M5.5 5.5H13.5V13.5H5.5ZM10.5 5.5V2.5H2.5V10.5H5.5",
    "download": "M8 2V10.2M4.7 7L8 10.3L11.3 7M2.5 13.5H13.5",
    "add": "M8 3V13M3 8H13",
    "remove": "M4.2 4.2L11.8 11.8M11.8 4.2L4.2 11.8",
    "done": "M3 8.6L6.4 12L13 4.6",
    "upload": "M8 10.3V2.1M4.7 5.3L8 2L11.3 5.3M2.5 13.5H13.5",
    "keep": "M4.5 2.5H11.5V13.5L8 10.6L4.5 13.5Z",
    "print": "M4.5 6V2.5H11.5V6M4.5 11.5H2.5V6H13.5V11.5H11.5M4.5 9.5H11.5V13.5H4.5Z",
}


def main():
    for name, draw in GLYPHS.items():
        write(WEB / "glyphs" / f"{name}.svg", svg(SIZE, SIZE, draw(LIGHT)))
        for theme_name, theme in THEMES.items():
            write(IMAGES / "glyphs" / f"{name}-{theme_name}.svg", svg(SIZE, SIZE, draw(theme)))
    for name, d in ICONS.items():
        write(WEB / "icons" / f"{name}.svg", svg(16, 16, path(d, "#000", 1.3)))


if __name__ == "__main__":
    main()
