# 07 — Buffers, and the pKa that is not in the table

This document exists because a unit audit found a quiet error in this
repository: a tabulated pKa was being used where an apparent one was
needed. An earlier version of this line added that the same error is in
most of the free buffer calculators on the web. That was never checked
and is probably false: the free calculators that were checked, listed in
[`docs/landscape.md`](../landscape.md), make the correction and say so.
The error was this project's own.

## The error

The pKa values in every handbook are **thermodynamic** constants. They
are defined by

    Ka = a_H · a_A / a_HA

in activities, which equal concentrations only at zero ionic strength.
A growth medium is not at zero ionic strength. A defined minimal medium
sits around 0.1 to 0.2 mol/L, and anything with citrate or phosphate in
it goes higher.

Write Henderson-Hasselbalch properly and the correction appears on its
own:

    pH = pKa + log([A]/[HA]) + log(γ_A / γ_HA)

so the constant that governs the ratio you actually mix is

    pKa_apparent = pKa + log γ_A − log γ_HA

With the Davies equation for the activity coefficients, and an acid
whose fully protonated form carries charge *z*, the *i*-th dissociation
shifts by

    pKa_apparent = pKa − A·f(I)·(2i − 2z − 1),   f(I) = √I/(1+√I) − 0.3 I

## How much it matters

At I = 0.1 mol/L, A·f(I) = 0.107.

| Buffer | dissociation | tabulated | apparent | ratio moves by |
|---|---|---|---|---|
| acetate | 1st | 4.76 | 4.65 | 1.28× |
| succinate | 2nd | 5.64 | 5.32 | 2.1× |
| citrate | 3rd | 6.40 | 5.86 | 3.4× |

A factor of three in the base-to-acid ratio is not a refinement. It is
the difference between hitting the target pH and missing it.

The correction always lowers the pKa of a carboxylic acid, because the
anion is stabilized more than the neutral acid, and it moves further for
each successive dissociation because the squared charges grow. For a
**cationic** acid such as ammonium or Tris, where the proton leaves a
neutral base behind, it runs the other way. That is why `acidCharge`
exists in the compound schema and why the audit refuses a stored pKa
above 7 that does not declare it.

## What to weigh, which Henderson-Hasselbalch does not tell you

Henderson-Hasselbalch gives the ratio of two adjacent species. What is
on the shelf is the fully protonated acid and the fully deprotonated
salt, and for a polyprotic buffer those are not the two species in the
equilibrium.

The split follows from a proton balance instead. If the distribution
over protonation states puts, on average, ν protons on each buffer
molecule, and the acid is the only source of those protons:

    n · acid = B · ν      so      acid = B · ν / n

with *n* the number of ionizable protons and *B* the total buffer. The
distribution itself is exact: the relative abundance of the state with
*j* protons removed is 10^(Σ(pH − pKa_i)) over the first *j* steps, which
`protonationFractions` evaluates in log space so it does not overflow.

Two checks that this is right rather than merely plausible, both in
`test/solution.test.ts`:

- For a monoprotic buffer it reduces to Henderson-Hasselbalch **exactly**,
  at every pH, because then the two species on the shelf are the two
  species in the equilibrium.
- For citric acid at its middle pKa, ν comes out at 1.5004 of 3, so the
  answer is half acid and half salt to four figures.

  **Not for the reason this document gave until 26 December 2026.** It
  claimed the half was exact whatever the individual constants were, by
  symmetry. That is false, and the condition is worth stating because it
  is checkable. Writing the mean protons bound at [H⁺] = K₂ and setting
  it to 1.5 reduces, after the cubic terms cancel, to

  ```
  K2^2 = K1 K3,   that is   pK2 = (pK1 + pK3) / 2
  ```

  so the half holds exactly only when the middle pKa sits midway between
  the other two. Citric acid very nearly does, 4.76 against a midpoint of
  4.765, which is why the answer looks exact and why the error is 0.0004
  of a proton rather than zero. Move the outer constants apart
  asymmetrically and it drifts to 1.48 or 1.52. The arithmetic was always
  right; the explanation of why was not.

