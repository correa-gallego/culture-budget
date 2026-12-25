/**
 * Equalising carbon sources across treatments.
 *
 * The problem: comparing growth on glucose, glycerol and ethanol at "10 g/L
 * each" confounds the identity of the carbon source with how much carbon,
 * and how many electrons, each treatment receives. This module computes the
 * concentration of each source that matches a reference on a chosen basis,
 * and reports what is *still* unmatched after doing so.
 *
 * Three bases, in increasing strictness:
 *   mass      - equal g/L. The naive default. Matches nothing in particular.
 *   carbon    - equal mol C/L. Matches the element.
 *   electrons - equal mol e-/L (gamma-weighted). Matches reducing power,
 *               and hence, to a good approximation, energy content.
 *
 * No basis matches everything: equalising carbon leaves electrons unequal,
 * and equalising electrons leaves carbon unequal. The output always reports
 * both, so the residual confound is visible rather than assumed away.
 */

import { millilitresForMass, type Compound } from './compound.ts';

export type Basis = 'mass' | 'carbon' | 'electrons';

export interface Target {
  /** Concentration in g/L of the compound as weighed. */
  readonly gPerL?: number;
  /** Concentration in mmol/L of the compound. */
  readonly mmolPerL?: number;
  /** Carbon concentration in mmol C/L. */
  readonly mmolCarbonPerL?: number;
  /** Electron concentration in mmol e-/L. */
  readonly mmolElectronsPerL?: number;
}

export interface Warning {
  readonly kind:
    | 'solubility'
    | 'volumetric'
    | 'counterion'
    | 'weak-acid'
    | 'ambiguous-gamma'
    | 'purity'
    | 'hydrate'
    /** Something the chosen basis leaves unequal between treatments. */
    | 'unmatched'
    | 'osmolality';
  readonly message: string;
  readonly messageEs: string;
  readonly severity: 'info' | 'warn' | 'error';
}

export interface Portion {
  readonly compound: Compound;
  /** g/L of material to weigh out, purity included. */
  readonly gPerL: number;
  /**
   * mL/L of the neat reagent, for a liquid; `null` for a solid, which is
   * weighed. Nobody weighs out ethanol.
   */
  readonly mlPerL: number | null;
  /** mmol/L of the compound in solution. */
  readonly mmolPerL: number;
  /** mmol C/L delivered. */
  readonly mmolCarbonPerL: number;
  /** mmol e-/L delivered; `null` when gamma is ambiguous. */
  readonly mmolElectronsPerL: number | null;
  /** Osmolality contribution, mOsm/L, strong-electrolyte upper bound. */
  readonly mOsmPerL: number;
  /** mmol/L of Na+ + K+ introduced with this source. */
  readonly alkaliMmolPerL: number;
  /**
   * Carbon delivered relative to the reference, where 1 means matched.
   * The number the naive "same g/L for everything" recipe gets wrong.
   */
  readonly carbonRelative: number;
  /** Electrons delivered relative to the reference; `null` if ambiguous. */
  readonly electronsRelative: number | null;
  readonly warnings: readonly Warning[];
}

export interface Recipe {
  readonly basis: Basis;
  readonly reference: Portion;
  readonly portions: readonly Portion[];
  readonly warnings: readonly Warning[];
}

