/**
 * Turning a result into something that leaves the screen.
 *
 * The workflow this project serves ends at a balance and, later, at a
 * manuscript. Neither accepts a web page. Three outputs, all pure functions
 * of a recipe:
 *
 *   recipeDocument  a JSON record, versioned and hashed, that regenerates
 *                   the same result years later. This is the artefact a DOI
 *                   would actually be citing.
 *   recipeCsv       a flat table for a balance, a pipetting robot, or the
 *                   spreadsheet someone insists on keeping.
 *   methodsText     a paragraph for a methods section, stating what was
 *                   matched, what was not, and the figures for both.
 *
 * `methodsText` is the one that matters most and is the easiest to
 * underestimate. The confound this tool exists to surface has to survive
 * into the write-up, or the paper still says "10 g/L each".
 */

import type { Portion, Recipe } from './carbon.ts';

/**
 * The methods paragraph.
 *
 * This is all that remains here that is specific to carbon equalisation.
 * The document builders, including this calculator's, live together in
 * documents.ts; a methods paragraph for a manuscript is prose that no
 * other calculator in the suite produces, so it stays its own thing.
 */

import type { DocumentContext } from './document.ts';

export type { DocumentContext } from './document.ts';
export { DOCUMENT_SCHEMA } from './document.ts';

const BASIS_PROSE: Record<string, { en: string; es: string }> = {
  mass: {
    en: 'equal mass concentration',
    es: 'igual concentración másica',
  },
  carbon: {
    en: 'equal molar carbon',
    es: 'igual carbono molar',
  },
  electrons: {
    en: 'equal electron equivalents',
    es: 'iguales equivalentes de electrones',
  },
};

/** The compound's name in the requested language, falling back to English. */
function nameIn(portion: Portion, language: 'en' | 'es'): string {
  const spec = portion.compound.spec;
  return language === 'es' ? (spec.nameEs ?? spec.name) : spec.name;
}

function listNames(
  portions: readonly Portion[],
  language: 'en' | 'es',
): string {
  const names = portions.map((p) => nameIn(p, language));
  if (names.length <= 1) return names.join('');
  const conjunction = language === 'es' ? ' y ' : ' and ';
  return `${names.slice(0, -1).join(', ')}${conjunction}${names.at(-1)}`;
}

/** Concentrations as prose, in the requested language. */
function amountsIn(
  portions: readonly Portion[],
  language: 'en' | 'es',
): string {
  return portions
    .map((p) => {
      const volume = p.mlPerL === null ? '' : ` (${p.mlPerL.toFixed(2)} mL/L)`;
      return `${nameIn(p, language)} ${p.gPerL.toFixed(3)} g/L${volume}`;
    })
    .join('; ');
}

/** Degrees of reduction as prose, in the requested language. */
function gammasIn(
  portions: readonly Portion[],
  language: 'en' | 'es',
): string {
  return portions
    .map(
      (p) =>
        `${nameIn(p, language)} ` +
        `${p.compound.gamma === null ? 'n/a' : p.compound.gamma.toFixed(2)}`,
    )
    .join(', ');
}

/**
 * A methods paragraph, in English and Spanish.
 *
 * Written to state the residual confound rather than to sound finished. A
 * methods section that says carbon was matched, without saying that
 * electrons were not, reproduces the problem this tool was built to expose.
 */
