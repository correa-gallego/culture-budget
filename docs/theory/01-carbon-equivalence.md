# Carbon equivalence

## The problem

Comparing growth on glucose, glycerol and ethanol "at 10 g/L each" varies
three things at once: the identity of the carbon source, how much carbon the
cells receive, and how many electrons come with it. Any difference in the
result is attributable to all three.

## Three bases

Let a compound have `c` carbons per formula unit and molar mass `M` as
weighed. For a concentration `w` in g/L:

```
mol C/L  =  w · c / M
mol e⁻/L =  w · c · γ / M
```

where γ is the degree of reduction per carbon, defined below.

**Equal mass.** Equal w. Matches nothing in particular. For hydrated salts
the carbon delivered can be off by more than a factor of two.

**Equal carbon.** Equal `w·c/M`. Matches the element. This is the right
default for asking which carbon source an organism prefers.

**Equal electrons.** Equal `w·c·γ/M`. Matches reducing power, and therefore
energy content to within a few percent. This is the right default for asking
how much an organism can build from a given energy supply.

No basis matches all three. Equalizing carbon leaves electrons unequal by
the ratio of the γ values; equalizing electrons leaves carbon unequal by the
same ratio inverted. The output reports both so the residual confound is
visible. Choosing a basis is a scientific decision and the tool declines to
make it silently.

### Worked example

Against 10 g/L glucose (333 mmol C/L, 4.00 g C/L):

| Source | γ | Equal carbon | Equal electrons |
|---|---|---|---|
| Glucose | 4.00 | 10.00 g/L | 10.00 g/L |
| Glycerol | 4.67 | 10.22 g/L | 8.76 g/L |
| Ethanol | 6.00 | 7.67 g/L | 5.11 g/L |

At equal carbon, ethanol delivers 50% more electrons than glucose. At equal
electrons, it delivers two thirds of the carbon. Both are correct; they
answer different questions.

## Degree of reduction

γ counts electron equivalents released on oxidation to a reference state,
per carbon atom. With CO₂, H₂O and NH₃ as references, for CcHhOoNn of net
charge z:

```
γ·c = 4c + h − 2o − 3n − z
```

Charge enters with a negative sign because an anion already carries the
extra electrons. The convention is self-consistent across how a compound is
written:

| Written as | Arithmetic | γ |
|---|---|---|
| Acetic acid, C₂H₄O₂ | 8 + 4 − 4 | 4.00 |
| Acetate, C₂H₃O₂⁻ | 8 + 3 − 4 + 1 | 4.00 |
| Sodium acetate, C₂H₃NaO₂ | 8 + 3 − 4 + 1 | 4.00 |

The sodium contributes +1 because the formula writes it as a neutral atom
while the reference state is Na⁺.

Water of hydration contributes 2(+1) + 1(−2) = 0, so **γ is invariant to
hydration state**. This is asserted in the tests, and it is a useful
property: it means the hydrate problem is purely one of mass, never of
chemistry.

The nitrogen reference matters and is fixed at NH₃, which is the nitrogen
source in essentially every defined medium. With nitrate as the reference,
nitrogen's valence would be +5 rather than −3 and every γ for a
nitrogen-containing substrate would change. Glutamate, a common carbon and
nitrogen source, is affected.

A consequence worth stating: **urea has γ = 0**. Its single carbon is
already at the oxidation state of CO₂. It supplies carbon atoms and no
reducing power whatsoever, which is why it belongs in the nitrogen column.

## Hydrates, the practical centre of this module

Equalizing glucose against glycerol is three lines of arithmetic that anyone
can do. Remembering at 7 p.m., with 48 flasks to label, that the jar says
*trihydrate* is a different matter, and getting it wrong is a 1.66-fold
error in the carbon delivered — a different treatment from the one written
in the methods section.

Measured as the mass needed for the same carbon, relative to the anhydrous
form:

| Compound | Factor |
|---|---|
| Magnesium sulfate heptahydrate | 2.048 |
| Disodium succinate hexahydrate | 1.667 |
| Sodium acetate trihydrate | 1.659 |
| Raffinose pentahydrate | 1.179 |
| Trisodium citrate dihydrate | 1.140 |
| Trehalose dihydrate | 1.105 |
| Glucose monohydrate | 1.100 |
| Maltose, lactose monohydrate | 1.053 |