/** Resolve a target specification to mmol/L of the given compound. */
export function resolveTarget(compound: Compound, target: Target): number {
  const given = Object.entries(target).filter(([, v]) => v !== undefined);
  if (given.length !== 1) {
    throw new RangeError(
      `Specify exactly one of gPerL, mmolPerL, mmolCarbonPerL or ` +
        `mmolElectronsPerL; got ${given.length}.`,
    );
  }
  const [key, value] = given[0] as [keyof Target, number];
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Target ${key} must be a non-negative number.`);
  }

  switch (key) {
    case 'mmolPerL':
      return value;
    case 'gPerL':
      // g/L of material -> mmol/L of compound, discounting impurity.
      return (value * compound.purity * 1000) / compound.molarMass;
    case 'mmolCarbonPerL': {
      if (compound.carbons === 0) {
        throw new RangeError(
          `"${compound.spec.id}" contains no carbon; cannot target carbon.`,
        );
      }
      return value / compound.carbons;
    }
    case 'mmolElectronsPerL': {
      const gamma = compound.gamma;
      if (gamma === null || compound.carbons === 0) {
        throw new RangeError(
          `"${compound.spec.id}" has no unambiguous degree of reduction; ` +
            `cannot target electrons.`,
        );
      }
      return value / (gamma * compound.carbons);
    }
  }
}

function describe(compound: Compound): string {
  return compound.spec.name;
}

function portionWarnings(
  compound: Compound,
  gPerL: number,
  mmolPerL: number,
  alkaliMmolPerL: number,
): Warning[] {
  const warnings: Warning[] = [];
  const name = describe(compound);
  const nameEs = compound.spec.nameEs ?? name;

  const solubility = compound.spec.solubility;
  if (solubility !== undefined && gPerL > solubility.gPerL) {
    warnings.push({
      kind: 'solubility',
      severity: 'error',
      message:
        `${name}: ${gPerL.toFixed(2)} g/L exceeds its solubility of ` +
        `${solubility.gPerL} g/L at ${solubility.celsius} \u00b0C. ` +
        `This recipe will not dissolve.`,
      messageEs:
        `${nameEs}: ${gPerL.toFixed(2)} g/L supera su solubilidad de ` +
        `${solubility.gPerL} g/L a ${solubility.celsius} \u00b0C. ` +
        `Esta receta no se disuelve.`,
    });
  }

  if (alkaliMmolPerL > 0) {
    warnings.push({
      kind: 'counterion',
      severity: 'warn',
      message:
        `${name} introduces ${alkaliMmolPerL.toFixed(1)} mmol/L of alkali ` +
        `counterion. Unless every treatment is matched for it, the cation ` +
        `load is confounded with the carbon source.`,
      messageEs:
        `${nameEs} aporta ${alkaliMmolPerL.toFixed(1)} mmol/L de contraión ` +
        `alcalino. Si no igualas ese aporte en todos los tratamientos, la ` +
        `carga de cationes queda confundida con la fuente de carbono.`,
    });
  }

  const density = compound.spec.liquidDensity;
  if (density !== undefined) {
    const ml = gPerL / density.gPerMl;
    warnings.push({
      kind: 'volumetric',
      severity: 'info',
      message:
        `${name} is a liquid: measure ${ml.toFixed(2)} mL/L rather than ` +
        `weighing ${gPerL.toFixed(2)} g/L (density ${density.gPerMl} g/mL ` +
        `at ${density.celsius} \u00b0C). Volumetric delivery of a viscous or ` +
        `volatile reagent is less accurate than weighing it; weigh it if the ` +
        `carbon dose has to be exact.`,
      messageEs:
        `${nameEs} es l\u00edquido: mide ${ml.toFixed(2)} mL/L en vez de pesar ` +
        `${gPerL.toFixed(2)} g/L (densidad ${density.gPerMl} g/mL a ` +
        `${density.celsius} \u00b0C). Dosificar por volumen un reactivo ` +
        `viscoso o vol\u00e1til es menos exacto que pesarlo; p\u00e9salo si la ` +
        `dosis de carbono debe ser exacta.`,
    });
  }

  if (compound.formula.hydration > 0) {
    warnings.push({
      kind: 'hydrate',
      severity: 'info',
      message:
        `${name} is a hydrate: ${compound.formula.hydration} H2O per ` +
        `formula unit, so ` +
        `${(100 * (1 - 1 / hydrateFactor(compound))).toFixed(0)}% of the ` +
        `weighed mass is water. Check the jar matches this hydration state.`,
      messageEs:
        `${nameEs} es un hidrato: ${compound.formula.hydration} H2O por ` +
        `unidad de f\u00f3rmula, as\u00ed que el ` +
        `${(100 * (1 - 1 / hydrateFactor(compound))).toFixed(0)}% de la masa ` +
        `pesada es agua. Verifica que el frasco tenga esta hidrataci\u00f3n.`,
    });
  }

  const pKa = compound.spec.pKa;
  if (pKa !== undefined && pKa.length > 0 && mmolPerL > 10) {
    warnings.push({
      kind: 'weak-acid',
      severity: 'warn',
      message:
        `${name} is a weak acid or its conjugate base (pKa ` +
        `${pKa.join(', ')}) at ${mmolPerL.toFixed(0)} mmol/L. It will shift ` +
        `the pH of the medium and act as a buffer; set the pH after adding ` +
        `it, not before.`,
      messageEs:
        `${nameEs} es un \u00e1cido d\u00e9bil o su base conjugada (pKa ` +
        `${pKa.join(', ')}) a ${mmolPerL.toFixed(0)} mmol/L. Desplaza el pH ` +
        `del medio y act\u00faa como tamp\u00f3n; ajusta el pH despu\u00e9s ` +
        `de a\u00f1adirlo, no antes.`,
    });
  }

  if (compound.purity < 1) {
    warnings.push({
      kind: 'purity',
      severity: 'info',
      message:
        `${name} is recorded at ${(compound.purity * 100).toFixed(1)}% ` +
        `purity; the mass above is already corrected for it.`,
      messageEs:
        `${nameEs} est\u00e1 registrado con ${(compound.purity * 100).toFixed(1)}% ` +
        `de pureza; la masa indicada ya lo corrige.`,
    });
  }

  if (compound.gamma === null && compound.carbons > 0) {
    warnings.push({
      kind: 'ambiguous-gamma',
      severity: 'warn',
      message:
        `${name} contains an element of ambiguous oxidation state, so its ` +
        `degree of reduction is not computed. Carbon is still exact.`,
      messageEs:
        `${nameEs} contiene un elemento con estado de oxidaci\u00f3n ` +
        `ambiguo, as\u00ed que no se calcula su grado de reducci\u00f3n. El ` +
        `carbono sigue siendo exacto.`,
    });
  }

  return warnings;
}

function hydrateFactor(compound: Compound): number {
  const water = compound.formula.hydration * (2 * 1.008 + 15.999);
  return compound.molarMass / (compound.molarMass - water);
}

function makePortion(
  compound: Compound,
  mmolPerL: number,
  referenceCarbon: number,
  referenceElectrons: number | null,
): Portion {
  const gPerL = (mmolPerL * compound.molarMass) / 1000 / compound.purity;
  const mmolCarbonPerL = mmolPerL * compound.carbons;
  const mmolElectronsPerL =
    compound.gamma === null ? null : mmolCarbonPerL * compound.gamma;
  const alkaliMmolPerL =
    mmolPerL *
    (['Na', 'K', 'Li'] as const).reduce(
      (sum, s) => sum + (compound.formula.atoms[s] ?? 0),
      0,
    );

  return Object.freeze({
    compound,
    gPerL,
    mlPerL: millilitresForMass(compound, gPerL),
    mmolPerL,
    mmolCarbonPerL,
    mmolElectronsPerL,
    mOsmPerL: mmolPerL * compound.particles,
    alkaliMmolPerL,
    carbonRelative:
      referenceCarbon === 0 ? Number.NaN : mmolCarbonPerL / referenceCarbon,
    electronsRelative:
      referenceElectrons === null ||
      referenceElectrons === 0 ||
      mmolElectronsPerL === null
        ? null
        : mmolElectronsPerL / referenceElectrons,
    warnings: portionWarnings(compound, gPerL, mmolPerL, alkaliMmolPerL),
  });
}

/**
 * Build a recipe matching every source to the reference on the given basis.
 *
 * @param reference  the compound the others are matched to
 * @param target     how much of the reference, in any one unit
 * @param sources    the other carbon sources in the experiment
 * @param basis      what to hold constant across treatments
 */
export function equalise(
  reference: Compound,
  target: Target,
  sources: readonly Compound[],
  basis: Basis,
): Recipe {
  const referenceMmol = resolveTarget(reference, target);
  const referenceCarbon = referenceMmol * reference.carbons;
  const referenceElectrons =
    reference.gamma === null ? null : referenceCarbon * reference.gamma;
  const referenceGPerL =
    (referenceMmol * reference.molarMass) / 1000 / reference.purity;

  if (basis === 'electrons' && referenceElectrons === null) {
    throw new RangeError(
      `Cannot equalize on electrons: the reference "${reference.spec.id}" ` +
        `has no unambiguous degree of reduction.`,
    );
  }

  const referencePortion = makePortion(
    reference,
    referenceMmol,
    referenceCarbon,
    referenceElectrons,
  );

  const portions = sources.map((compound) => {
    if (compound.carbons === 0) {
      throw new RangeError(
        `"${compound.spec.id}" contains no carbon and cannot be equalized ` +
          `as a carbon source.`,
      );
    }
    let mmolPerL: number;
    switch (basis) {
      case 'mass':
        mmolPerL =
          (referenceGPerL * compound.purity * 1000) / compound.molarMass;
        break;
      case 'carbon':
        mmolPerL = referenceCarbon / compound.carbons;
        break;
      case 'electrons': {
        if (compound.gamma === null) {
          throw new RangeError(
            `Cannot equalize "${compound.spec.id}" on electrons: its degree ` +
              `of reduction is ambiguous.`,
          );
        }
        mmolPerL = referenceElectrons! / (compound.gamma * compound.carbons);
        break;
      }
    }
    return makePortion(compound, mmolPerL, referenceCarbon, referenceElectrons);
  });

  return Object.freeze({
    basis,
    reference: referencePortion,
    portions,
    warnings: recipeWarnings(basis, referencePortion, portions),
  });
}

function recipeWarnings(
  basis: Basis,
  reference: Portion,
  portions: readonly Portion[],
): Warning[] {
  const warnings: Warning[] = [];

  if (basis === 'mass') {
    const worst = [reference, ...portions]
      .filter((p) => Number.isFinite(p.carbonRelative))
      .reduce((a, b) =>
        Math.abs(Math.log(b.carbonRelative)) >
        Math.abs(Math.log(a.carbonRelative))
          ? b
          : a,
      );
    if (Math.abs(Math.log(worst.carbonRelative)) > 0.02) {
      warnings.push({
        kind: 'unmatched',
        severity: 'error',
        message:
          `Matching on mass does not match carbon. ` +
          `${describe(worst.compound)} delivers ` +
          `${(worst.carbonRelative * 100).toFixed(0)}% of the reference's ` +
          `carbon, so the identity of the source is confounded with its dose.`,
        messageEs:
          `Igualar por masa no iguala el carbono. ` +
          `${worst.compound.spec.nameEs ?? describe(worst.compound)} aporta el ` +
          `${(worst.carbonRelative * 100).toFixed(0)}% del carbono de la ` +
          `referencia, as\u00ed que la identidad de la fuente queda ` +
          `confundida con su dosis.`,
      });
    }
  }

  if (basis === 'carbon') {
    const spread = portions
      .map((p) => p.electronsRelative)
      .filter((v): v is number => v !== null);
    if (spread.length > 0) {
      const extreme = spread.reduce((a, b) =>
        Math.abs(Math.log(b)) > Math.abs(Math.log(a)) ? b : a,
      );
      if (Math.abs(Math.log(extreme)) > 0.02) {
        warnings.push({
          kind: 'unmatched',
          severity: 'info',
          message:
            `Carbon is matched, but reducing power is not: one source ` +
            `delivers ${(extreme * 100).toFixed(0)}% of the reference's ` +
            `electrons. Equal carbon is not equal energy.`,
          messageEs:
            `El carbono queda igualado, pero el poder reductor no: una ` +
            `fuente aporta el ${(extreme * 100).toFixed(0)}% de los ` +
            `electrones de la referencia. Igual carbono no es igual ` +
            `energ\u00eda.`,
        });
      }
    }
  }

  const osmolalities = [reference, ...portions].map((p) => p.mOsmPerL);
  const ratio = Math.max(...osmolalities) / Math.min(...osmolalities);
  if (ratio > 1.5) {
    warnings.push({
      kind: 'osmolality',
      severity: 'warn',
      message:
        `Osmolality differs ${ratio.toFixed(1)}-fold across treatments ` +
        `(${Math.min(...osmolalities).toFixed(0)}\u2013` +
        `${Math.max(...osmolalities).toFixed(0)} mOsm/L from the carbon ` +
        `source alone). Consider an osmotic balancer such as sorbitol.`,
      messageEs:
        `La osmolalidad var\u00eda ${ratio.toFixed(1)} veces entre ` +
        `tratamientos (${Math.min(...osmolalities).toFixed(0)}\u2013` +
        `${Math.max(...osmolalities).toFixed(0)} mOsm/L solo por la ` +
        `fuente de carbono). Considera un balanceador osm\u00f3tico como ` +
        `sorbitol.`,
    });
  }

  return warnings;
}