The balance drops the free hydrogen and hydroxide terms. Between about
pH 3 and pH 11 they are orders of magnitude below the weighing error.
Outside that range they are not, and the result says so.

## What a buffer costs the rest of the medium

Three things, all of them routinely left out of the budget they belong
in, and all three reported:

- **Carbon.** A 50 mmol/L citrate buffer is 300 mmol/L of carbon. That is
  a carbon source, and in a carbon-limited experiment it is *the* carbon
  source.
- **Ionic strength.** A trivalent ion contributes nine times what a
  sodium ion does per mole. A 50 mmol/L citrate buffer at pH 6.4 carries
  0.22 mol/L of ionic strength, about four and a half times what the same
  molarity of acetate carries at the same pH, and more than a typical
  medium has in total. The page says so when it happens, because the pKa
  correction was then made at an ionic strength the medium cannot have.

  Both figures move with pH, which is why each is quoted with one. The
  citrate pool runs from 0.12 mol/L at pH 5 to 0.30 at full
  deprotonation, and the acetate pool from 0.025 mol/L at its own pKa to
  0.05 once fully ionized. Comparing the two at their respective working
  pH values, rather than at one, gives about nine times instead; comparing
  the fully ionized forms gives six. The figure here is the one the page
  reports, which is both buffers at one stated pH.
- **Osmolality.** Every counterion counts.

The ionic strength is computed over **one** buffer pool at the charge it
carries at that pH, not by adding the salt and the acid as two
independent compounds. Doing it the second way charges the salt's anion
at its formula charge regardless of pH and counts the pool twice; it
comes out about 11% high for citrate at pH 6.4, and always in the same
direction.

## What this does not do

- **It does not predict the pH of a medium**, and will not. That needs
  every acid and base in the recipe and their interactions. It answers
  the inverse question, which is exactly solvable: given that you want
  pH X, what do you mix?
- **It does not correct for temperature.** The stored pKa values are at
  20 or 25 °C depending on the compound, and the module says nothing
  about a buffer used at 37 °C. That is a smaller version of the same
  error this document is about, and it is recorded as such in
  `data/sources.json` under `pka-aggregated`.
- **The Davies equation is empirical.** Its linear term is a fitted
  coefficient, values of 0.2 and 0.3 both circulate, and it is
  conventionally quoted only up to about 0.5 mol/L. Above that the
  correction is indicative and the result says so.

## Verification

- The apparent pKa matches the closed form to 1e-12 at every
  dissociation and ionic strength tested.
- The shifts for successive dissociations stand in the exact ratio
  1 : 3 : 5, which is (2i − 1).
- A cationic acid's pKa rises by exactly as much as a neutral one's
  falls.
- At zero ionic strength the correction is the identity.
- Corroboration that the correction belongs here at all: eQuilibrator
  computes Gibbs energies at a chosen ionic strength for the same reason,
  and CurTiPot, a free workbook older than this project, estimates
  activity coefficients by the same Davies equation and reports apparent
  dissociation constants from them.

  **Two things this list claimed until 28 December 2026 were wrong.** It
  counted “the University of Liverpool's buffer tool” as corroboration
  separate from phbuffers.org. They are one tool: phbuffers.org is
  Beynon's, it moved with him to Liverpool, and the Liverpool address
  still serves it down to the misspelled `BuffferCalc` in the path.
  Counting it twice inflated the evidence. And it said a survey found no
  open-source tool doing this for culture media “which is why the page
  exists”. The correction is not what makes this page worth having:
  phbuffers.org does it, CurTiPot does it with the same equation this
  code uses, and the commercial tools do it. Neither is the polyprotic
  treatment, which CurTiPot also has. What is left is costing the buffer
  as a medium component, and [`docs/landscape.md`](../landscape.md) now
  says so. The page exists for that, not for the correction.