Weighing 10 g/L of sodium acetate trihydrate against 10 g/L of glucose
delivers **44% of the carbon**, because the salt is penalised twice: three
waters and a sodium, neither of which carries carbon.

## Counterions

A carbon source supplied as a sodium salt brings sodium. At carbon matched
to 10 g/L glucose, sodium acetate delivers 166 mmol/L of Na⁺ against
glucose's zero. Unless every treatment is matched for the cation — usually
with NaCl in the sugar arms — the cation load is confounded with the carbon
source. The tool reports the alkali load for every portion and warns when it
is non-zero.

## Osmolality

Osmolality is computed on the strong-electrolyte approximation: each
alkali or alkaline-earth counterion dissociates, covalent compounds give one
particle. This is an **upper bound**; real activity coefficients are below
one, more so at high concentration.

At carbon matched to 10 g/L glucose the spread is large:

| Source | mOsm/L from the carbon source alone |
|---|---|
| Glucose | 55.5 |
| Glycerol | 111 |
| Sodium acetate (any hydration) | 333 |

A six-fold range in osmolality across treatments, before the base medium is
counted. For yeast in particular, that is enough to be a treatment in its own
right. The tool flags any spread above 1.5-fold and suggests balancing,
while noting that sorbitol is not inert for every organism.

## pH

Weak-acid carbon sources are flagged rather than modelled. Acetate at
166 mmol/L, pKa 4.76, is a buffer in its own right and will dominate
whatever buffer the recipe specifies. The warning says to set the pH after
adding the carbon source. Predicting the final pH would require the buffer,
the organism and the extent of growth, and is out of scope.

## Energy: no longer the open question

Normalizing on energy would be better than normalizing on electrons, and
the two are nearly the same thing. By Thornton's rule the heat of
combustion is roughly 110–120 kJ per mole of electrons transferred, almost
independently of the compound, which makes energy content nearly
proportional to γ.

This was recorded as an open question for a long time, because Thornton's
rule could not be traced to a form that could be applied here. It is closed
now, and by something better than what was being looked for.

Heijnen and van Dijken, *Biotechnol. Bioeng.* 39:833–858 (1992), equation
(1), give the Gibbs energy a microbial system must **dissipate** to build
one C-mol of biomass from a given carbon source:

    D = 200 + 18(6 − C)^1.8 + exp{ [(3.8 − γ)²]^0.16 (3.6 + 0.4 C) }

in kJ per C-mol of biomass, with *C* the carbon number of the source and γ
its degree of reduction. Both are quantities this project already derives
from a chemical formula, which is why the correlation can be offered for
any compound rather than for a table of them.

A higher dissipation means a less efficient substrate: more of the energy
has to be thrown away to build a C-mol of biomass, so the same carbon buys
less of it. The carbon page reports it, and it says something the electron
count cannot. Glucose and acetate have the same degree of reduction, so at
equal carbon they deliver the same electrons and sit on the same point of
the figure above. They are not the same substrate: a cell on acetate has
to dissipate about 430 kJ per C-mol against glucose's 236.

### What it is not

A prediction of yield, and not accurate. The authors state that the
equation gives the value for an arbitrary carbon source **with 30% error**,
and this implementation reproduces their own Table VE with a mean absolute
logarithmic error of 0.25, which is that same 30%. Reproducing their stated
accuracy rather than beating it is the evidence that the equation was
transcribed correctly from a scan.

It is a correlation in two variables, so it cannot distinguish two sources
that share both. Glycerol and propionate are each three carbons at γ 4.67,
and the measurements behind the correlation put them at 335 and 556 kJ per
C-mol. It was fitted from one to six carbons and γ from 0 to 8, and it
assumes no reversed electron transport, for which the authors give a flat
3500 kJ per C-mol instead. All four limits travel with every result.

Electron normalization still stands as the basis to equalize on: it is
exact, and this is not.
