/**
 * Serial transfer: generations, bottlenecks and effective population size.
 *
 * The contribution of this page is the thing most calculators would hide:
 * **there is no single effective population size**. Three published
 * estimators disagree by more than two-fold on the same protocol, because
 * they answer different questions, and the page shows all three side by
 * side with what each one assumes. Picking one and calling it "Ne" would be
 * easier to read and would be wrong.
 *
 * The page also defuses a convention trap that inverts published advice.
 * The literature writes D for both the dilution factor (250, for a 1:250
 * transfer) and the per-cell survival probability (0.004, the same
 * transfer). Wahl's "optimal dilution ratio of 0.1-0.2" is a survival
 * probability -- a 1:5 to 1:10 transfer, far milder than most protocols
 * use. Read as a dilution factor it says the opposite. Nothing on this page
 * is labeled with a bare D.
 */

import './topbar.ts';
import { transferDocument } from '../core/documents.ts';
import { exportActions, pageContext } from './exports.ts';
import {
  effectiveSizes,
  optimalDilutionFixedCycle,
  relativeAdaptationRate,
  reviewProtocol,
  summarise,
  type TransferProtocol,
} from '../core/transfer.ts';
import { equivalentDilutionRate } from '../core/chemostat.ts';
import {
  byId,
  count,
  el,
  figures,
  languageToggle,
  numberField,
  provenanceBlock,
  replace,
  severityLabel,
  sig,
  type Child,
} from './dom.ts';
import { figure } from './figure.ts';
import { followAddress, numberFrom, readState, writeState } from './state.ts';

/** The adaptation rate against the severity of the transfer. */
function costFigure(
  fold: number,
  optimum: number,
  efficiency: (fold: number) => number,
): HTMLElement {
  const max = Math.max(2000, fold * 2);
  const steps = 160;
  const points = Array.from({ length: steps + 1 }, (_, index) => {
    const x = 1.1 * (max / 1.1) ** (index / steps);
    return [x, efficiency(x) * 100] as const;
  });
  const own = fold > 1.1 ? efficiency(fold) * 100 : null;
  return figure(
    [
      {
        title: 'Rate of adaptation at a fixed cycle length',
        x: {
          min: 1.1,
          max,
          log: true,
          label: 'Dilution at each transfer',
          ticks: [2, 5, 10, 100, 1000],
          format: (value) => `1:${value}`,
        },
        y: {
          min: 0,
          max: 108,
          label: '% of the best achievable',
          ticks: [0, 25, 50, 75, 100],
        },
        curves: [{ points, tone: 'main' }],
        marks: [
          { x: optimum, y: 100, tone: 'open', label: `Best, 1:${sig(optimum, 3)}` },
          ...(own === null
            ? []
            : [{ x: fold, y: own, tone: 'own' as const, label: `Yours, ${own.toFixed(0)}%` }]),
        ],
        read: (x) => `1:${sig(x, 3)} gives ${(efficiency(x) * 100).toFixed(0)}%`,
      },
    ],
    `Relative rate of adaptation against dilution factor. It peaks at ` +
      `1:${sig(optimum, 3)}` +
      (own === null ? '.' : ` and this protocol reaches ${own.toFixed(0)}% of the peak.`),
    'Computed from the same expression as the table below. Move over the curve ' +
      'to read it at any transfer.',
  );
}

