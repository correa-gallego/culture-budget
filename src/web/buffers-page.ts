/**
 * Choosing a buffer, and making it up.
 *
 * A survey of what is published turned up no open-source buffer
 * calculator meant for culture media that corrects the pKa for ionic
 * strength. The commercial ones do it and say so; the free ones mostly
 * do not. That correction is the whole reason this page exists, because
 * it is not a refinement:
 *
 *   A tabulated pKa is a thermodynamic constant, defined where every
 *   activity coefficient is one. A medium is not there. At the ionic
 *   strength of an ordinary defined medium the apparent pKa of acetate
 *   is about a tenth of a unit lower, and of the third dissociation of
 *   citrate more than half a unit lower. Half a unit is a factor of
 *   three in what you weigh.
 *
 * The page answers three questions in the order they arise: whether this
 * buffer suits the pH at all, what to weigh of the acid and of its salt,
 * and what the buffer costs the rest of the medium in ionic strength,
 * osmolality and carbon.
 */

import { bufferDocument } from '../core/documents.ts';
import { exportActions, pageContext } from './exports.ts';
import { figure, niceTicks } from './figure.ts';
import {
  bufferComposition,
  bufferIonicStrength,
  bufferRecipe,
  osmolality,
  type BufferComposition,
  type BufferRecipe,
} from '../core/solution.ts';
import { compound, loadLibrary } from '../core/library.ts';
import { gramsPerLitre, type Compound } from '../core/compound.ts';
import {
  byId,
  el,
  formula,
  noteList,
  numberField,
  provenanceBlock,
  replace,
  selectField,
  sig,
} from './dom.ts';
import {
  followAddress,
  numberFrom,
  oneOf,
  readState,
  writeState,
} from './state.ts';

/** Every compound that carries a pKa and is not itself a salt. */
function buffers(): readonly Compound[] {
  const library = loadLibrary();
  return [...library.compounds.values()]
    .filter(
      (candidate) =>
        candidate.spec.pKa !== undefined &&
        candidate.spec.pKa.length > 0 &&
        candidate.spec.conjugateAcid === undefined &&
        !(candidate.spec.tags ?? []).includes('salt'),
    )
    .sort((a, b) => a.spec.name.localeCompare(b.spec.name));
}

/** The salts on the shelf that pair with this acid. */
function partners(acid: Compound): readonly Compound[] {
  return [...loadLibrary().compounds.values()].filter(
    (candidate) => candidate.spec.conjugateAcid === acid.spec.id,
  );
}

/**
 * Capacity against pH, with the useful window marked.
 *
 * The curve is what tells a reader whether the buffer suits the pH at
 * all, and it does so faster than the number does: the peak is at the
 * pKa and the shoulders fall away within a unit either side. Both pKa
 * values are drawn, the tabulated one and the apparent one, because the
 * gap between the lines is the correction made visible.
 */
function capacityFigure(
  subject: Compound,
  targetPh: number,
  totalMmolPerL: number,
  ionic: number | null,
): HTMLElement {
  const points: (readonly [number, number])[] = [];
  for (let pH = 2; pH <= 12.001; pH += 0.05) {
    points.push([
      pH,
      bufferComposition(subject, pH, totalMmolPerL, {
        ionicStrengthMolPerL: ionic ?? undefined,
      }).capacityMmolPerLPerPh,
    ]);
  }
  const uncorrected: (readonly [number, number])[] =
    ionic === null
      ? []
      : (() => {
          const out: (readonly [number, number])[] = [];
          for (let pH = 2; pH <= 12.001; pH += 0.05) {
            out.push([
              pH,
              bufferComposition(subject, pH, totalMmolPerL).capacityMmolPerLPerPh,
            ]);
          }
          return out;
        })();

  const here = bufferComposition(subject, targetPh, totalMmolPerL, {
    ionicStrengthMolPerL: ionic ?? undefined,
  });
  // Framed on the buffer's own peak rather than on the whole curve. Water
  // takes over below pH 3 and above pH 11 and runs away; scaling to that
  // would squash the part the reader came for into the floor.
  const peak = Math.max(
    ...points.filter(([x]) => x >= 3 && x <= 11).map(([, y]) => y),
  );
  const ceiling = Math.max(peak * 1.18, 1);

  return figure(
    [
      {
        title: 'Where this buffer works',
        x: {
          min: 2,
          max: 12,
          label: 'pH',
          ticks: [2, 4, 6, 8, 10, 12],
        },
        y: {
          min: 0,
          max: ceiling,
          label: 'Buffer capacity (mmol/L per pH unit)',
          ticks: niceTicks(ceiling, 4),
        },
        curves: [
          ...(uncorrected.length === 0
            ? []
            : [
                {
                  points: uncorrected,
                  tone: 'soft' as const,
                  label: 'at zero ionic strength',
                  // On the flank where the two curves are furthest apart.
                  labelNear:
                    1 +
                    uncorrected.reduce((best, point) =>
                      point[0] > 3.5 && point[0] < 8 && point[1] > best[1] ? point : best,
                    [4.7, 0] as readonly [number, number])[0],
                },
              ]),
          {
            points,
            tone: 'main' as const,
            label:
              ionic === null
                ? 'at zero ionic strength'
                : `at I = ${sig(ionic, 3)} mol/L`,
            labelNear: 3.1,
          },
        ],
        lines: [{ x: targetPh, tone: 'own', label: 'your pH' }],
        marks: [
          {
            x: targetPh,
            y: here.capacityMmolPerLPerPh,
            tone: 'own',
            label: `${sig(here.capacityMmolPerLPerPh, 3)} mmol/L`,
            anchor: 'start',
          },
        ],
      },
    ],
    'Buffer capacity against pH. It peaks at the pKa and falls to about a ' +
      'third of the peak one pH unit away, so a buffer is useful within ' +
      'about a unit of its own pKa and not outside it.',
    'The peak sits at the pKa. One pH unit away the capacity is exactly ' +
      '40/121 of it, a third rather than the quarter intuition suggests. ' +
      'Where two curves are drawn, the gap between them is what the ionic ' +
      'strength of the medium does to the tabulated constant.',
  );
}

