"""The figures of the guide: one per topic, drawn from the engine.

The guide is the only page written to teach rather than to calculate, and it was first published
with no figures at all. On a site whose other pages put a drawing beside every number, that left it
a wall of text in which only the first example registered.

Every curve here is computed by `src/core/` and exported to engine.json by scripts/figure-data.ts.
Nothing is typed in this file except axis names and the words of the annotations. The reference or
the thing the reader sets is navy; what follows from it is ink.

Six figures, light and dark, into web/assets/guide/.
"""

import matplotlib.pyplot as plt

from style import SANS_MEDIUM, THEMES, WEB, engine, save, use_theme

SIZE = (6.0, 2.85)
BOX = (0.125, 0.205, 0.835, 0.70)


def frame(theme, size=SIZE, box=BOX):
    """A figure with one axis in the house style."""
    fig = plt.figure(figsize=size)
    ax = fig.add_axes(box)
    ax.tick_params(labelsize=9.4)
    return fig, ax


def axis_names(ax, x, y, theme):
    ax.set_xlabel(x, fontsize=9.6, color=theme["muted"], labelpad=6)
    ax.set_ylabel(y, fontsize=9.6, color=theme["muted"], labelpad=6)


def note(ax, text, xy, xytext, theme, color=None, size=9.4, arrow=True, ha="left"):
    """A label on the drawing itself, rather than a legend to look up."""
    ax.annotate(
        text,
        xy=xy,
        xytext=xytext,
        fontsize=size,
        color=color or theme["ink"],
        fontproperties=SANS_MEDIUM if color else None,
        ha=ha,
        va="center",
        arrowprops=(
            dict(arrowstyle="-", color=theme["soft"], lw=0.7, shrinkA=2, shrinkB=3)
            if arrow
            else None
        ),
    )


# --- 1. The law of the minimum, drawn ------------------------------------


def limiting(theme):
    """Biomass ceiling against nitrogen supplied, at fixed glucose.

    The kink is the whole idea: below it nitrogen decides the ceiling and glucose is in excess,
    above it the ceiling stops moving however much nitrogen is added.
    """
    data = engine()["limiting"]
    xs = [x for x, _ in data]
    ys = [y for _, y in data]
    top = max(ys)
    knee = next(x for x, y in data if y >= top - 1e-9)

    fig, ax = frame(theme)
    ax.plot(xs, ys, color=theme["ink"], lw=1.6, solid_capstyle="round", zorder=3)
    ax.axvline(knee, color=theme["own"], lw=0.9, ls=(0, (3, 3)), zorder=2)
    ax.plot([knee], [top], "o", ms=5.4, mew=0, color=theme["own"], zorder=4)

    ax.set_xlim(0, max(xs))
    ax.set_ylim(0, top * 1.28)
    axis_names(ax, "Ammonium supplied, mmol/L", "Biomass ceiling, C-mmol/L", theme)

    note(ax, "nitrogen decides", (knee * 0.42, top * 0.42), (knee * 0.1, top * 0.86), theme)
    note(
        ax,
        "carbon decides, and more\nnitrogen buys nothing",
        (knee + (max(xs) - knee) * 0.45, top),
        (knee + (max(xs) - knee) * 0.22, top * 0.62),
        theme,
    )
    note(
        ax,
        "the switch",
        (knee, top * 0.06),
        (knee + max(xs) * 0.02, top * 0.14),
        theme,
        color=theme["own"],
        arrow=False,
    )
    return fig


# --- 2. What the ionic strength correction moves -------------------------