export function mount(): void {
  const state = readState();
  const output = byId('output');
  const rerender = () => render();

  const language = languageToggle(
    (readState().lang === 'es' ? 'es' : 'en') as 'en' | 'es',
    rerender,
  );

  const dilution = numberField({
    label: 'Transfer is 1 : N',
    value: numberFrom(state, 'fold', 100),
    min: '1',
    onInput: rerender,
  });
  const density = numberField({
    label: 'Cells per mL just after a transfer',
    value: numberFrom(state, 'density', 1e7),
    onInput: rerender,
  });
  const volume = numberField({
    label: 'Culture volume (mL)',
    value: numberFrom(state, 'volume', 10),
    onInput: rerender,
  });
  const cycle = numberField({
    label: 'Hours between transfers',
    value: numberFrom(state, 'cycle', 24),
    onInput: rerender,
  });
  const transfers = numberField({
    label: 'Number of transfers',
    value: numberFrom(state, 'transfers', 100),
    step: '1',
    onInput: rerender,
  });
  const growth = numberField({
    label: 'Growth rate (1/h), for the adaptation estimator',
    value: numberFrom(state, 'mu', 1),
    onInput: rerender,
  });

  function protocol(): TransferProtocol {
    return {
      dilutionFactor: Number(dilution.input.value),
      bottleneckDensityPerMl: Number(density.input.value) || undefined,
      volumeMl: Number(volume.input.value) || undefined,
      cycleHours: Number(cycle.input.value) || undefined,
      transfers: Number(transfers.input.value) || undefined,
      growthRatePerHour: Number(growth.input.value) || undefined,
    };
  }

  /** What a protocol gives up, as a fraction of the achievable rate. */
  function efficiency(fold: number): number {
    return (
      relativeAdaptationRate(fold, 'fixed-cycle') /
      relativeAdaptationRate(optimalDilutionFixedCycle(), 'fixed-cycle')
    );
  }

  function render(): void {
    const current = protocol();
    writeState({
      lang: language.current(),
      fold: String(current.dilutionFactor),
      density: String(current.bottleneckDensityPerMl ?? ''),
      volume: String(current.volumeMl ?? ''),
      cycle: String(current.cycleHours ?? ''),
      transfers: String(current.transfers ?? ''),
      mu: String(current.growthRatePerHour ?? ''),
    });
    output.setAttribute('data-lang', language.current());

    const below = [density, volume, cycle, transfers, growth].find(
      ({ input }) => input.validity.rangeUnderflow,
    );
    if (below !== undefined) {
      replace(
        output,
        el('p', { class: 'error' }, 'Every setting has to be zero or more.'),
      );
      return;
    }

    let summary;
    let estimates;
    let verdicts;
    try {
      summary = summarise(current);
      estimates = effectiveSizes(current);
      verdicts = reviewProtocol(current);
    } catch (error) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
      return;
    }

    const optimum = optimalDilutionFixedCycle();
    const relative = current.dilutionFactor > 1 ? efficiency(current.dilutionFactor) : 1;

    // The three estimators, which is the point of the page.
    const finite = estimates
      .map((e) => e.value)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const spread =
      finite.length > 1 ? Math.max(...finite) / Math.min(...finite) : null;

    const comparison: Child[] = [1.5, 2, 5, 10, 100, 1000].map((fold) =>
      el(
        'tr',
        {
          class:
            Math.abs(fold - current.dilutionFactor) < 1e-9 ? 'reference-row' : '',
        },
        el('th', { scope: 'row' }, `1 : ${fold}`),
        el('td', {}, sig(Math.log2(fold), 3)),
        el('td', {}, `${(efficiency(fold) * 100).toFixed(0)}%`),
        el(
          'td',
          {},
          current.cycleHours === undefined
            ? '\u2013'
            : sig((Math.log2(fold) * 24) / current.cycleHours, 3),
        ),
      ),
    );

    replace(
      output,
      el('h2', {}, 'The protocol'),
      el(
        'p',
        { class: 'headline' },
        sig(summary.generationsPerCycle, 3),
        el('span', { class: 'headline-unit' }, ' generations per cycle'),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        `A 1:${Number(summary.dilutionFactor.toPrecision(4))} transfer gives each cell a ` +
          `${sig(summary.survival, 3)} chance of being carried ` +
          `over. That survival probability is what the literature calls D; ` +
          `it is not the dilution factor, and reading one for the other ` +
          `inverts the published advice.`,
      ),
      figures([
        ['Doublings to refill the culture', sig(summary.generationsPerCycle, 4)],
        ['Per-cell survival at a transfer', sig(summary.survival, 3)],
        summary.bottleneckCells === null
          ? null
          : ['Cells at the bottleneck', count(summary.bottleneckCells)],
        summary.finalCells === null
          ? null
          : ['Cells at the end of a cycle', count(summary.finalCells)],
        summary.impliedDoublingHours === null
          ? null
          : [
              'Mean doubling time this implies',
              `${sig(summary.impliedDoublingHours, 3)} h`,
            ],
        summary.totalGenerations === null
          ? null
          : ['Generations over the experiment', count(summary.totalGenerations)],
        summary.totalDays === null
          ? null
          : ['Days at the bench', sig(summary.totalDays, 3)],
        current.cycleHours === undefined
          ? null
          : [
              'Equivalent chemostat dilution rate',
              `${sig(equivalentDilutionRate(summary.generationsPerCycle, current.cycleHours), 3)} /h`,
            ],
      ]),

      el('h2', {}, 'Effective population size'),
      el(
        'p',
        { class: 'muted' },
        'There is no single effective population size, and this is the ' +
          'reason the page exists. The three estimators below answer ' +
          'different questions, and quoting one as \u201cNe\u201d without ' +
          'saying which is the error. They are not equally sound, and each ' +
          'says below what it rests on: one is a rule of thumb with no ' +
          'derivation, one is exact for the quantity it averages, and one ' +
          'is published with a factor of two this project could not ' +
          'resolve. Read those lines before quoting any of the numbers.',
      ),
      el(
        'div',
        { class: 'estimators' },
        ...estimates.map((estimate) =>
          el(
            'div',
            { class: 'estimator' },
            el(
              'div',
              { class: 'estimator-head' },
              el('h3', {}, estimate.label),
              el('p', { class: 'estimator-value' }, count(estimate.value)),
              el(
                'p',
                { class: 'estimator-source' },
                estimate.citation ??
                  (estimate.id === 'harmonic-mean'
                    ? 'derived here, see the block below'
                    : 'no derivation behind it'),
              ),
            ),
            el('p', { class: 'estimator-assumption' }, estimate.assumption),
            estimate.caveat === undefined
              ? null
              : el('p', { class: 'estimator-caveat' }, estimate.caveat),
          ),
        ),
      ),
      spread === null
        ? null
        : el(
            'p',
            { class: 'summary' },
            `The estimators that returned a number disagree by ` +
              `${spread.toFixed(1)}-fold on this protocol. That is not a ` +
              `defect in any of them. If a downstream calculation needs an ` +
              `Ne, it needs the one matching its own question, and the ` +
              `answer should travel with the name of the estimator.`,
          ),

      el('h2', {}, 'What this bottleneck costs'),
      el(
        'p',
        { class: 'muted' },
        'Relative rate of adaptation at a fixed cycle length, against the ' +
          `best achievable, which is a 1:${sig(optimum, 3)} transfer. The ` +
          'cycle is assumed pinned by the working day; if instead it floats ' +
          'to whatever refills the culture, the advice reverses and milder ' +
          'is always better, with continuous culture as the limit.',
      ),
      costFigure(current.dilutionFactor, optimum, efficiency),
      el(
        'div',
        { class: 'table-scroll' },
        el(
          'table',
          { class: 'results' },
          el(
            'thead',
            {},
            el(
              'tr',
              {},
              el('th', { scope: 'col' }, 'Transfer'),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Generations'),
                el('span', { class: 'col-unit' }, 'per cycle'),
              ),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Adaptation rate'),
                el('span', { class: 'col-unit' }, '% of achievable'),
              ),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Generations'),
                el('span', { class: 'col-unit' }, 'per day'),
              ),
            ),
          ),
          el('tbody', {}, ...comparison),
        ),
      ),
      el(
        'p',
        { class: 'summary' },
        `This protocol runs at ${(relative * 100).toFixed(0)}% of the ` +
          `adaptation rate a 1:${sig(optimum, 3)} transfer would give at ` +
          `the same cycle length, while delivering ` +
          `${sig(summary.generationsPerCycle, 3)} generations per cycle ` +
          `instead of ${sig(Math.log2(optimum), 3)}. Those are the two ` +
          `things being traded, and most protocols are set by the second ` +
          `without anyone costing the first.`,
      ),

      el('h2', {}, 'Review'),
      verdicts.length === 0
        ? el(
            'p',
            { class: 'muted' },
            'Nothing flagged: this protocol sits inside both published ' +
              'recommendations.',
          )
        : el(
            'ul',
            { class: 'warnings' },
            ...verdicts.map((verdict) =>
              el(
                'li',
                { 'data-severity': verdict.severity },
                el(
                  'span',
                  { class: 'severity' },
                  el('span', { class: 'warning-text', lang: 'en' }, severityLabel(verdict.severity)),
                  el('span', { class: 'warning-text', lang: 'es' }, severityLabel(verdict.severity, 'es')),
                ),
                el('span', { class: 'warning-text', lang: 'en' }, verdict.message),
                el('span', { class: 'warning-text', lang: 'es' }, verdict.messageEs),
                el('span', { class: 'citation-line' }, verdict.citation),
              ),
            ),
          ),

      el('h2', {}, 'Where every number comes from'),
      el(
        'div',
        { class: 'provenance-list' },
        provenanceBlock({
          summary: 'Generations per cycle',
          equation: '*g* = log_{2} *F*, where *F* is the dilution factor',
          explanation:
            'The doublings needed to refill the culture to where it was ' +
            'before the transfer. A 1:100 transfer is 6.64 generations, ' +
            'not 100 and not 2. Exact, with no free parameters.',
        }),
        provenanceBlock({
          summary: 'Harmonic mean of census size',
          equation: '*N*_{e} = *N*_{0} ln *F* / (1 \u2212 1/*F*)',
          explanation:
            'The time-weighted harmonic mean of the census size across the ' +
            'growth cycle, obtained by integrating 1/N(t) over one cycle. ' +
            'Appropriate for neutral diversity and drift; it says nothing ' +
            'about the fate of beneficial mutations. Averaging over ' +
            'generations rather than over time gives a noticeably smaller ' +
            'number for the same protocol.',
        }),
        provenanceBlock({
          summary: 'Adaptation effective size',
          equation:
            '*N*_{e} \u2248 *N* *r* ln(1/*D*) / 2(1/*D* \u2212 1), with *D* = 1/*F*',
          explanation:
            'The size of an ideal Wright-Fisher population that would adapt ' +
            'at the same rate. r is the GROWTH RATE, not a count, so this ' +
            'is a rate-like quantity rather than a coalescent Ne. The ' +
            'factor of two is what the source derivation produces, but as ' +
            'printed the expression tends to N\u00b7r/2 as the bottleneck ' +
            'vanishes while the surrounding text says the limit is N. That ' +
            'inconsistency is in the published paper, not here; ratios ' +
            'between protocols are unaffected by it.',
          citations: [
            {
              citation:
                'Delaney C, Letten AD, Engelstaedter J. Frequent, ' +
                'infinitesimal bottlenecks maximize the rate of microbial ' +
                'adaptation. Genetics, 2023.',
              status: 'open-question',
              doi: '10.1093/genetics/iyad185',
            },
          ],
        }),
        provenanceBlock({
          summary: 'The optimal transfer at a fixed cycle',
          equation:
            'maximize (ln *F*)^{2} / (*F* \u2212 1), so ln *F* = 2 \u2212 2/*F* and *F* \u2248 4.92',
          explanation:
            'Derived here by maximizing the adaptation rate directly, and ' +
            'solved numerically by bisection. It reproduces the published ' +
            'recommendation of a survival probability near 0.2 without ' +
            'copying it, which is why this is treated as an independent ' +
            'rederivation rather than as a transcription.',
          citations: [
            {
              citation:
                'Wahl LM, Gerrish PJ, Saika-Voivod I. Evaluating the impact ' +
                'of population bottlenecks in experimental evolution. ' +
                'Genetics 162(2):961-971, 2002.',
              status: 'verified',
              doi: '10.1093/genetics/162.2.961',
            },
          ],
        }),
      ),
      exportActions(
        transferDocument(summary, estimates, verdicts, pageContext()),
      ),
    );
  }

  replace(
    byId('controls'),
    language.element,
    dilution.field,
    el(
      'p',
      { class: 'muted' },
      'Enter the fold dilution: 100 for a 1:100 transfer. Never the ' +
        'survival probability, which the page derives itself, because ' +
        'the two are routinely confused in print.',
    ),
    el('div', { class: 'row' }, density.field, volume.field),
    el('div', { class: 'row' }, cycle.field, transfers.field),
    growth.field,
    el(
      'div',
      { class: 'actions' },
      ...[5, 10, 100, 1000].map((fold) =>
        el(
          'button',
          {
            type: 'button',
            onclick: () => {
              dilution.input.value = String(fold);
              render();
            },
          },
          `1:${fold}`,
        ),
      ),
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            dilution.input.value = optimalDilutionFixedCycle().toFixed(2);
            render();
          },
        },
        'Optimal',
      ),
    ),
  );

  followAddress();
  render();
}

mount();
