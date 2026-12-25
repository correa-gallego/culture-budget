# Limiting nutrients

## Why this is the most useful calculation here

"Glucose-limited" is a claim about a medium, not about which compound is the
carbon source. A medium is glucose-limited only if glucose runs out before
nitrogen, phosphorus or sulfur does. Most defined media are supplied well
away from the switching point, and in a direction that is rarely checked.

This matters doubly for carbon-equalized designs. Equalizing carbon across
sources holds the carbon supply constant and therefore changes the supply
*ratio* of nothing else — but if the carbon concentration itself changes
relative to a standard recipe, or if a source such as glutamate carries its
own nitrogen, the limitation can move between treatments. A design that is
carbon-limited on glucose and nitrogen-limited on glutamate is not a
comparison of carbon sources.

## The calculation

The Sprengel-Liebig law of the minimum on an elemental budget.

For each element E, the medium supplies `S_E` mol/L, obtained by summing
atom counts across every component. Biomass demands `d_E` mol per C-mol of
biomass. The biomass each element alone could support is `S_E / d_E`, and
the smallest such quotient is the ceiling:

```
X_max = min over E of (S_E / d_E)      C-mol/L
```

Carbon is the exception. Most substrate carbon leaves as CO₂, so its demand
is not 1 but `1 / Y`, where `Y` is the biomass yield in C-mol biomass per
C-mol substrate — typically 0.4 to 0.6 aerobically. Every other element is
assimilated with a yield near one.

Biomass in grams follows from the molar mass of one C-mol: 25.67 g for the
generic bacterium, whose composition is CH₁.₈O₀.₅N₀.₂P₀.₀₂₃₈S₀.₀₀₉₅, and
26.16 g for yeast, which also carries potassium and magnesium. Neither is
ash-free any longer; both were, before phosphorus and sulfur were added,
and the figure quoted here was the ash-free one until 26 December 2026.

## The critical ratio

More useful than the ceiling itself is the supply ratio at which the
limitation switches. Setting the carbon and nitrogen ceilings equal:

```
(C:N)* = (1/Y) / (N per C of biomass)
```

For a generic bacterium at Y = 0.5 this is **10**. Supplied above a molar
C:N of 10, nitrogen limits; below it, carbon limits. Most defined media sit
well above 10.

## Organism matters, and the default is wrong for yeast

The textbook composition CH₁.₈O₀.₅N₀.₂ is a fast-growing heterotroph. Yeast
is reported at C : H₁.₆₁₃ : O₀.₅₅₇ : N₀.₁₅₈ — about 21% less nitrogen per
carbon, which raises the critical C:N from 10 to **12.66**, a quarter
higher.

Using the bacterial default for yeast work therefore biases the
limiting-nutrient call towards nitrogen. For that reason the composition is
a required parameter with named presets, not a constant. Both presets carry
their source, and the generic one is corroborated only by a secondary source
that itself cites an unnamed reference.

A second-order caveat worth knowing: nitrogen content per carbon *falls*
under nitrogen limitation, so a fixed composition is least reliable in
exactly the regime where nitrogen limitation is being tested. The analysis
is a design aid, not a prediction of yield.

## What the analysis refuses to say

**Phosphorus and sulfur are now budgeted**, for both compositions, and
this section used to say they were not. That was the right refusal while
it lasted: rather than assign a plausible value, which would have
silently turned an un-analysable element into a confidently non-limiting
one, the analysis reported the supply and declared the ceiling
unavailable. The gap was closed by finding the measurements rather than
by estimating them, and the phosphorus figure that closed it had to be
corrected on the way in, because the published ratio is by weight and had
been entered as molar.

What the analysis still refuses: any element the composition does not
carry. The generic bacterium has no potassium or magnesium, so a medium
analysed against it reports those as supplied and their ceilings as
unavailable, exactly as phosphorus once was. The yeast composition has
both. An element whose ceiling is unavailable could still be the
limiting one, and the analysis says so rather than leaving it out of the
table.

Where two ceilings fall within 15% of each other, the analysis reports
co-limitation instead of naming a winner. That gap is smaller than the
uncertainty in the yield, so ranking them would be false precision.

## Worked example

A defined yeast minimal medium: 20 g/L glucose, 5 g/L ammonium sulfate,
1 g/L KH₂PO₄, 0.5 g/L MgSO₄·7H₂O, with the yeast composition and Y = 0.5.

| Element | Supplied | Ceiling |
|---|---|---|
| C | 666.1 mmol/L | 333.0 C-mmol/L |
| N | 75.7 mmol/L | 479.0 C-mmol/L |
| P | 7.3 mmol/L | 612.4 C-mmol/L |
| S | 39.9 mmol/L | 13289.7 C-mmol/L |
| K | 7.3 mmol/L | 334.0 C-mmol/L |
| Mg | 2.0 mmol/L | 676.2 C-mmol/L |

Carbon limits, at 333.0 C-mmol/L, or 8.71 g/L dry weight. Supplied C:N is
8.8, just below the critical 12.66.

**Look at potassium.** Its ceiling is 334.0 against carbon's 333.0: a third
of one percent apart, which is well inside the uncertainty on either the
yield or the biomass composition. This medium is not carbon-limited in any
meaningful sense. It is carbon- and potassium-limited together, and a batch
that came up short of the carbon prediction would be blamed on the glucose.

That verdict only became visible when Battley's composition brought
potassium into the yeast formula. Before it, potassium was not in the
budget at all, and the single phosphate salt that supplies it was read as
a phosphorus source alone. A tie this close is the strongest argument in
this document for budgeting every element rather than the famous three.

Dropping the ammonium sulfate to 0.5 g/L moves the nitrogen ceiling to
48 C-mmol/L and the medium becomes nitrogen-limited — a seven-fold change in
achievable biomass from a component many protocols treat as a constant.

Note how much the yield parameter does: at Y = 0.2 the same medium with
2 g/L ammonium sulfate is carbon-limited; at Y = 0.9 it is nitrogen-limited.
This is why the yield cannot be left implicit, and why the tool asks for it.