// --- What a carbon source costs to grow on ---------------------------------

export interface DissipationEstimate {
  /** Gibbs energy to be dissipated per C-mol of biomass made, kJ. */
  readonly kJPerCmolBiomass: number;
  readonly carbons: number;
  readonly gamma: number;
  readonly warnings: readonly string[];
}

/**
 * Gibbs energy a microbial system must dissipate to make one C-mol of
 * biomass from a given carbon source, by the correlation of Heijnen and
 * van Dijken (1992), their equation (1):
 *
 *     D = 200 + 18(6 - C)^1.8 + exp{ [(3.8 - gamma)^2]^0.16 (3.6 + 0.4 C) }
 *
 * with C the number of carbon atoms in the source and gamma its degree
 * of reduction. Both are quantities this project already derives from a
 * chemical formula, which is why the correlation can be offered for any
 * compound rather than only for a table of them.
 *
 * This is the answer to a question the project had left open. Equalizing
 * carbon between treatments leaves the energy unequal, and the project
 * had no way to say by how much: Thornton's rule relates energy to the
 * degree of reduction but was never traced to a usable form here. This
 * correlation is in exactly the two variables available, is published,
 * and comes with its authors' own statement of how well it does.
 *
 * It is a first estimate and nothing more. The authors write that it
 * gives the value for an arbitrary carbon source "with 30% error", and
 * reproducing their own Table VE here gives a mean absolute logarithmic
 * error of 0.25, which is the same 30%. Two sources with the same carbon
 * number and the same degree of reduction get the same answer even when
 * they measure differently: glycerol and propionate are both C3 at gamma
 * 4.67, and the paper's own measurements for them are 335 and 556.
 *
 * A higher dissipation means a less efficient substrate: more of the
 * energy has to be thrown away to build a C-mol of biomass, so less
 * biomass comes from the same carbon.
 */
