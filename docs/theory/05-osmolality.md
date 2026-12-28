# 05 — Osmolality

This document exists because `src/core/formula.ts` refers to it from the
comment on `particleCount`, and because the osmolality figure this tool
reports is the one most likely to be quoted without its caveat.

## What is computed

Osmolality is reported as

    mOsm/L = (mmol/L of compound) × (dissolved particles per formula unit)

where the particle count comes from `particleCount` in
[`src/core/formula.ts`](../../src/core/formula.ts). The rule is a
strong-electrolyte approximation:

- a covalent compound gives one particle;
- a salt gives one particle per dissociating cation, counting Na, K, Li,
  Mg, Ca and ammonium, plus the anions.

So glucose at 100 mmol/L gives 100 mOsm/L, sodium acetate gives 200, and
trisodium citrate gives 400.

**Counting the anions is the part that needs care**, and until 25 December
2026 this document and the code agreed on a rule that was wrong. Both said
one particle for *the* anion, singular. That is right when one polyatomic
anion carries the whole charge, as in sulfate, phosphate or citrate, and
wrong whenever a divalent cation is balanced by two monovalent ones. CaCl₂
came back as two particles instead of three, and CaCl₂ and MgCl₂ are in
most defined media.

The charge cannot settle it on its own: a balancing charge of −2 is one
sulfate or two chlorides, and the formula does not say which. So the
monovalent anions that actually pair with calcium and magnesium, the
halides and nitrate, are identified from the atoms, the same way the
cations are, and everything else keeps the single-anion assumption.

Ammonium was missing from the cation list for the same reason it is hard:
N and H appear together in every amino acid, so it cannot be read off an
atom count as safely as sodium. The test used is deliberately narrow, no
carbon and at least four hydrogens per nitrogen, which separates an
ammonium salt from an amine and from ammonia. Before that, ammonium
chloride counted as a non-electrolyte and ammonium sulfate was reported at
a third of its osmolality.

**What the rule still gets wrong**, listed rather than hidden, and kept as
tests so that fixing it is deliberate: ammonium nitrate, where half the
nitrogen sits in the anion and the hydrogen count no longer reaches four
per nitrogen; ammonium salts of organic acids, such as ammonium acetate,
where the carbon makes the ammonium test stand down, correctly, because
once carbon is present nothing separates ammonium from an amine; and Tris
hydrochloride, whose cation is an organic one that no atom count reaches.
All three come back one particle low **from the atoms**.

All three are in the library, and none of them reports a low figure,
because none of them is read from the atoms. Each declares its ions, the
same way the trace metals below do. The rule above is what `particleCount`
can do unaided; it is not the last word, and a compound whose speciation
the rule cannot reach is expected to say what it dissolves into rather
than to be left out.

### The transition metals, and how they are handled

`particleCount` reads Na, K, Li, Mg, Ca and ammonium, and nothing else.
Iron, manganese, zinc, copper, cobalt and nickel are in none of those, so
every trace-metal salt would dissolve to **one** particle: FeSO₄·7H₂O as
one rather than two, FeCl₃·6H₂O as one rather than four. That is the same
class of error as the calcium chloride and ammonium sulfate bugs above,
and when the trace metals were added to the library in December 2026 it
would have arrived with them, silently, eleven times over.

They are not read from the atoms. **Each declares its ions**, in the
`ions` field the compound schema already had for exactly this, and the
declaration is checked against the formula's charge when the library
loads: a declaration that does not balance throws rather than being used.
The declaration now sets the dissolved-particle count as well as the
ionic strength, which it did not before; previously a compound could
declare its ions, contribute the right ionic strength from them, and
still report an osmolality computed from the atom counts that the
declaration existed because nothing could read.

An **empty** declaration is not the same as none. Urea declares no ions,
which is how it says it carries no ionic strength, and it is still one
dissolved particle; so an empty list falls through to the formula rather
than reporting zero.

Why declare rather than extend the cation list: manganese, zinc, cobalt
and nickel are unambiguously divalent and could be added to it, but iron
and copper are not. FeSO₄ and Fe₂(SO₄)₃ are both iron sulfates, and the
symbol alone does not say which oxidation state is in the jar. That is
the same ambiguity this project already refuses to guess at for the
degree of reduction, and refusing it in one place and guessing in the
other would be incoherent. Electroneutrality against the anion would
settle it for a simple salt, and that is a change worth making one day;
until then the honest route is the one the schema already provided.

