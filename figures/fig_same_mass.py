"""The figure of the README and of the contents page: what ten grams per liter of six carbon sources have in common.

  a  the same mass    carbon delivered, relative to glucose
  b  the same carbon  mass to weigh to match 10 g/L of glucose
  c  the same carbon  electrons delivered, relative to glucose, which stay unmatched

Every value is computed by `equalise` in src/core/carbon.ts and read from engine.json. Nothing is
typed here except the names on the axis. The reference is navy, what follows from it is ink.
"""

import matplotlib.pyplot as plt

from style import IMAGES, LIGHT, SANS_MEDIUM, THEMES, WEB, engine, save, use_theme

NAMES = {
    "glucose": "Glucose",
    "glycerol": "Glycerol",
    "ethanol": "Ethanol",
    "acetic-acid": "Acetic acid",
    "sodium-acetate": "Sodium acetate",
    "sodium-acetate-trihydrate": "Sodium acetate trihydrate",
}
# The panels as left, foot, width and height, in fractions of a figure given in inches. Side by side
# they share one set of names; on a phone they are stacked and each needs its own.
WIDE = ((8.4, 2.75), [(left, 0.2, 0.213, 0.65) for left in (0.215, 0.482, 0.749)])
TALL = ((3.75, 7.7), [(0.478, foot, 0.5, 0.215) for foot in (0.738, 0.4, 0.062)])


def panel(fig, box, letter, title, label, values, reference, limits, ticks, form, theme):
    """Points with a stem from the reference value, one row per compound."""
    ax = fig.add_axes(box)
    rows = range(len(values))
    ax.axvline(reference, color=theme["own"], lw=0.9, zorder=1)
    for row, value in zip(rows, values):
        own = row == 0
        color = theme["own"] if own else theme["ink"]
        ax.plot([reference, value], [row, row], color=theme["soft"], lw=0.9, zorder=2)
        ax.plot([value], [row], "o", ms=5.4, mew=0, color=color, zorder=3)
        behind = value < reference - 1e-9
        ax.annotate(
            form(value),
            (value, row),
            xytext=(-6 if behind else 6, 0),
            textcoords="offset points",
            ha="right" if behind else "left",
            va="center_baseline",
            fontsize=8.5,
            color=color,
        )
    ax.set_xlim(*limits)
    ax.set_ylim(len(values) - 0.5, -0.6)
    ax.set_xticks(ticks)
    ax.set_xlabel(label, fontsize=8.5, labelpad=4)
    ax.set_yticks([])
    ax.spines["left"].set_visible(False)
    ax.tick_params(axis="x", labelsize=8.5)
    for shift, text, face in [(0, letter, SANS_MEDIUM), (11, title, None)]:
        ax.annotate(
            text,
            (0, 1),
            xycoords="axes fraction",
            xytext=(shift, 13),
            textcoords="offset points",
            fontproperties=face,
            fontsize=10,
            color=theme["ink"],
        )
    return ax


def name_rows(ax, theme):
    """The compounds beside the rows of a panel, the reference in navy."""
    for row, name in enumerate(NAMES.values()):
        ax.annotate(
            name,
            (0, row),
            xycoords=("axes fraction", "data"),
            xytext=(-14, 0),
            textcoords="offset points",
            ha="right",
            va="center_baseline",
            fontsize=9,
            color=theme["own"] if row == 0 else theme["ink"],
        )


def draw(theme, form):
    use_theme(theme)
    data = engine()
    mass, carbon = data["sameMass"], data["sameCarbon"]
    if [p["id"] for p in carbon] != list(NAMES):
        raise ValueError("engine.json does not hold the six compounds in the order of the axis")

    size, boxes = form
    fig = plt.figure(figsize=size)
    percent = "{:.0f}%".format
    axes = [
        panel(
            fig, boxes[0], "a", "10 g/L of each", "Carbon, % of glucose",
            [100 * p["carbonRelative"] for p in mass],
            100, (12, 160), [50, 100, 150], percent, theme,
        ),
        panel(
            fig, boxes[1], "b", "Matched on carbon", "Mass to weigh, g/L",
            [p["gPerL"] for p in carbon],
            10, (3, 29), [5, 10, 15, 20, 25], "{:.2f}".format, theme,
        ),
        panel(
            fig, boxes[2], "c", "Still unmatched", "Electrons, % of glucose",
            [100 * p["electronsRelative"] for p in carbon],
            100, (75, 172), [100, 125, 150], percent, theme,
        ),
    ]
    for ax in axes if form is TALL else axes[:1]:
        name_rows(ax, theme)
    return fig


def main():
    for name, theme in THEMES.items():
        save(draw(theme, WIDE), IMAGES / f"same-mass-{name}.svg")
    save(draw(LIGHT, WIDE), WEB / "same-mass.svg")
    save(draw(LIGHT, TALL), WEB / "same-mass-tall.svg")


if __name__ == "__main__":
    main()
