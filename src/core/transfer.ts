/**
 * Serial transfer: generations, bottlenecks and effective population size.
 *
 * A convention trap this module exists partly to defuse: the literature
 * writes "D" for both the dilution factor (250, for a 1:250 transfer) and
 * the per-cell survival probability (0.004, the same transfer). Wahl's
 * "optimal dilution ratio of 0.1-0.2" is a survival probability, i.e. a
 * 1:5 to 1:10 transfer, which is far milder than the 1:100 or 1:1000 most
 * protocols use. Reading it as a dilution factor inverts the advice.
 *
 * This module takes `dilutionFactor` (>= 1) everywhere and derives survival
 * internally. Nothing is named a bare `D`.
 *
 * There is no single effective population size. Three published estimators
 * disagree by more than two-fold on the same protocol, because they answer
 * different questions. `effectiveSizes` returns all of them, each labelled
 * with its assumption, rather than picking one and calling it "Ne".
 */

/** Natural log of 2, for generations. */
const LN2 = Math.LN2;

export interface TransferProtocol {
  /** Fold dilution at each transfer: 250 for a 1:250 transfer. */
  readonly dilutionFactor: number;
  /** Cells per mL immediately after a transfer, at the bottleneck. */
  readonly bottleneckDensityPerMl?: number;
  /** Culture volume carried through the cycle, mL. */
  readonly volumeMl?: number;
  /** Hours between transfers. */
  readonly cycleHours?: number;
  /** Number of transfers in the experiment. */
  readonly transfers?: number;
  /** Maximum specific growth rate, 1/h, if known. */
  readonly growthRatePerHour?: number;
}

export interface TransferSummary {
  readonly dilutionFactor: number;
  /** Per-cell probability of being carried over, 1/dilutionFactor. */
  readonly survival: number;
  /** Doublings needed to refill the culture: log2(dilutionFactor). */
  readonly generationsPerCycle: number;
  /** Total cells at the bottleneck, if a density and volume were given. */
  readonly bottleneckCells: number | null;
  /** Total cells at the end of the cycle. */
  readonly finalCells: number | null;
  readonly totalGenerations: number | null;
  readonly totalDays: number | null;
  /** Mean doubling time implied by the cycle length, hours. */
  readonly impliedDoublingHours: number | null;
}

export function summarise(protocol: TransferProtocol): TransferSummary {
  const { dilutionFactor } = protocol;
  if (!(dilutionFactor >= 1) || !Number.isFinite(dilutionFactor)) {
    throw new RangeError(
      `dilutionFactor must be a finite number >= 1 (250 for a 1:250 ` +
        `transfer); got ${dilutionFactor}.`,
    );
  }

  // The dilution factor was checked from the start and the rest of the
  // protocol was not, so a negative density came back as a negative
  // effective population size: a meaningless number, presented in the
  // same place and the same type as a meaningful one. Each of these is
  // optional, so each is checked only when it was given.
  for (const [name, value] of [
    ['bottleneckDensityPerMl', protocol.bottleneckDensityPerMl],
    ['volumeMl', protocol.volumeMl],
    ['growthRatePerHour', protocol.growthRatePerHour],
    ['cycleHours', protocol.cycleHours],
  ] as const) {
    if (value === undefined) continue;
    if (!(value > 0) || !Number.isFinite(value)) {
      throw new RangeError(`${name} must be a finite positive number; got ${value}.`);
    }
  }

  const generationsPerCycle = Math.log2(dilutionFactor);
  const bottleneckCells =
    protocol.bottleneckDensityPerMl !== undefined &&
    protocol.volumeMl !== undefined
      ? protocol.bottleneckDensityPerMl * protocol.volumeMl
      : null;

  return Object.freeze({
    dilutionFactor,
    survival: 1 / dilutionFactor,
    generationsPerCycle,
    bottleneckCells,
    finalCells: bottleneckCells === null ? null : bottleneckCells * dilutionFactor,
    totalGenerations:
      protocol.transfers === undefined
        ? null
        : generationsPerCycle * protocol.transfers,
    totalDays:
      protocol.transfers === undefined || protocol.cycleHours === undefined
        ? null
        : (protocol.transfers * protocol.cycleHours) / 24,
    impliedDoublingHours:
      protocol.cycleHours === undefined || generationsPerCycle === 0
        ? null
        : protocol.cycleHours / generationsPerCycle,
  });
}

