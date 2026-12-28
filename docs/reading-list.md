# What is left to read

**One item**, added on 28 December 2026 and listed first below.

This list was ten items long on 24 December 2026. Eight were obtained
and read the same day, and reading them changed the code in four places
rather than only confirming it. The ninth was closed on 25 December from
books already on this machine. The tenth was not a reading problem at
all and has been restated as what it is. What the reading cost and what
it bought is at the bottom.

The list is kept rather than deleted, because a reading list that ends
empty is the only evidence that it was ever worked through. It did end
empty, for three days.

---

## 0. Lucy 2023, a published survey of free buffer calculators

> Lucy CA. *Is Your Henderson–Hasselbalch Calculation of Buffer pH
> Correct?* Journal of Chemical Education 100:2418–2422, 2023.
> [doi:10.1021/acs.jchemed.2c01203](https://doi.org/10.1021/acs.jchemed.2c01203)

**To cover** what free buffer calculators actually do about ionic
strength. It surveys 21 of them, which is more than any search run here
has examined, and it is cited by CurTiPot as having encouraged
CurTiPot's use over the others for rigorous pH calculation.

**Why it is open.** The audit of 28 December 2026 found that this
project had twice claimed a gap in the buffer landscape that was not
there: first that no free tool makes the ionic-strength correction, then
that none handles a polyprotic buffer as one equilibrium. Both were
false, and both were found by looking at two tools. A published survey
of twenty-one is the right instrument for that question and nobody here
has opened it.

**What would change.** If the survey finds, as seems likely, that
several free calculators do the correction properly, then nothing in the
code moves and the remaining claim in
[`docs/landscape.md`](landscape.md) — that what is unserved is costing
the buffer as a *medium* component — either survives or narrows again.
The bibliographic details above were confirmed against Crossref; the
paper itself has not been read.

**Until it is read**, no claim about what free buffer calculators do or
do not do should be made here beyond the two tools whose own
documentation has been checked.

---

## 1. ISO 8655 — closed, by restating the figure as a choice

> ISO 8655, *Piston-operated volumetric apparatus*, the parts covering
> maximum permissible errors for pipettes.

**Was to cover** the 2 µL floor in the stocks and design calculators.

**Resolved on 25 December 2026, not by reading it.** This entry said
that if the standard could not be obtained the figure would be restated
as this project's own convention rather than left looking sourced. That
is what happened, and working through it showed the entry had the
problem backwards.

The standard would not have supplied a floor. It supplies maximum
permissible errors per instrument class, which is a better thing and a
different one: it would let the project say how accurate a given
transfer is on the pipette you own, rather than pick a number below
which to refuse. That is a feature nobody has built here, not a citation
for the number that stands in for it.

So the number was never awaiting a document. It was a choice presented
as a debt. `data/sources.json` now carries it with status `convention`,
which states the choice, the reasoning, and what would displace it, and
the audit counts it apart from the verification gaps instead of among
them. The pages show it as **Chosen here**, beside the field that sets
it, and the warnings that fire on it now say the right value is your
smallest pipette's.

**At stake, unchanged**: which warnings fire and which intermediate
dilution is proposed. Never a concentration.

## 2. The Debye–Hückel constant — closed, from the Books folder

> The constant A for water at 25 °C, base-10 logarithms, and which
> concentration basis it belongs to.

This entry ended with *your Books folder may already have this, it was
not searched.* It was searched on 25 December 2026, and it had two.

**Atkins & de Paula, *Physical Chemistry for the Life Sciences*** (2011,
ISBN 978-1-4292-3114-5), equation 5.4: *"A is a constant that for water
at 25 °C works out as 0.509"*, with the ionic strength defined in the
next equation **in molalities**.

**Skoog et al., *Fundamentals of Analytical Chemistry*** (2013, ISBN
978-0-495-55828-6), equation 10-5: *"The constants 0.51 and 3.3 are
applicable to aqueous solutions at 25 °C"*, with μ **in molarity**.

The two disagree in exactly the way the project's own comment predicted
and could not cite: 0.509 is the molality-basis value and 0.51 the
molarity-basis one. Skoog also gives the validity limit independently of
Davies, at about 0.1 M, which is the same figure reached by a different
route.

Closing this needed a schema change. The audit demanded a DOI or a URL
from anything marked verified by reading, and **a book has neither**.
For a constant of this kind the book is the right level of source and
not a weaker one, so `isbn` was added to the record and to the rule, and
the numbers were read out of the PDFs rather than recalled.

**What the books left open, and the project now declares**: Skoog says
plainly that other values must be used at other temperatures, and this
project models none. Every activity coefficient it computes is a 25 °C
figure used at whatever temperature you grow at.

## Also open, and not a reading problem

**Delaney et al. 2023, the factor of two** stays an open question. It is
recorded as resolved as far as the published text allows: the
inconsistency is in the paper, not in this repository, and reading more
of it will not change that. It needs the authors, not a library.

---

## What the eight papers changed

Worth recording, because the usual outcome of checking a citation is
that nothing happens, and that is not what happened here.

**Davies 1938** was read and corrected three things at once. Davies' own
coefficient is **0.20**, not the 0.30 in modern use, which comes from
his 1962 book. His own stated range is **I = 0.1** with about 2% error,
not the 0.5 mol/L this project had been repeating as a convention it
could not trace. And he states outright that molarity and molality are
interchangeable for his equation, which closed a separate worry recorded
elsewhere in the provenance file.

**Lundholt et al. 2003 does not say what it was cited for.** The design
module asserted that evaporation from the outer ring of a plate is
systematically higher, and cited this paper. The word "evaporation" does
not appear in it. Neither does "microbial". It is about adherent
mammalian cells, and the mechanism its authors identify is thermal
gradients during settling, with an hour at room temperature as the
remedy. The citation now says what the paper says, and the evaporation
claim is presented as this project's own convention, which is what it
is.

**van der Ploeg et al. 1999 changed a name.** Sprengel published the law
of the minimum in essence in 1828; Liebig restated it in 1840 and 1855.
The authors propose that it "henceforth be called the Sprengel-Liebig
Law of the Minimum", and the site now does.

**Battley 1998 closed the yeast gap.** It gives a direct elemental
analysis of *S. cerevisiae*, including the phosphorus, sulfur, potassium
and magnesium that yeast had been missing, which is why yeast used to
report as un-analyzable for four elements. With potassium in the data, a
standard yeast minimal medium with 1 g/L KH₂PO₄ turns out to sit a third
of a percent away from being potassium-limited rather than
carbon-limited. Nothing could have reported that before, because a
composition with no potassium in it cannot report a potassium limit, it
can only fail to mention one.

**Heijnen and van Dijken 1992 closed an open question with something
better than what was being looked for.** Their equation (1) gives the
Gibbs energy a cell must dissipate per C-mol of biomass as a function of
the carbon number and the degree of reduction of the source, which are
the two quantities this project already derives from a formula. The
carbon page now reports it: at equal carbon, ethanol costs a cell about
three times what glucose does. The authors state its accuracy as 30%,
and reproducing their own table gives 30%, which is the evidence the
equation was transcribed correctly from a scan rather than nearly so.

**Van Slyke 1922, Monod 1949 and von Stockar and Liu 1999** confirmed
what the project claimed. Van Slyke's paper contains every piece of the
buffer-value expression, the water term and the maximum of 0.575
included, and also the pH 3 to 11 bound that had been written here as
the project's own reasoning. Monod's equation [2] is where the
saturation form belongs, and he introduces it as an empirical fit chosen
for convenience rather than as a law, which the project now says too.

---

*Last reconciled 25 December 2026 against `data/sources.json`: 30 of 31
checkable sources verified, plus one entry that is this project's own
convention and that no reading would settle. Regenerate the counts with
`npm run audit-data`. Item 0 was added on 28 December 2026 and is about
a claim in the prose rather than a stored constant, so it changes no
count.*