The magnitude, so the decision is not mistaken for a large one: trace
metals are used at micromolar concentrations, so a missing particle is a
few hundredths of a milliosmole against a medium of three hundred. The
error was never going to be visible. It was going to be wrong.

Water of hydration contributes nothing. It becomes part of the solvent, so
sodium acetate trihydrate and the anhydrous salt give the same osmolality at
the same molarity — while giving very different osmolality at the same
*mass*, which is the point the carbon calculator makes.

## Why this is an upper bound, not a measurement

Three distinct reasons, in order of size.

**Incomplete dissociation.** Real electrolytes form ion pairs. The effective
particle count is below the formula count, and falls as concentration rises.

**Non-ideality.** Even fully dissociated ions do not behave as independent
particles. The standard correction is the osmotic coefficient φ:

    osmolality = φ × ν × molality

with ν the stoichiometric particle count. For a 1:1 salt such as NaCl, φ
sits a few percent below 1 at the concentrations media use, so setting
φ = 1, as this tool does, overestimates by roughly that much; the
overestimate is larger for salts of higher charge type, such as magnesium
sulfate, which is 2:2, or trisodium citrate, which is 3:1.

Those magnitudes are stated to size the error and nothing more. **No
coefficient here has been checked against a table in this repository**, and
an earlier version of this paragraph gave a specific value for NaCl and
claimed φ never reaches 1.0, which is not true at the concentrations
halophile work uses. Sizing an error from memory is the mistake this
project exists to avoid, so the numbers have been loosened to what the
argument actually needs. If a coefficient is ever used in a calculation it
needs an entry in [`data/sources.json`](../../data/sources.json) first.

**Molality against molarity.** The quantity in the equation above is
molality, mol per kg of *solvent*; the tool works in molarity, mol per litre
of *solution*. Below about 100 mM in water the two agree to better than a
percent. In a concentrated carbon source — 500 mM glycerol is not unusual —
they diverge, and the divergence depends on the partial molar volume of the
solute, which this tool does not know.

## What is deliberately not computed

**A predicted osmometer reading.** Getting from the figure above to what a
vapour-pressure osmometer would show requires φ for every solute in the
medium at the medium's ionic strength, plus the mixing rule. The data exist
for single salts and are thin for mixtures. An osmometer costs less than the
error.

**Water activity.** Related, and genuinely useful for halophile and
osmotolerance work, but it needs the same coefficients.

## What the figure is good for

The comparison, not the value. The question the carbon calculator asks is
*"do my four treatments differ in osmolality?"*, and for that the systematic
overestimate largely cancels: all four are computed the same way. When
`equalise` reports a 6-fold spread across treatments, the spread is real
even though neither endpoint is a measurement. That is why the warning in
[`src/core/carbon.ts`](../../src/core/carbon.ts) is phrased as a ratio
between treatments rather than as an absolute figure.

The cancellation is imperfect when treatments differ in ionic character.
Comparing glucose, a non-electrolyte with φ near 1, against trisodium
citrate, where φ is well below it, overstates the citrate arm's excess. The
direction of that bias is known whenever the most dissociating treatment is
also the one with the highest osmolality, which is what happens when carbon
sources are matched on carbon: the salt arm carries both the most particles
and the lowest φ, so the true spread is smaller than reported. A warning
that overstates a confound is the safe direction for this error to run.
Were the electrolyte ever the *lowest* arm, the bias would run the other
way; that does not occur in a carbon-matched comparison, which is the only
place this ratio is reported.

## Ionic strength

Reported separately, and exactly, because it follows from the formula with
no coefficients:

    I = ½ Σ cᵢ zᵢ²

over the ions a dissociating compound releases. Ionic strength is what
enters Debye–Hückel, so it is the honest input to any later activity
correction, and it is the figure to quote when a medium is described as
"low salt". See [`src/core/solution.ts`](../../src/core/solution.ts).

## Provenance

The osmotic coefficient figures quoted above are textbook values given here
to size the error, not used in any calculation. No coefficient from this
document enters the code: `particleCount` sets φ = 1 by construction. If
that ever changes, the coefficients need entries in
[`data/sources.json`](../../data/sources.json) first.