export interface EffectiveSizeEstimate {
  readonly id: 'bottleneck-times-generations' | 'harmonic-mean' | 'delaney-2023';
  readonly label: string;
  readonly value: number | null;
  /** What this estimator assumes, and therefore what it is good for. */
  readonly assumption: string;
  readonly citation: string | null;
  readonly caveat?: string;
}

/**
 * Effective population size under periodic bottlenecks, by three estimators.
 *
 * They are not interchangeable. The first is a rule of thumb with no
 * derivation; the second is a census-size average that ignores selection;
 * the third is an *adaptation* effective size, defined so that a
 * Wright-Fisher population of that size would adapt at the same rate.
 */
export function effectiveSizes(
  protocol: TransferProtocol,
): readonly EffectiveSizeEstimate[] {
  const summary = summarise(protocol);
  const n0 = summary.bottleneckCells;
  const factor = summary.dilutionFactor;

  const estimates: EffectiveSizeEstimate[] = [
    {
      id: 'bottleneck-times-generations',
      label: 'Bottleneck \u00d7 generations',
      value: n0 === null ? null : n0 * summary.generationsPerCycle,
      assumption:
        'A rule of thumb, widely quoted in the experimental evolution ' +
        'literature. It has no derivation behind it and should be treated ' +
        'as an order-of-magnitude figure only.',
      citation: null,
    },
    {
      id: 'harmonic-mean',
      label: 'Harmonic mean of census size',
      // Time-averaged harmonic mean of N(t) = N0 e^(rt) over one cycle:
      //   1/Ne = (1/tau) integral dt/N(t)  =>  Ne = N0 ln(F) / (1 - 1/F)
      value:
        n0 === null || factor === 1
          ? null
          : (n0 * Math.log(factor)) / (1 - 1 / factor),
      assumption:
        'The harmonic mean of census size across the growth cycle, ' +
        'weighted by time. Appropriate for neutral diversity and drift; it ' +
        'says nothing about the fate of beneficial mutations.',
      citation: null,
      caveat:
        'Averaging over generations rather than over time gives a ' +
        'noticeably smaller number for the same protocol.',
    },
  ];

  const rate = protocol.growthRatePerHour;
  const nMax = summary.finalCells;
  estimates.push({
    id: 'delaney-2023',
    label: 'Adaptation effective size',
    // Delaney et al. 2023, eq. 7, with their D as survival = 1/factor:
    //   Ne ~= N * r * ln(1/D) / (2 (1/D - 1))
    value:
      nMax === null || rate === undefined || factor === 1
        ? null
        : (nMax * rate * Math.log(factor)) / (2 * (factor - 1)),
    assumption:
      'The size of an ideal Wright-Fisher population that would adapt at ' +
      'the same rate as this protocol. Carries a factor of the growth ' +
      'rate, so it is a rate-like quantity, not a coalescent Ne.',
    citation: '10.1093/genetics/iyad185',
    caveat:
      'As published, equation 7 tends to half of N times r rather than to N as the ' +
      'bottleneck vanishes, although the surrounding text states the limit ' +
      'is N. Read the factor of two as unresolved before relying on the ' +
      'absolute value; ratios between protocols are unaffected.',
  });

  return Object.freeze(estimates);
}

/**
 * Relative rate of adaptive evolution, for comparing two protocols.
 *
 * Returns a dimensionless quantity proportional to the rate at which
 * beneficial mutations fix, from Delaney et al. 2023 eq. 8. Only ratios
 * between protocols are meaningful; the constant of proportionality
 * (mutation rate, mean selective effect, population size) cancels out.
 *
 * Two regimes, and they give opposite advice:
 *
 *  - `stable-population`: the growth period is whatever it takes to refill
 *    the culture, so a harsher bottleneck buys a longer cycle. The rate
 *    then falls monotonically with the dilution factor, and the optimum is
 *    a vanishing bottleneck, i.e. continuous culture.
 *
 *  - `fixed-cycle`: the growth period is pinned by the working day. There
 *    is then an interior optimum near a 1:5 transfer.
 */
export function relativeAdaptationRate(
  dilutionFactor: number,
  regime: 'stable-population' | 'fixed-cycle',
): number {
  if (!(dilutionFactor > 1)) {
    throw new RangeError(
      `dilutionFactor must be > 1 to compare adaptation rates; got ` +
        `${dilutionFactor}.`,
    );
  }
  const lnF = Math.log(dilutionFactor);
  // gamma ~ (1/tau) * (ln F)^2 / (F - 1).
  // stable-population ties tau = ln(F)/r, cancelling one power of ln F.
  return regime === 'stable-population'
    ? lnF / (dilutionFactor - 1)
    : (lnF * lnF) / (dilutionFactor - 1);
}

