/**
 * Chemostat steady states.
 *
 * The page is built around one counter-intuitive consequence of Monod
 * kinetics that is worth more than the arithmetic: **the steady-state
 * substrate concentration does not depend on how much substrate you feed.**
 * Raising the feed raises the biomass and leaves the residual where it was.
 * Only the dilution rate moves the residual, because at steady state the
 * population grows at exactly the rate you set, and the substrate
 * concentration is whatever supports that rate.
 *
 * People reach for a richer feed to "push the culture harder". It does not
 * work that way, and the comparison table on this page shows it directly by
 * recomputing the steady state at twice and half the feed.
 *
 * In this project's framing, continuous culture is not a separate tool but
 * the limit of serial transfer as the bottleneck becomes vanishing and
 * continuous, which is why the page ends by converting a batch protocol
 * into the dilution rate that matches it.
 */

import './topbar.ts';
import { chemostatDocument } from '../core/documents.ts';
import { exportActions, pageContext } from './exports.ts';
import {
  equivalentDilutionRate,
  maximumProductivity,
  steadyState,
  type MonodParameters,
} from '../core/chemostat.ts';
import { generationsPerCycle } from '../core/transfer.ts';
import {
  byId,
  el,
  figures,
  noteList,
  numberField,
  provenanceBlock,
  replace,
  sig,
  type Child,
} from './dom.ts';
import { figure, niceTicks } from './figure.ts';
import { followAddress, numberFrom, readState, writeState } from './state.ts';

/** Standing biomass, residual substrate and output across dilution rates. */
function ratesFigure(
  monod: MonodParameters,
  feed: number,
  rate: number,
  critical: number,
  optimum: { readonly dilutionRatePerHour: number; readonly productivity: number },
): HTMLElement {
  const max = Math.max(critical * 1.12, Math.min(rate * 1.08, critical * 2));
  const at = (d: number) => {
    const state = steadyState(monod, { dilutionRatePerHour: d, feed });
    const biomass = state.biomass ?? 0;
    return { biomass, residual: state.residualSubstrate ?? feed, output: d * biomass };
  };
  // Closer together near washout, where the curves turn within a few percent.
  const rates = [
    ...Array.from({ length: 80 }, (_, i) => critical * (1 - 0.94 ** (i + 0.2))),
    critical,
    max,
  ];
  const sampled = rates.map((d) => ({ d, ...at(d) }));
  const top = Math.max(feed, feed * monod.yield) * 1.06;
  const peak = optimum.productivity * 1.18;
  const shown = rate <= max;
  const own = at(rate);
  const x = {
    min: 0,
    max,
    label: 'Dilution rate *D* (per hour)',
    ticks: niceTicks(max),
  };
  const lines = shown ? [{ x: rate, tone: 'own' as const }] : [];
  return figure(
    [
      {
        title: 'What stands in the vessel',
        x,
        y: { min: 0, max: top, label: 'Concentration (mg/L)', ticks: niceTicks(top) },
        lines,
        curves: [
          {
            points: sampled.map((s) => [s.d, s.residual] as const),
            tone: 'soft',
            label: 'Substrate',
            labelNear: critical * 0.06,
          },
          {
            points: sampled.map((s) => [s.d, s.biomass] as const),
            tone: 'main',
            label: 'Biomass',
            labelNear: critical * 0.06,
          },
        ],
        marks: shown ? [{ x: rate, y: own.biomass, tone: 'own' }] : [],
        read: (d) =>
          d <= 0
            ? null
            : `${sig(d, 2)} /h, ${sig(at(d).biomass, 3)} and ${sig(at(d).residual, 3)} mg/L`,
      },
      {
        title: 'What it puts out',
        x,
        y: { min: 0, max: peak, label: 'Output (mg/L per hour)', ticks: niceTicks(peak) },
        lines,
        curves: [{ points: sampled.map((s) => [s.d, s.output] as const), tone: 'main' }],
        marks: [
          {
            x: optimum.dilutionRatePerHour,
            y: optimum.productivity,
            tone: 'open',
            label: 'Best',
            anchor: 'end',
          },
          ...(shown ? [{ x: rate, y: own.output, tone: 'own' as const }] : []),
        ],
        read: (d) => (d <= 0 ? null : `${sig(d, 2)} /h gives ${sig(at(d).output, 3)}`),
      },
    ],
    `Biomass, residual substrate and output against dilution rate. Washout is ` +
      `at ${sig(critical, 3)} per hour and output peaks at ` +
      `${sig(optimum.dilutionRatePerHour, 3)} per hour.`,
    'a, biomass and residual substrate at steady state. b, their output per ' +
      'unit time. The blue line is the dilution rate you set.',
  );
}