export function mount(): void {
  followAddress();
  const initial = readState();
  const available = buffers();
  const output = el('div', {});
  const exportSlot = el('div', {});
  const rerender = () => render();

  const choice = selectField({
    label: 'Buffer',
    values: available.map((b) => b.spec.id),
    labels: (id) =>
      available.find((b) => b.spec.id === id)?.spec.name ?? id,
    selected: oneOf(
      initial,
      'buffer',
      available.map((b) => b.spec.id),
      available[0]?.spec.id ?? '',
    ),
    onChange: rerender,
  });
  const ph = numberField({
    label: 'Target pH',
    value: numberFrom(initial, 'ph', 5),
    step: 'any',
    onInput: rerender,
  });
  const total = numberField({
    label: 'Total buffer (mmol/L)',
    value: numberFrom(initial, 'total', 50),
    step: 'any',
    onInput: rerender,
  });
  const ionicField = numberField({
    label: 'Ionic strength of the medium (mol/L)',
    value: numberFrom(initial, 'ionic', 0.15),
    step: 'any',
    onInput: rerender,
  });
  const correct = el('input', {
    type: 'checkbox',
    id: 'correct-pka',
    checked: initial.correct !== 'no',
    onchange: rerender,
  }) as HTMLInputElement;

  function render(): void {
    const subject = compound(choice.select.value);
    const targetPh = Number(ph.input.value);
    const totalMmolPerL = Number(total.input.value);
    const ionic = correct.checked ? Number(ionicField.input.value) : null;

    writeState({
      buffer: choice.select.value,
      ph: ph.input.value,
      total: total.input.value,
      ionic: ionicField.input.value,
      correct: correct.checked ? 'yes' : 'no',
    });

    // Both of these refuse an ionic strength the Davies equation cannot
    // speak to, so both are inside the guard.
    let composition: BufferComposition;
    let recipe: BufferRecipe;
    const salt = partners(subject)[0] ?? null;
    try {
      composition = bufferComposition(subject, targetPh, totalMmolPerL, {
        ionicStrengthMolPerL: ionic ?? undefined,
      });
      recipe = bufferRecipe(subject, targetPh, totalMmolPerL, {
        ionicStrengthMolPerL: ionic ?? undefined,
      });
    } catch (error) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
      replace(exportSlot);
      return;
    }

    // What the buffer itself costs the medium. One pool of buffer ion at
    // the charge it carries at this pH, plus the counterions the salt
    // brought with it.
    const addedIonic = bufferIonicStrength({
      salt,
      saltMmolPerL: recipe.saltMmolPerL,
      totalMmolPerL,
      pH: targetPh,
      pKa: recipe.pKaUsed,
    });
    const addedOsm = osmolality([
      ...(salt === null
        ? []
        : [{ compound: salt, mmolPerL: recipe.saltMmolPerL }]),
      { compound: subject, mmolPerL: recipe.acidMmolPerL },
    ]).mOsmPerL;

    const document_ = bufferDocument(
      {
        acid: subject,
        salt,
        targetPh,
        totalMmolPerL,
        ionicStrengthMolPerL: ionic,
        composition,
        recipe,
        addedIonicStrengthMolPerL: addedIonic,
        addedMOsmPerL: addedOsm,
      },
      pageContext(),
    );
    replace(exportSlot, exportActions(document_, { printTarget: 'card' }));

    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        sig(composition.capacityMmolPerLPerPh, 3),
        el(
          'span',
          { class: 'headline-unit' },
          ' mmol/L of acid absorbed per pH unit',
        ),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        composition.pKaShift === 0
          ? `Using the tabulated pKa of ${sig(composition.pKaThermodynamic, 3)}, ` +
            `which is the value at zero ionic strength.`
          : `The tabulated pKa is ${sig(composition.pKaThermodynamic, 3)}. At ` +
            `I = ${sig(ionic ?? 0, 3)} mol/L the apparent pKa is ` +
            `${sig(composition.pKaUsed, 3)}, so the ratio to mix differs by a ` +
            `factor of ${sig(10 ** Math.abs(composition.pKaShift), 3)} from ` +
            `the uncorrected one.`,
      ),
      capacityFigure(subject, targetPh, totalMmolPerL, ionic),
      salt === null
        ? el(
            'p',
            { class: 'muted' },
            'The free acid of this compound is not in the library, so no ' +
              'weighing split is given. The capacity above still holds.',
          )
        : weighTable(subject, salt, recipe.acidMmolPerL, recipe.saltMmolPerL),
      ionic !== null && addedIonic > ionic
        ? el(
            'p',
            { class: 'error' },
            `The buffer alone contributes ${sig(addedIonic, 3)} mol/L of ` +
              `ionic strength, which is more than the ${sig(ionic, 3)} mol/L ` +
              `you entered for the whole medium. The correction above was ` +
              `made at a figure the medium cannot have. Raise the ionic ` +
              `strength to at least this, or use less buffer: a ` +
              `triply charged ion such as citrate contributes nine times ` +
              `what a sodium ion does, per mole.`,
          )
        : null,
      el(
        'p',
        { class: 'intermediate' },
        `This buffer adds ${sig(addedIonic, 3)} mol/L of ionic strength, ` +
          `${sig(addedOsm, 3)} mOsm/L of osmolality and ` +
          `${sig(totalMmolPerL * subject.carbons, 3)} mmol/L of carbon to the ` +
          `medium. The carbon is the one most often forgotten: a 50 mmol/L ` +
          `citrate buffer is 300 mmol/L of carbon, which is a carbon source.`,
      ),
      noteList([...composition.warnings, ...recipe.warnings], 'warn'),
      provenanceBlock({
        summary: 'Why the tabulated pKa is not the one to use',
        equation:
          'pH = pKa + log([A]/[HA]) + log(gamma_A / gamma_HA),  so  pKa_apparent = pKa - A f(I) (2i - 2z - 1)',
        explanation:
          'Henderson-Hasselbalch is exact in activities and approximate in ' +
          'concentrations. The tabulated constant is defined at zero ionic ' +
          'strength, where the two coincide. At any real ionic strength the ' +
          'charged species is stabilized more than the neutral one, which ' +
          'moves the apparent constant, and it moves further for each ' +
          'successive dissociation because the charges are larger. The ' +
          'activity coefficients here come from the Davies equation, which ' +
          'is itself empirical and is quoted only up to about 0.5 mol/L. ' +
          'The split of acid and salt to weigh is a proton balance over the ' +
          'whole protonation distribution rather than a ratio from one ' +
          'dissociation, so it is right for a polyprotic buffer too.',
        citations: [...loadLibrary().sources.values()]
          .filter((source) =>
            [
              'van-slyke-1922',
              'pka-aggregated',
              'davies-1962',
              'debye-huckel-constant',
            ].includes(source.id),
          )
          .map((source) => ({
            citation: source.citation,
            status: source.status,
            doi: source.doi,
            url: source.url,
          })),
      }),
    );
  }

  replace(
    byId('main'),
    el(
      'div',
      { class: 'subpanel' },
      el('h3', {}, 'The buffer'),
      el('div', { class: 'row' }, choice.field, ph.field, total.field, ionicField.field),
      el(
        'label',
        { class: 'checkbox', for: 'correct-pka' },
        correct,
        el('span', {}, 'Correct the pKa for that ionic strength'),
      ),
      output,
    ),
    el(
      'div',
      { class: 'subpanel' },
      el('h3', {}, 'Take it with you'),
      exportSlot,
    ),
  );
  render();
}

function weighTable(
  acid: Compound,
  salt: Compound,
  acidMmolPerL: number,
  saltMmolPerL: number,
): HTMLElement {
  const row = (subject: Compound, mmolPerL: number) =>
    el(
      'li',
      {},
      el('span', { class: 'compound-name' }, subject.spec.name),
      formula(subject.spec.formula),
      el(
        'div',
        { class: 'card-amount' },
        `${sig(gramsPerLitre(subject, mmolPerL), 4)} g/L`,
        el('span', { class: 'card-check' }, `  (${sig(mmolPerL, 4)} mmol/L)`),
      ),
    );
  return el(
    'div',
    { class: 'card' },
    el('h3', {}, 'Weigh, per liter'),
    el(
      'p',
      { class: 'card-meta' },
      'Dissolve both in most of the water, check the pH, then make up to ' +
        'volume. The split is a starting point and not a substitute for a ' +
        'meter.',
    ),
    el('ol', { class: 'card-list' }, row(acid, acidMmolPerL), row(salt, saltMmolPerL)),
  );
}

mount();