/**
 * The dilution factor maximising the adaptation rate when the cycle length
 * is fixed, from maximising (ln F)^2 / (F - 1).
 *
 * Setting the derivative to zero gives ln F = 2 - 2/F, whose root is
 * F ~= 5.0 -- a 1:5 transfer, matching the "D ~= 0.2" reported for a 24 h
 * cycle by Delaney et al. 2023.
 */
export function optimalDilutionFixedCycle(): number {
  // Bisection on g(F) = ln F - 2 + 2/F, which is negative just above 1 and
  // positive for large F.
  let low = 1.0001;
  let high = 1000;
  const g = (f: number) => Math.log(f) - 2 + 2 / f;
  if (g(low) > 0 || g(high) < 0) {
    throw new Error('Root not bracketed; the model has changed.');
  }
  for (let i = 0; i < 200; i += 1) {
    const mid = (low + high) / 2;
    if (g(mid) < 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export interface DesignVerdict {
  readonly message: string;
  readonly messageEs: string;
  readonly severity: 'info' | 'warn';
  readonly citation: string;
}

/** Compare a protocol against the two published recommendations. */
export function reviewProtocol(
  protocol: TransferProtocol,
): readonly DesignVerdict[] {
  const { dilutionFactor } = summarise(protocol);
  const verdicts: DesignVerdict[] = [];

  if (dilutionFactor > 10) {
    const lost = relativeAdaptationRate(dilutionFactor, 'fixed-cycle');
    const best = relativeAdaptationRate(optimalDilutionFixedCycle(), 'fixed-cycle');
    verdicts.push({
      severity: 'warn',
      message:
        `A 1:${dilutionFactor} transfer is more severe than the 1:5 to ` +
        `1:10 range reported as optimal for retaining beneficial ` +
        `mutations. At a fixed cycle length this protocol is predicted to ` +
        `adapt at ${(lost / best).toFixed(2)}\u00d7 the achievable rate.`,
      messageEs:
        `Una transferencia 1:${dilutionFactor} es m\u00e1s severa que el ` +
        `rango 1:5 a 1:10 que se reporta como \u00f3ptimo para conservar ` +
        `mutaciones beneficiosas. Con una duraci\u00f3n de ciclo fija, este ` +
        `protocolo adaptar\u00eda a ${(lost / best).toFixed(2)}\u00d7 la tasa ` +
        `alcanzable.`,
      citation: '10.1093/genetics/162.2.961, 10.1093/genetics/iyad185',
    });
  }

  if (dilutionFactor >= 100) {
    verdicts.push({
      severity: 'info',
      message:
        `Bottlenecks of 1:100 or harsher are where beneficial mutations ` +
        `are most often lost. If the goal is maximizing adaptation rather ` +
        `than tracking a fixed number of generations per day, consider ` +
        `milder, more frequent transfers or continuous culture.`,
      messageEs:
        `Los cuellos de botella de 1:100 o m\u00e1s severos son donde ` +
        `m\u00e1s se pierden las mutaciones beneficiosas. Si el objetivo es ` +
        `maximizar la adaptaci\u00f3n y no fijar un n\u00famero de ` +
        `generaciones por d\u00eda, considera transferencias m\u00e1s ` +
        `suaves y frecuentes, o cultivo continuo.`,
      citation: '10.1093/genetics/iyad185',
    });
  }

  return verdicts;
}

/**
 * Generations per cycle for a dilution factor.
 *
 * Guarded because a bare log2 returns -Infinity at zero and NaN below
 * it, and this is exported: a caller that is not `summarise` gets no
 * other check.
 */
export function generationsPerCycle(dilutionFactor: number): number {
  if (!(dilutionFactor >= 1) || !Number.isFinite(dilutionFactor)) {
    throw new RangeError(
      `dilutionFactor must be a finite number >= 1; got ${dilutionFactor}.`,
    );
  }
  return Math.log2(dilutionFactor);
}

/** The dilution factor giving a target number of generations per cycle. */
export function dilutionForGenerations(generations: number): number {
  if (!(generations >= 0)) {
    throw new RangeError(`generations must be >= 0; got ${generations}.`);
  }
  return 2 ** generations;
}

export { LN2 };