def buffers(theme):
    """Buffer capacity against pH, with and without the correction.

    Two peaks of the same height in different places. The distance between them is what the page
    is about: a buffer mixed to the tabulated constant is mixed for a pH the medium is not at.
    """
    curve = engine()["buffers"]["citrate"]
    xs = [p for p, _, _ in curve]
    plain = [a for _, a, _ in curve]
    fixed = [b for _, _, b in curve]

    fig, ax = frame(theme)
    ax.plot(xs, plain, color=theme["ink"], lw=1.5, zorder=3)
    ax.plot(xs, fixed, color=theme["own"], lw=1.5, zorder=4)

    peak_plain = max(range(len(xs)), key=lambda i: plain[i])
    peak_fixed = max(range(len(xs)), key=lambda i: fixed[i])
    for index, colour in ((peak_plain, theme["ink"]), (peak_fixed, theme["own"])):
        ax.plot([xs[index]], [max(plain[index], fixed[index])], "o", ms=5, mew=0, color=colour, zorder=5)

    ax.set_xlim(2.2, 8)
    ax.set_ylim(0, max(plain) * 1.34)
    axis_names(ax, "pH", "Buffer capacity, mmol/L per pH unit", theme)

    note(
        ax,
        "the constant from the table",
        (xs[peak_plain], plain[peak_plain] * 1.015),
        (xs[peak_plain] + 0.45, plain[peak_plain] * 1.19),
        theme,
    )
    note(
        ax,
        "in a medium at\nI = 0.15 mol/L",
        (xs[peak_fixed] - 0.42, fixed[peak_fixed] * 0.60),
        (2.32, plain[peak_plain] * 0.30),
        theme,
        color=theme["own"],
    )
    # Where it matters most, and where most media sit.
    seven = min(range(len(xs)), key=lambda i: abs(xs[i] - 7.0))
    ax.plot([7, 7], [fixed[seven], plain[seven]], color=theme["soft"], lw=0.8, zorder=2)
    note(
        ax,
        f"at pH 7 the table\npromises {plain[seven]:.0f}, the\nmedium gives {fixed[seven]:.0f}",
        (6.95, (plain[seven] + fixed[seven]) / 2),
        (6.5, plain[peak_plain] * 0.52),
        theme,
        ha="right",
    )
    return fig


# --- 3. What replicates buy ----------------------------------------------


def replicates(theme):
    """Smallest detectable difference against replicate count, at three spreads.

    Drawn as three curves because the answer is meaningless without the spread, and a reader who
    guesses it lands on the wrong curve rather than slightly off the right one.
    """
    sets = engine()["replicates"]
    fig, ax = frame(theme)
    colours = {0.05: theme["soft"], 0.1: theme["own"], 0.2: theme["ink"]}
    for entry in sets:
        cv = entry["coefficientOfVariation"]
        xs = [n for n, _ in entry["points"]]
        ys = [d for _, d in entry["points"]]
        ax.plot(xs, ys, color=colours[cv], lw=1.5, zorder=3)
        ax.annotate(
            f"{round(cv * 100)}% spread",
            xy=(xs[-1], ys[-1]),
            xytext=(xs[-1] + 0.25, ys[-1]),
            fontsize=9.2,
            color=colours[cv],
            fontproperties=SANS_MEDIUM,
            ha="left",
            va="center",
        )

    middle = next(e for e in sets if e["coefficientOfVariation"] == 0.1)
    three = next(d for n, d in middle["points"] if n == 3)
    ax.plot([3], [three], "o", ms=5.6, mew=0, color=theme["own"], zorder=5)
    note(
        ax,
        f"triplicate detects {round(three)}%,\nand nothing smaller",
        (3.12, three * 1.04),
        (5.0, 57),
        theme,
        color=theme["own"],
    )

    ax.set_xlim(1.6, 16.2)
    ax.set_ylim(0, 72)
    ax.set_xticks([2, 4, 6, 8, 10, 12])
    ax.set_yticks([0, 20, 40, 60])
    axis_names(ax, "Replicates per group", "Smallest difference detected, %", theme)
    return fig


# --- 4. The chemostat, where the feed moves one thing and not the other ---