export function dissipationPerCmolBiomass(
  carbons: number,
  gamma: number,
): DissipationEstimate {
  if (!Number.isFinite(carbons) || carbons < 1) {
    throw new RangeError(
      `The correlation needs an organic carbon source; got ${carbons} carbons.`,
    );
  }
  if (!Number.isFinite(gamma)) {
    throw new RangeError(`The degree of reduction must be a number; got ${gamma}.`);
  }

  const value =
    200 +
    18 * (6 - carbons) ** 1.8 +
    Math.exp(((3.8 - gamma) ** 2) ** 0.16 * (3.6 + 0.4 * carbons));

  const warnings: string[] = [
    'A first estimate, with the 30% error its authors state. It is a ' +
      'correlation in carbon number and degree of reduction alone, so two ' +
      'sources that share both get the same answer however differently ' +
      'they behave: glycerol and propionate are both three carbons at a ' +
      'degree of reduction of 4.67, and the measurements behind the ' +
      'correlation put them at 335 and 556.',
  ];
  if (carbons > 6) {
    warnings.push(
      `The correlation was fitted over carbon sources from one to six ` +
        `carbons, with a term in (6 - C) that grows steeply outside that ` +
        `range. At ${carbons} carbons it is an extrapolation.`,
    );
  }
  if (gamma < 0 || gamma > 8) {
    warnings.push(
      `The data behind the correlation span degrees of reduction from 0 ` +
        `to 8. At ${gamma.toFixed(2)} it is an extrapolation.`,
    );
  }
  warnings.push(
    'It also assumes no reversed electron transport. For a lithotroph ' +
      'that needs it, the authors report a flat 3500 kJ per C-mol instead, ' +
      'and this correlation does not apply at all.',
  );

  return Object.freeze({
    kJPerCmolBiomass: value,
    carbons,
    gamma,
    warnings: Object.freeze(warnings),
  });
}