export function methodsText(
  recipe: Recipe,
  context: DocumentContext,
): { readonly en: string; readonly es: string } {
  const all = [recipe.reference, ...recipe.portions];
  const basis = BASIS_PROSE[recipe.basis] ?? BASIS_PROSE.carbon;
  const reference = recipe.reference;

  const osmolalities = all.map((p) => p.mOsmPerL);
  const osmolalitySpread =
    Math.max(...osmolalities) / Math.min(...osmolalities);

  const electronSpread = all
    .map((p) => p.electronsRelative)
    .filter((v): v is number => v !== null);
  const extremeElectrons =
    electronSpread.length === 0
      ? null
      : electronSpread.reduce((a, b) =>
          Math.abs(Math.log(b)) > Math.abs(Math.log(a)) ? b : a,
        );

  const hydrates = all.filter((p) => p.compound.formula.hydration > 0);
  const alkali = all.filter((p) => p.alkaliMmolPerL > 0);

  const en = [
    `Carbon sources were equalized on a basis of ${basis.en} at ` +
      `${reference.mmolCarbonPerL.toFixed(1)} mmol C/L, referenced to ` +
      `${nameIn(reference, 'en')} at ${reference.gPerL.toFixed(3)} g/L. ` +
      `Concentrations were: ${amountsIn(all, 'en')}.`,
    hydrates.length === 0
      ? `All masses are for the anhydrous compounds.`
      : `Masses are stated for the compound as weighed, water of hydration ` +
        `included (${listNames(hydrates, 'en')}).`,
    `Degrees of reduction (gamma, electron equivalents per carbon, ` +
      `referenced to CO2, H2O and NH3) were: ${gammasIn(all, 'en')}.`,
    extremeElectrons === null || Math.abs(Math.log(extremeElectrons)) <= 0.02
      ? `Reducing power was matched across treatments.`
      : `Reducing power was therefore not matched: one treatment delivered ` +
        `${(extremeElectrons * 100).toFixed(0)}% of the reference's electron ` +
        `equivalents. Equal carbon is not equal energy, and the residual ` +
        `difference in reducing power is a known confound of this design.`,
    alkali.length === 0
      ? `No alkali counterion was introduced with the carbon sources.`
      : `Alkali counterion load differed across treatments ` +
        `(${alkali.map((p) => `${nameIn(p, 'en')} ${p.alkaliMmolPerL.toFixed(1)} mmol/L`).join(', ')}) ` +
        `and was not balanced.`,
    `Osmolality from the carbon source alone, computed as a ` +
      `strong-electrolyte upper bound with an osmotic coefficient of one, ` +
      `ranged from ${Math.min(...osmolalities).toFixed(0)} to ` +
      `${Math.max(...osmolalities).toFixed(0)} mOsm/L ` +
      `(${osmolalitySpread.toFixed(1)}-fold).`,
    `Concentrations were computed from chemical formulas with ` +
      `culture-budget ` +
      `v${context.engineVersion} (data ${context.dataHash}); no molar mass ` +
      `or carbon content was entered by hand.`,
  ].join(' ');

  const es = [
    `Las fuentes de carbono se igualaron sobre una base de ${basis.es} a ` +
      `${reference.mmolCarbonPerL.toFixed(1)} mmol C/L, con referencia a ` +
      `${nameIn(reference, 'es')} a ${reference.gPerL.toFixed(3)} g/L. ` +
      `Las concentraciones fueron: ${amountsIn(all, 'es')}.`,
    hydrates.length === 0
      ? `Todas las masas corresponden a los compuestos anhidros.`
      : `Las masas se indican para el compuesto tal como se pesa, incluida ` +
        `el agua de hidratación (${listNames(hydrates, 'es')}).`,
    `Los grados de reducción (gamma, equivalentes de electrones por carbono, ` +
      `referidos a CO2, H2O y NH3) fueron: ${gammasIn(all, 'es')}.`,
    extremeElectrons === null || Math.abs(Math.log(extremeElectrons)) <= 0.02
      ? `El poder reductor quedó igualado entre tratamientos.`
      : `El poder reductor, por tanto, no quedó igualado: un tratamiento ` +
        `aportó el ${(extremeElectrons * 100).toFixed(0)}% de los ` +
        `equivalentes de electrones de la referencia. Igual carbono no es ` +
        `igual energía, y esa diferencia residual es un factor de confusión ` +
        `conocido de este diseño.`,
    alkali.length === 0
      ? `Las fuentes de carbono no aportaron contraiones alcalinos.`
      : `La carga de contraión alcalino difirió entre tratamientos ` +
        `(${alkali.map((p) => `${nameIn(p, 'es')} ${p.alkaliMmolPerL.toFixed(1)} mmol/L`).join(', ')}) ` +
        `y no se compensó.`,
    `La osmolalidad debida solo a la fuente de carbono, calculada como cota ` +
      `superior de electrolito fuerte con coeficiente osmótico igual a uno, ` +
      `varió entre ${Math.min(...osmolalities).toFixed(0)} y ` +
      `${Math.max(...osmolalities).toFixed(0)} mOsm/L ` +
      `(factor ${osmolalitySpread.toFixed(1)}).`,
    `Las concentraciones se calcularon a partir de fórmulas químicas con ` +
      `culture-budget v${context.engineVersion} (datos ${context.dataHash}); ` +
      `ninguna masa molar ni contenido de carbono se introdujo a mano.`,
  ].join(' ');

  return Object.freeze({ en, es });
}
