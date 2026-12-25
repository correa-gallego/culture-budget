"""What every drawing of the repository shares: colors, faces, SVG output and the layout check.

Color. One rule, the same as on the pages: what the reader sets is navy, what follows from it is
ink. Grays are context. On dark grounds the two are exchanged for their light equivalents.

Type. Roboto Serif Light for the name of the project and Inter for every label, from figures/fonts
(SIL Open Font License). All text is exported as outlines, so a drawing looks the same on GitHub as
here and needs no font installed.

Data. Nothing here computes chemistry or kinetics. The values come from engine.json, written by
scripts/figure-data.ts from the engine the calculators run on.
"""

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.font_manager import FontProperties
from matplotlib.path import Path as MplPath
from matplotlib.textpath import TextPath

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
WEB = ROOT / "web" / "assets"
IMAGES = ROOT / "docs" / "images"

SERIF = FontProperties(fname=HERE / "fonts" / "RobotoSerif-Light.ttf")
SANS = FontProperties(fname=HERE / "fonts" / "Inter-Text.ttf")
SANS_MEDIUM = FontProperties(fname=HERE / "fonts" / "Inter-Medium.ttf")
for file in sorted((HERE / "fonts").glob("*.ttf")):
    font_manager.fontManager.addfont(str(file))

LIGHT = {
    "ground": "#f0f0f0",
    "ink": "#1e1e1e",
    "own": "#1b4b9c",
    "muted": "#636363",
    "soft": "#868686",
    "rule": "#dadada",
}
DARK = {
    "ground": "#0d1117",
    "ink": "#ececec",
    "own": "#8ab0f2",
    "muted": "#a2a2a2",
    "soft": "#858585",
    "rule": "#333842",
}
LETTER = {MplPath.MOVETO: "M", MplPath.LINETO: "L", MplPath.CURVE3: "Q", MplPath.CURVE4: "C"}
THEMES = {"light": LIGHT, "dark": DARK}


def engine():
    """Values computed by the engine for the drawings."""
    return json.loads((HERE / "engine.json").read_text())


def number(value):
    """A coordinate with at most two decimals and no trailing zeros."""
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return "0" if text == "-0" else text


def polyline(points):
    """Path data through the points, in order."""
    return "M" + "L".join(f"{number(x)} {number(y)}" for x, y in points)


def outlines(text, x, y, size, face, tracking=0.0):
    """Path data of a line of text with its baseline starting at (x, y), and its width.

    tracking is in ems. Set glyph by glyph only when it is not zero, so kerning is kept."""
    parts, cursor = [], 0.0
    for piece in list(text) if tracking else [text]:
        if not piece.isspace():
            parts.append((TextPath((0, 0), piece, size=size, prop=face), cursor))
        cursor += _advance(piece, size, face) + tracking * size
    data = []
    for path, shift in parts:
        for vertices, code in path.iter_segments(curves=True, simplify=False):
            pairs = [(x + shift + vx, y - vy) for vx, vy in vertices.reshape(-1, 2)]
            if code == MplPath.CLOSEPOLY:
                data.append("Z")
                continue
            letter = LETTER[code]
            data.append(letter + " ".join(f"{number(a)} {number(b)}" for a, b in pairs))
    return "".join(data), cursor - tracking * size


def _advance(text, size, face):
    """Advance width of a string, kerning included, at the given size."""
    font = font_manager.get_font(face.get_file())
    font.set_size(100, 72)
    font.set_text(text, 0.0)
    return font.get_width_height()[0] / 64 * size / 100


def svg(width, height, body, title=None):
    """A complete SVG document. title names the drawing for a screen reader."""
    head = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {number(width)} {number(height)}" '
        f'width="{number(width)}" height="{number(height)}"'
    )
    if title is None:
        return f"{head}>\n{body}\n</svg>\n"
    return f'{head} role="img" aria-label="{title}">\n{body}\n</svg>\n'


def write(path, text):
    """Write a drawing and say so."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    print(f"  {path.relative_to(ROOT)}")


# --- Plots ---------------------------------------------------------------


def use_theme(theme):
    """Matplotlib settings for one theme."""
    plt.rcParams.update(
        {
            "font.family": SANS.get_name(),
            "font.size": 9,
            "svg.fonttype": "path",
            "svg.hashsalt": "culture-budget",
            "text.color": theme["ink"],
            "axes.edgecolor": theme["soft"],
            "axes.labelcolor": theme["ink"],
            "axes.linewidth": 0.7,
            "axes.facecolor": "none",
            "axes.spines.top": False,
            "axes.spines.right": False,
            "xtick.color": theme["soft"],
            "ytick.color": theme["soft"],
            "xtick.labelcolor": theme["ink"],
            "ytick.labelcolor": theme["ink"],
            "xtick.major.width": 0.7,
            "ytick.major.width": 0.7,
            "xtick.major.size": 3,
            "ytick.major.size": 3,
        }
    )


def lint(fig, name):
    """Fail when two texts overlap or a text leaves the figure, as a reader would see it."""
    fig.canvas.draw()
    renderer = fig.canvas.get_renderer()
    boxes = [
        (t.get_text(), t.get_window_extent(renderer))
        for t in fig.findobj(matplotlib.text.Text)
        if t.get_visible() and t.get_text().strip()
    ]
    faults = [
        f"{text!r} leaves the figure"
        for text, box in boxes
        if box.x0 < 0 or box.y0 < 0 or box.x1 > fig.bbox.width or box.y1 > fig.bbox.height
    ]
    for i, (one, a) in enumerate(boxes):
        for other, b in boxes[i + 1 :]:
            if min(a.x1, b.x1) - max(a.x0, b.x0) > 0.5 and min(a.y1, b.y1) - max(a.y0, b.y0) > 0.5:
                faults.append(f"{one!r} overlaps {other!r}")
    if faults:
        raise ValueError(f"{name}: " + "; ".join(faults))


def save(fig, path):
    """Check the layout, then write the figure with no date in it."""
    lint(fig, path.name)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, transparent=True, metadata={"Date": None})
    plt.close(fig)
    print(f"  {path.relative_to(ROOT)}")