def chemostat(theme):
    """Biomass and residual substrate against dilution rate.

    Two panels sharing an axis. The upper one falls gently and then collapses; the lower one sits
    on the floor and then runs away. Both happen at the washout rate, and neither depends on how
    much substrate is fed.
    """
    data = engine()["chemostat"]
    curve = data["curve"]
    critical = data["critical"]
    feed = data["feed"]
    rates = [r for r, _, _ in curve]
    mass = [b for _, b, _ in curve]
    left = [s for _, _, s in curve]

    fig = plt.figure(figsize=(6.0, 4.0))
    top = fig.add_axes((0.135, 0.60, 0.825, 0.33))
    bottom = fig.add_axes((0.135, 0.145, 0.825, 0.33))
    ticks = [0, 0.1, 0.2, 0.3, 0.4]
    for ax in (top, bottom):
        ax.tick_params(labelsize=9.4)
        ax.set_xlim(0, critical * 1.06)
        ax.set_xticks(ticks)
        ax.axvline(critical, color=theme["soft"], lw=0.9, ls=(0, (3, 3)), zorder=2)

    top.plot(rates, mass, color=theme["ink"], lw=1.6, zorder=3)
    top.set_ylim(0, max(mass) * 1.3)
    top.set_xticklabels([])
    # Its lowest label would sit on the highest label of the panel below.
    top.set_yticks([t for t in top.get_yticks() if t > 0])
    top.set_ylabel("Biomass, mg/L", fontsize=9.6, color=theme["muted"], labelpad=6)

    bottom.plot(rates, left, color=theme["own"], lw=1.6, zorder=3)
    bottom.set_ylim(0, feed * 1.3)
    bottom.set_xlabel("Dilution rate, per hour", fontsize=9.6, color=theme["muted"], labelpad=6)
    bottom.set_ylabel("Substrate left, mg/L", fontsize=9.6, color=theme["muted"], labelpad=6)

    note(
        top,
        "washout: the pump\noutruns the cells",
        (critical * 0.985, max(mass) * 0.30),
        (critical * 0.44, max(mass) * 0.62),
        theme,
    )
    note(
        bottom,
        "on the floor, wherever the feed is set",
        (critical * 0.4, left[len(left) // 3]),
        (critical * 0.1, feed * 0.62),
        theme,
        color=theme["own"],
    )
    return fig


# --- 5. Why a countable plate holds between 30 and 300 -------------------


def counting(theme):
    """Half-width of the interval against colonies counted, with the countable band shaded."""
    data = engine()["counting"]
    xs = [c for c, _ in data]
    ys = [w for _, w in data]

    fig, ax = frame(theme)
    ax.axvspan(30, 300, color=theme["own"], alpha=0.07, lw=0, zorder=1)
    ax.plot(xs, ys, color=theme["ink"], lw=1.6, zorder=3)
    for colonies in (30, 300):
        value = next(w for c, w in data if c >= colonies)
        ax.plot([colonies], [value], "o", ms=5, mew=0, color=theme["own"], zorder=4)

    ax.set_xlim(0, max(xs))
    ax.set_ylim(0, 72)
    ax.set_xticks([0, 100, 200, 300, 400])
    ax.set_yticks([0, 20, 40, 60])
    axis_names(ax, "Colonies counted", "Interval on the estimate, \u00b1%", theme)

    low = next(w for c, w in data if c >= 30)
    note(
        ax,
        f"thirty colonies:\n\u00b1{low:.0f}%",
        (30, low),
        (54, 52),
        theme,
    )
    note(
        ax,
        "the countable band, and the reason for it",
        (165, 7),
        (150, 26),
        theme,
        color=theme["own"],
    )
    return fig


# --- 6. What a bottleneck costs ------------------------------------------


def transfer(theme):
    """Rate of adaptation against the dilution factor, as a share of the best achievable."""
    data = engine()["transfer"]
    curve = data["curve"]
    best_fold = data["fold"]
    xs = [f for f, _ in curve]
    ys = [s for _, s in curve]

    fig, ax = frame(theme)
    ax.semilogx(xs, ys, color=theme["ink"], lw=1.6, zorder=3)
    ax.plot([best_fold], [100], "o", ms=5.6, mew=0, color=theme["own"], zorder=4)
    ax.axvline(best_fold, color=theme["own"], lw=0.9, ls=(0, (3, 3)), zorder=2)

    ax.set_xlim(1.4, 1700)
    ax.set_ylim(0, 128)
    ax.set_xticks([2, 5, 10, 100, 1000])
    ax.set_xticklabels(["1:2", "1:5", "1:10", "1:100", "1:1000"])
    axis_names(ax, "Transfer", "Rate of adaptation, % of the best", theme)

    for fold, share in data["marks"]:
        ax.plot([fold], [share], "o", ms=4.6, mew=0, color=theme["ink"], zorder=4)
        ax.annotate(
            f"{share:.0f}%",
            xy=(fold, share),
            xytext=(fold, share + 11),
            fontsize=9.2,
            color=theme["ink"],
            fontproperties=SANS_MEDIUM,
            ha="center",
            va="bottom",
        )

    note(
        ax,
        "a 1:5 transfer, on a fixed\nschedule, adapts fastest",
        (best_fold, 100),
        (9.5, 112),
        theme,
        color=theme["own"],
    )
    return fig


FIGURES = {
    "limiting": limiting,
    "buffers": buffers,
    "replicates": replicates,
    "chemostat": chemostat,
    "counting": counting,
    "transfer": transfer,
}


def main():
    for name, theme in THEMES.items():
        use_theme(theme)
        for key, draw in FIGURES.items():
            save(draw(theme), WEB / "guide" / f"{key}-{name}.svg")


if __name__ == "__main__":
    main()