export function mount(): void {
  const state = readState();
  const output = byId('output');
  const rerender = () => render();

  const muMax = numberField({
    label: 'Maximum growth rate \u03bc\u2098\u2090\u2093 (1/h)',
    value: numberFrom(state, 'mu', 0.5),
    onInput: rerender,
  });
  const halfSaturation = numberField({
    label: 'Half-saturation K\u209b (mg/L)',
    value: numberFrom(state, 'ks', 5),
    onInput: rerender,
  });
  const yieldField = numberField({
    label: 'Yield (g biomass per g substrate)',
    value: numberFrom(state, 'yield', 0.45),
    onInput: rerender,
  });
  const feed = numberField({
    label: 'Feed substrate (mg/L)',
    value: numberFrom(state, 'feed', 2000),
    onInput: rerender,
  });
  const rate = numberField({
    label: 'Dilution rate D (1/h)',
    value: numberFrom(state, 'd', 0.2),
    onInput: rerender,
  });
  const volume = numberField({
    label: 'Culture volume (mL)',
    value: numberFrom(state, 'volume', 500),
    onInput: rerender,
  });

  // The bridge from a batch protocol, since that is where most people start.
  const batchFold = numberField({
    label: 'Equivalent to a 1 : N transfer',
    value: numberFrom(state, 'fold', 100),
    min: '1',
    onInput: rerender,
  });
  const batchHours = numberField({
    label: 'every N hours',
    value: numberFrom(state, 'cycle', 24),
    onInput: rerender,
  });

  function parameters(): MonodParameters {
    return {
      muMaxPerHour: Number(muMax.input.value),
      halfSaturation: Number(halfSaturation.input.value),
      yield: Number(yieldField.input.value),
    };
  }

  function render(): void {
    const monod = parameters();
    const feedValue = Number(feed.input.value);
    const rateValue = Number(rate.input.value);
    const volumeValue = Number(volume.input.value);

    writeState({
      mu: String(monod.muMaxPerHour),
      ks: String(monod.halfSaturation),
      yield: String(monod.yield),
      feed: String(feedValue),
      d: String(rateValue),
      volume: String(volumeValue),
      fold: String(batchFold.input.value),
      cycle: String(batchHours.input.value),
    });

    let current;
    let optimum;
    try {
      current = steadyState(monod, {
        dilutionRatePerHour: rateValue,
        feed: feedValue,
        volumeMl: volumeValue || undefined,
      });
      optimum = maximumProductivity(monod, feedValue);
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

    // The demonstration: same dilution rate, three feeds.
    const feedComparison: Child[] = [0.5, 1, 2].map((multiplier) => {
      const alternative = steadyState(monod, {
        dilutionRatePerHour: rateValue,
        feed: feedValue * multiplier,
      });
      return el(
        'tr',
        { class: multiplier === 1 ? 'reference-row' : '' },
        el(
          'th',
          { scope: 'row' },
          `${sig(feedValue * multiplier, 4)} mg/L`,
          multiplier === 1 ? el('span', { class: 'badge' }, 'yours') : null,
        ),
        el(
          'td',
          { class: 'primary' },
          alternative.residualSubstrate === null
            ? '\u2013'
            : sig(alternative.residualSubstrate, 4),
        ),
        el('td', {}, alternative.biomass === null ? '\u2013' : sig(alternative.biomass, 4)),
        el(
          'td',
          {},
          alternative.substrateUnused === null
            ? '\u2013'
            : `${(alternative.substrateUnused * 100).toFixed(2)}%`,
        ),
      );
    });

    // A sweep across dilution rates, so the productivity optimum is visible.
    const critical = current.criticalDilutionRatePerHour;
    const sweep: Child[] = Array.from({ length: 11 }, (_, index) => {
      const point = (critical * (index + 1)) / 12;
      const at = steadyState(monod, {
        dilutionRatePerHour: point,
        feed: feedValue,
      });
      const productivity = at.biomass === null ? 0 : point * at.biomass;
      const nearOptimum =
        Math.abs(point - optimum.dilutionRatePerHour) < critical / 24;
      return el(
        'tr',
        { class: nearOptimum ? 'reference-row' : '' },
        el(
          'th',
          { scope: 'row' },
          sig(point, 3),
          nearOptimum ? el('span', { class: 'badge' }, 'nearest the peak') : null,
        ),
        el('td', {}, at.biomass === null ? '\u2013' : sig(at.biomass, 3)),
        el(
          'td',
          {},
          at.residualSubstrate === null ? '\u2013' : sig(at.residualSubstrate, 3),
        ),
        el('td', { class: 'primary' }, sig(productivity, 3)),
      );
    });

    const headline = current.washout
      ? 'Washout'
      : `${sig(current.biomass, 3)} mg/L`;

    replace(
      output,
      el('h2', {}, 'Steady state'),
      el(
        'p',
        { class: 'headline' },
        headline,
        current.washout
          ? el('span', { class: 'headline-unit' }, ', no steady state')
          : el('span', { class: 'headline-unit' }, ' of biomass'),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        current.washout
          ? `The dilution rate is at or above the critical rate of ` +
            `${sig(critical, 3)} /h. Cells leave faster than they divide.`
          : `Growing at exactly ${sig(current.growthRatePerHour, 3)} /h, ` +
            `because you set the flow and the population has no choice. ` +
            `Washout begins at ${sig(critical, 3)} /h.`,
      ),
      figures([
        ['Specific growth rate', `${sig(current.growthRatePerHour, 4)} /h`],
        ['Mean residence time', `${sig(current.residenceHours, 4)} h`],
        ['Generations per day', sig(current.generationsPerDay, 4)],
        [
          'Residual substrate',
          current.residualSubstrate === null
            ? '\u2013'
            : `${sig(current.residualSubstrate, 4)} mg/L`,
        ],
        [
          'Of the feed, unused',
          current.substrateUnused === null
            ? '\u2013'
            : `${(current.substrateUnused * 100).toFixed(2)}%`,
        ],
        ['Critical dilution rate', `${sig(critical, 4)} /h`],
        ['Fraction of critical', `${((rateValue / critical) * 100).toFixed(0)}%`],
        current.mediumPerDayMl === null
          ? null
          : ['Medium needed per day', `${sig(current.mediumPerDayMl, 4)} mL`],
      ]),
      noteList([...current.notes], current.washout ? 'error' : 'info'),

      el('h2', {}, 'A richer feed does not raise the residual'),
      el(
        'p',
        { class: 'muted' },
        'The same dilution rate at half, one and twice your feed. The ' +
          'residual substrate column does not move. This is the result ' +
          'people are most often surprised by, and the reason a culture ' +
          'cannot be \u201cpushed harder\u201d with a richer medium: at steady state ' +
          'the substrate concentration is whatever supports the growth rate ' +
          'you imposed, and nothing else.',
      ),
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
              el('th', { scope: 'col' }, 'Feed'),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Residual'),
                el('span', { class: 'col-unit' }, 'mg/L'),
              ),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Biomass'),
                el('span', { class: 'col-unit' }, 'mg/L'),
              ),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Unused'),
                el('span', { class: 'col-unit' }, '% of feed'),
              ),
            ),
          ),
          el('tbody', {}, ...feedComparison),
        ),
      ),

      el('h2', {}, 'Choosing the dilution rate'),
      el(
        'p',
        { class: 'muted' },
        `Standing biomass is highest at the slowest rate you have patience ` +
          `for. Output per unit time peaks somewhere else entirely: at ` +
          `${sig(optimum.dilutionRatePerHour, 3)} /h, ` +
          `${((optimum.dilutionRatePerHour / critical) * 100).toFixed(0)}% ` +
          `of the critical rate, giving ` +
          `${sig(optimum.productivity, 3)} mg/L/h. Those are different ` +
          `questions and they have different answers.`,
      ),
      ratesFigure(monod, feedValue, rateValue, critical, optimum),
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
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'D'),
                el('span', { class: 'col-unit' }, '1/h'),
              ),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Biomass'),
                el('span', { class: 'col-unit' }, 'mg/L'),
              ),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Residual'),
                el('span', { class: 'col-unit' }, 'mg/L'),
              ),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Output'),
                el('span', { class: 'col-unit' }, 'mg/L/h'),
              ),
            ),
          ),
          el('tbody', {}, ...sweep),
        ),
      ),

      el('h2', {}, 'Coming from a batch protocol'),
      el(
        'p',
        { class: 'muted' },
        'Continuous culture is the limit of serial transfer as the ' +
          'bottleneck becomes vanishing and continuous. Matching on ' +
          'generations per unit time gives the dilution rate that runs a ' +
          'comparable arm.',
      ),
      (() => {
        const fold = Number(batchFold.input.value);
        const hours = Number(batchHours.input.value);
        if (!(fold > 1) || !(hours > 0)) {
          return el(
            'p',
            { class: 'muted' },
            'Enter a transfer of more than 1:1 and a positive cycle length.',
          );
        }
        const generations = generationsPerCycle(fold);
        const equivalent = equivalentDilutionRate(generations, hours);
        const matched = steadyState(monod, {
          dilutionRatePerHour: equivalent,
          feed: feedValue,
        });
        return figures([
          ['Generations per transfer', sig(generations, 4)],
          ['Generations per day', sig((generations * 24) / hours, 4)],
          ['Equivalent dilution rate', `${sig(equivalent, 4)} /h`],
          [
            'Which would be',
            matched.washout
              ? 'above washout for these Monod parameters'
              : `${((equivalent / critical) * 100).toFixed(0)}% of critical, ` +
                `giving ${sig(matched.biomass, 3)} mg/L`,
          ],
        ]);
      })(),

      el('h2', {}, 'Where every number comes from'),
      el(
        'div',
        { class: 'provenance-list' },
        provenanceBlock({
          summary: 'Residual substrate',
          equation: '*s* = *K*_{s} *D* / (*\u03bc*_{max} \u2212 *D*)',
          explanation:
            'Monod kinetics inverted at \u03bc = D. At steady state the ' +
            'population grows at exactly the dilution rate, so the ' +
            'substrate concentration is whatever supports that rate. The ' +
            'feed does not appear in this expression, which is the whole ' +
            'point of the comparison table above.',
        }),
        provenanceBlock({
          summary: 'Steady-state biomass',
          equation: '*x* = *Y* (*s*_{feed} \u2212 *s*)',
          explanation:
            'Everything consumed becomes biomass at the yield coefficient. ' +
            'The feed enters here and only here, which is why raising it ' +
            'raises biomass and leaves the residual alone.',
        }),
        provenanceBlock({
          summary: 'Washout threshold',
          equation:
            '*D*_{crit} = *\u03bc*_{max} *s*_{feed} / (*K*_{s} + *s*_{feed})',
          explanation:
            'The growth rate attainable on the undiluted feed. Above it, ' +
            'cells are removed faster than any achievable division rate can ' +
            'replace them. Note that this one DOES depend on the feed: a ' +
            'richer medium raises the ceiling on dilution rate without ' +
            'changing the residual below it.',
        }),
        provenanceBlock({
          summary: 'Maximum productivity',
          equation:
            '*D*_{opt} = *\u03bc*_{max} (1 \u2212 \u221a(*K*_{s} / (*K*_{s} + *s*_{feed})))',
          explanation:
            'The standard closed-form result for the dilution rate ' +
            'maximizing D\u00b7x. It sits well below the critical rate, which ' +
            'matters practically: running near washout to maximize output ' +
            'is both wrong and unstable.',
        }),
        provenanceBlock({
          summary: 'Equivalence with serial transfer',
          equation: '*\u03bc* = *g* ln 2 / *\u03c4*, with *g* = log_{2} *F*',
          explanation:
            'Generations per cycle converted to a specific growth rate. ' +
            'This matches the two regimes on generations per unit time and ' +
            'on nothing else: a chemostat at this rate holds the population ' +
            'at a constant size and a constant physiology, where the batch ' +
            'arm cycles through feast and famine every transfer. The ' +
            'cultures are comparable in doublings, not in environment.',
        }),
      ),
      exportActions(
        chemostatDocument(current, optimum, feedValue, pageContext(), monod),
      ),
    );
  }

  replace(
    byId('controls'),
    el('h3', {}, 'Organism'),
    muMax.field,
    halfSaturation.field,
    yieldField.field,
    el(
      'p',
      { class: 'muted' },
      'Monod parameters are organism- and substrate-specific and are ' +
        'genuinely hard to measure: K\u209b in particular is often known only ' +
        'to within a factor of several. Nothing here supplies a default ' +
        'worth trusting.',
    ),
    el(
      'p',
      { class: 'muted' },
      'Units: the engine carries whatever you give it. With the feed and ' +
        'K\u209b in mg/L and a yield in g per g, biomass comes out in mg/L ' +
        'and output in mg/L/h, which is how this page labels them. Feed ' +
        'and K\u209b must be in the same unit as each other; everything else ' +
        'follows.',
    ),
    el('h3', {}, 'Setting'),
    feed.field,
    rate.field,
    volume.field,
    el('h3', {}, 'Batch comparison'),
    el('div', { class: 'row' }, batchFold.field, batchHours.field),
  );

  followAddress();
  render();
}

mount();
