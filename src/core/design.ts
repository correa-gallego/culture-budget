/**
 * Turning a set of treatments into something you can execute at the bench:
 * concentration series, the pipetting plan to build them, and a plate layout
 * that does not confound treatment with position.
 *
 * The plate layout is seeded and deterministic. Recording the seed in the
 * notebook is enough to regenerate the exact layout months later, which is
 * what makes a randomised design auditable rather than merely random.
 */

import { noncentralStudentCdf, studentQuantile } from './stats.ts';

export type SeriesMode = 'log' | 'linear';

export interface SeriesSpec {
  /** Highest concentration in the series. */
  readonly top: number;
  /** Lowest non-zero concentration in the series. */
  readonly bottom: number;
  /** Number of concentrations, including both ends. */
  readonly steps: number;
  readonly mode: SeriesMode;
  /** Append a zero-concentration control. */
  readonly includeZero?: boolean;
}

/**
 * A concentration series.
 *
 * A log series is almost always the right choice for a dose response: it
 * spaces points evenly in the variable that growth actually responds to.
 * A linear series spends most of its points in a range where the response
 * has already saturated.
 */
export function series(spec: SeriesSpec): readonly number[] {
  const { top, bottom, steps, mode } = spec;
  if (!Number.isInteger(steps) || steps < 2) {
    throw new RangeError(`steps must be an integer >= 2; got ${steps}.`);
  }
  if (!(top > bottom)) {
    throw new RangeError(`top (${top}) must be greater than bottom (${bottom}).`);
  }
  if (mode === 'log' && !(bottom > 0)) {
    throw new RangeError('A log series needs a bottom greater than zero.');
  }

  const values: number[] = [];
  for (let i = 0; i < steps; i += 1) {
    const fraction = i / (steps - 1);
    values.push(
      mode === 'log'
        ? top * (bottom / top) ** fraction
        : top - (top - bottom) * fraction,
    );
  }
  if (spec.includeZero === true) values.push(0);
  return Object.freeze(values);
}

/** The fold-change between neighbouring points of a log series. */
export function seriesFoldStep(spec: SeriesSpec): number {
  return (spec.top / spec.bottom) ** (1 / (spec.steps - 1));
}

export interface DilutionStep {
  readonly targetConcentration: number;
  /** Volume of stock or of the previous step, in the same units as `final`. */
  readonly transferVolume: number;
  /** Volume of diluent to add. */
  readonly diluentVolume: number;
  /** What is being diluted: the stock, or the previous step. */
  readonly from: 'stock' | 'previous';
  readonly warnings: readonly string[];
}

export interface DilutionPlanOptions {
  readonly stockConcentration: number;
  readonly targets: readonly number[];
  /** Final volume of each prepared concentration. */
  readonly finalVolume: number;
  /** Smallest volume the pipette can deliver accurately. */
  readonly minimumPipetteVolume?: number;
  /**
   * `serial` compounds error at every step but needs little stock;
   * `direct` dilutes each point from the stock independently, so errors do
   * not accumulate. Prefer `direct` whenever the stock allows it.
   */
  readonly strategy: 'serial' | 'direct';
}

/** The pipetting plan for a concentration series. */
export function dilutionPlan(
  options: DilutionPlanOptions,
): readonly DilutionStep[] {
  const {
    stockConcentration,
    targets,
    finalVolume,
    minimumPipetteVolume,
    strategy,
  } = options;

  if (!(stockConcentration > 0)) {
    throw new RangeError('stockConcentration must be positive.');
  }
  if (!(finalVolume > 0)) {
    throw new RangeError('finalVolume must be positive.');
  }

  const sorted = [...targets].filter((t) => t > 0).sort((a, b) => b - a);
  const steps: DilutionStep[] = [];

  for (const [index, target] of sorted.entries()) {
    if (target > stockConcentration) {
      throw new RangeError(
        `Target ${target} exceeds the stock concentration ` +
          `${stockConcentration}. Make a more concentrated stock.`,
      );
    }
    const source =
      strategy === 'direct' || index === 0
        ? stockConcentration
        : sorted[index - 1];
    const transferVolume = (target / source) * finalVolume;
    const warnings: string[] = [];

    if (
      minimumPipetteVolume !== undefined &&
      transferVolume < minimumPipetteVolume
    ) {
      warnings.push(
        `Requires transferring ${transferVolume.toPrecision(3)}, below the ` +
          `${minimumPipetteVolume} floor set above. Use an intermediate ` +
          `stock or a larger final volume. The floor is a default and not ` +
          `a standard: what you can deliver accurately depends on your ` +
          `smallest pipette, so set it to a tenth of that pipette's ` +
          `nominal volume.`,
      );
    }
    if (strategy === 'serial' && index > 0) {
      warnings.push(
        `Step ${index + 1} of a serial dilution: pipetting error from every ` +
          `earlier step propagates into this concentration.`,
      );
    }

    steps.push(
      Object.freeze({
        targetConcentration: target,
        transferVolume,
        diluentVolume: finalVolume - transferVolume,
        from: strategy === 'direct' || index === 0 ? 'stock' : 'previous',
        warnings: Object.freeze(warnings),
      }),
    );
  }

  return Object.freeze(steps);
}

/** Deterministic PRNG, so a layout can be regenerated from its seed. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type EdgePolicy = 'use' | 'leave-empty' | 'fill-with-water';

export interface PlateSpec {
  readonly rows: number;
  readonly columns: number;
  /** Treatment labels; each is placed `replicates` times. */
  readonly treatments: readonly string[];
  readonly replicates: number;
  /**
   * The outer ring behaves differently from the interior, which
   * confounds position with treatment if it carries samples.
   *
   * Two mechanisms are usually named and they are not the same. For
   * liquid culture over hours or days, evaporation from the ring is the
   * one that matters; this project treats that as its own convention,
   * because the paper it used to cite for it turned out to be about
   * something else. For anything that settles before it grows, Lundholt
   * and colleagues showed the mechanism is thermal: a plate put
   * straight into a warm incubator develops gradients that are largest
   * at the edge, and the cells land unevenly. Their remedy is an hour
   * at room temperature before the incubator, which costs nothing.
   */
  readonly edgePolicy: EdgePolicy;
  /** Recorded in the notebook; the same seed reproduces the layout. */
  readonly seed: number;
}

export interface Well {
  readonly row: number;
  readonly column: number;
  /** A1-style reference. */
  readonly label: string;
  readonly treatment: string | null;
  readonly isEdge: boolean;
}

export interface PlateLayout {
  readonly wells: readonly Well[];
  readonly seed: number;
  readonly usableWells: number;
  readonly requiredWells: number;
  readonly notes: readonly string[];
}

/** Randomised plate layout with an explicit policy for the outer ring. */
export function plateLayout(spec: PlateSpec): PlateLayout {
  const { rows, columns, treatments, replicates, edgePolicy, seed } = spec;
  if (!Number.isInteger(rows) || rows < 1) {
    throw new RangeError(`rows must be a positive integer; got ${rows}.`);
  }
  if (!Number.isInteger(columns) || columns < 1) {
    throw new RangeError(`columns must be a positive integer; got ${columns}.`);
  }
  if (!Number.isInteger(replicates) || replicates < 1) {
    throw new RangeError(
      `replicates must be a positive integer; got ${replicates}.`,
    );
  }
  if (treatments.length === 0) {
    throw new RangeError('At least one treatment is required.');
  }

  const isEdge = (row: number, column: number): boolean =>
    row === 0 || column === 0 || row === rows - 1 || column === columns - 1;

  const positions: { row: number; column: number }[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      if (edgePolicy !== 'use' && isEdge(row, column)) continue;
      positions.push({ row, column });
    }
  }

  const required = treatments.length * replicates;
  const notes: string[] = [];
  if (required > positions.length) {
    throw new RangeError(
      `${treatments.length} treatments \u00d7 ${replicates} replicates = ` +
        `${required} wells, but only ${positions.length} are available on a ` +
        `${rows}\u00d7${columns} plate under the "${edgePolicy}" edge ` +
        `policy. Reduce replicates, split across plates, or use the edge.`,
    );
  }

  if (edgePolicy === 'use') {
    notes.push(
      'Samples are placed on the outer ring, where the plate does not ' +
        'behave as it does in the middle. ' +
        'Include row and column as covariates in the analysis, or expect ' +
        'position to be confounded with treatment.',
    );
  } else {
    notes.push(
      `The outer ring (${rows * columns - positions.length} wells) carries ` +
        `no samples. ${
          edgePolicy === 'fill-with-water'
            ? 'Fill it with sterile water, which slows evaporation from ' +
              'the wells inside it.'
            : 'Leaving it dry still lets the inner wells evaporate.'
        }`,
    );
  }

  // Build the pool, shuffle with the seeded PRNG, then assign.
  const pool: string[] = [];
  for (const treatment of treatments) {
    for (let i = 0; i < replicates; i += 1) pool.push(treatment);
  }
  const random = mulberry32(seed);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const assignment = new Map<string, string>();
  const shuffledPositions = [...positions];
  for (let i = shuffledPositions.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffledPositions[i], shuffledPositions[j]] = [
      shuffledPositions[j],
      shuffledPositions[i],
    ];
  }
  for (const [index, treatment] of pool.entries()) {
    const position = shuffledPositions[index];
    assignment.set(`${position.row},${position.column}`, treatment);
  }

  const wells: Well[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      wells.push(
        Object.freeze({
          row,
          column,
          label: `${String.fromCharCode(65 + row)}${column + 1}`,
          treatment: assignment.get(`${row},${column}`) ?? null,
          isEdge: isEdge(row, column),
        }),
      );
    }
  }

  return Object.freeze({
    wells: Object.freeze(wells),
    seed,
    usableWells: positions.length,
    requiredWells: required,
    notes: Object.freeze(notes),
  });
}

/** Total wells a fully crossed design needs, before considering the plate. */
export function factorialSize(
  levelsPerFactor: readonly number[],
  replicates: number,
): number {
  return levelsPerFactor.reduce((a, b) => a * b, 1) * replicates;
}

// --- How many replicates -------------------------------------------------

/**
 * The question every one of these designs eventually runs into, and the
 * one the rest of this module cannot answer on its own: is the experiment
 * large enough to see what it is looking for?
 *
 * The honest version of the answer needs one number the planner has to
 * supply and cannot be given a default: how much replicates of the *same*
 * treatment differ from each other. Everything else follows. A tool that
 * guessed it would be returning its own guess with a confidence interval
 * attached, which is worse than refusing.
 *
 * The arithmetic is the exact power of a two-sided, two-sample t test,
 * from the non-central t distribution rather than the normal
 * approximation. At the replicate counts biology actually uses -- three,
 * four, six -- the approximation is optimistic by enough to matter, which
 * is exactly the range where being wrong is expensive.
 */

export interface PowerOptions {
  /**
   * Replicates per group. Two groups are assumed: a treatment and its
   * control, each with this many.
   */
  readonly replicates: number;
  /**
   * The difference to be detected, divided by the standard deviation
   * between replicates. Both in the same units, so the ratio is
   * dimensionless; `standardisedEffect` builds it from a percentage and a
   * coefficient of variation.
   */
  readonly standardisedEffect: number;
  /** Two-sided significance level. Defaults to 0.05. */
  readonly alpha?: number;
}

/**
 * The probability that a two-sided two-sample t test rejects, given that
 * the difference is real and of the stated size.
 *
 * power = P(|T| > t_crit) where T follows a non-central t on 2(n-1)
 * degrees of freedom with non-centrality d sqrt(n/2).
 */
export function twoSamplePower(options: PowerOptions): number {
  const { replicates, standardisedEffect } = options;
  const alpha = options.alpha ?? 0.05;
  if (!Number.isInteger(replicates) || replicates < 2) {
    throw new RangeError(
      `Need at least 2 replicates per group to estimate a variance; got ${replicates}.`,
    );
  }
  if (!(alpha > 0 && alpha < 1)) {
    throw new RangeError(`alpha must be in (0, 1); got ${alpha}.`);
  }
  if (standardisedEffect < 0) {
    throw new RangeError('The standardized effect cannot be negative.');
  }

  const df = 2 * replicates - 2;
  const noncentrality = standardisedEffect * Math.sqrt(replicates / 2);
  const critical = studentQuantile(1 - alpha / 2, df);
  return (
    1 -
    noncentralStudentCdf(critical, df, noncentrality) +
    noncentralStudentCdf(-critical, df, noncentrality)
  );
}

/**
 * The difference to detect, divided by the spread, when both are given as
 * fractions of the control mean.
 *
 * This is exact rather than an approximation: if the difference is
 * `effect` times the control mean and the standard deviation is
 * `coefficientOfVariation` times the same mean, their ratio is the
 * standardised effect size, and the mean cancels. It holds for a
 * difference measured on the scale the replicates were measured on.
 */
export function standardisedEffect(
  effect: number,
  coefficientOfVariation: number,
): number {
  if (!(coefficientOfVariation > 0)) {
    throw new RangeError(
      'The coefficient of variation must be positive. It has to come from ' +
        'your own replicate data; there is no default for it.',
    );
  }
  return Math.abs(effect) / coefficientOfVariation;
}

export interface ReplicatePlanOptions {
  /** Difference worth detecting, as a fraction of the control mean. */
  readonly effect: number;
  /**
   * Standard deviation between replicates of one treatment, as a fraction
   * of its mean. From your own data, from a pilot, or from a published
   * study of the same assay.
   */
  readonly coefficientOfVariation: number;
  /** Probability of detecting the effect if it is real. Defaults to 0.8. */
  readonly power?: number;
  /** Two-sided significance level before any correction. Defaults to 0.05. */
  readonly alpha?: number;
  /**
   * Treatments compared against the one control. More than one splits the
   * significance level between them, the Bonferroni correction, which is
   * conservative and is the only correction that needs nothing but a
   * count.
   */
  readonly comparisons?: number;
  /** Largest number of replicates to consider. Defaults to 500. */
  readonly limit?: number;
}

export interface ReplicatePlan {
  /** Replicates per group that reach the target power. */
  readonly replicates: number | null;
  /** The power actually reached at that many, which overshoots the target. */
  readonly achievedPower: number;
  /** Power at the replicate count below, so the step is visible. */
  readonly powerBelow: number;
  readonly standardisedEffect: number;
  /** Significance level per comparison after any correction. */
  readonly alphaPerComparison: number;
  /**
   * Lehr's rule of thumb, 16/d^2 at 80% power and 5%, shown beside the
   * exact answer because it is what a reviewer will check against.
   */
  readonly lehrApproximation: number;
  readonly warnings: readonly string[];
}

/**
 * Replicates per group needed to detect a given difference.
 *
 * Found by stepping up from two rather than by inverting a formula: the
 * power is a step function of an integer, so the smallest n that clears
 * the target is the answer and there is nothing to round.
 */
export function replicatesNeeded(
  options: ReplicatePlanOptions,
): ReplicatePlan {
  const { effect, coefficientOfVariation } = options;
  const target = options.power ?? 0.8;
  const alpha = options.alpha ?? 0.05;
  const comparisons = options.comparisons ?? 1;
  const limit = options.limit ?? 500;

  if (!(target > 0 && target < 1)) {
    throw new RangeError(`Target power must be in (0, 1); got ${target}.`);
  }
  if (!Number.isInteger(comparisons) || comparisons < 1) {
    throw new RangeError(
      `comparisons must be a positive integer; got ${comparisons}.`,
    );
  }
  if (effect === 0) {
    throw new RangeError(
      'An effect of zero needs infinitely many replicates. Name the ' +
        'smallest difference that would change what you do next.',
    );
  }

  const d = standardisedEffect(effect, coefficientOfVariation);
  const alphaPerComparison = alpha / comparisons;
  const warnings: string[] = [];

  let replicates: number | null = null;
  let achieved = 0;
  let below = 0;
  for (let n = 2; n <= limit; n += 1) {
    const power = twoSamplePower({
      replicates: n,
      standardisedEffect: d,
      alpha: alphaPerComparison,
    });
    if (power >= target) {
      replicates = n;
      achieved = power;
      break;
    }
    below = power;
  }

  if (replicates === null) {
    warnings.push(
      `More than ${limit} replicates per group would be needed. A ` +
        `difference of ${(effect * 100).toFixed(0)}% against a spread of ` +
        `${(coefficientOfVariation * 100).toFixed(0)}% is not an experiment ` +
        `you can run; reduce the noise, measure something less variable, or ` +
        `accept that this difference is not detectable here.`,
    );
  } else if (replicates > 12) {
    warnings.push(
      `${replicates} replicates per group is a large experiment. Before ` +
        `scaling it up, consider whether the ` +
        `${(coefficientOfVariation * 100).toFixed(0)}% spread is really ` +
        `irreducible: a variance that comes from pipetting, from plate ` +
        `position or from inoculum age is cheaper to remove than to average ` +
        `away. Halving the spread quarters the replicates needed.`,
    );
  }

  if (comparisons > 1) {
    warnings.push(
      `${comparisons} comparisons against one control, so the significance ` +
        `level per comparison is ${alphaPerComparison.toPrecision(3)} rather ` +
        `than ${alpha}. Bonferroni is conservative here; Dunnett's test for ` +
        `exactly this design is less so, and would need slightly fewer ` +
        `replicates.`,
    );
  }

  warnings.push(
    `This rests entirely on the ${(coefficientOfVariation * 100).toFixed(0)}% ` +
      `coefficient of variation. It is an estimate, usually from few ` +
      `replicates, and the replicate count moves as its square: if the true ` +
      `spread is half again as large, the experiment needs about twice the ` +
      `replicates. Where the estimate came from belongs in the methods.`,
  );

  warnings.push(
    'The power is that of a two-sided t test on the measured scale, ' +
      'assuming the replicates are normal with the same variance in both ' +
      'groups. A ratio that is naturally multiplicative, such as a growth ' +
      'rate or a yield, often satisfies this better after taking logs, and ' +
      'the coefficient of variation is then the standard deviation of the ' +
      'logarithm.',
  );

  return Object.freeze({
    replicates,
    achievedPower: achieved,
    powerBelow: below,
    standardisedEffect: d,
    alphaPerComparison,
    lehrApproximation: 16 / (d * d),
    warnings: Object.freeze(warnings),
  });
}

/**
 * The other direction, and usually the more useful one: given the
 * replicates you can actually run, the smallest difference the experiment
 * can see.
 *
 * Most people are not choosing n. They have three flasks, or six wells,
 * and the real question is what that buys. Bisection on the effect,
 * because power is continuous and monotone in it.
 */
export function detectableEffect(options: {
  readonly replicates: number;
  readonly coefficientOfVariation: number;
  readonly power?: number;
  readonly alpha?: number;
  readonly comparisons?: number;
}): number {
  const target = options.power ?? 0.8;
  const alpha = (options.alpha ?? 0.05) / (options.comparisons ?? 1);
  const cv = options.coefficientOfVariation;
  if (!(cv > 0)) {
    throw new RangeError('The coefficient of variation must be positive.');
  }

  let low = 0;
  let high = 1;
  const powerAt = (effect: number) =>
    twoSamplePower({
      replicates: options.replicates,
      standardisedEffect: standardisedEffect(effect, cv),
      alpha,
    });
  while (powerAt(high) < target) {
    high *= 2;
    if (high > 1e6) return Number.POSITIVE_INFINITY;
  }
  for (let i = 0; i < 100 && high - low > 1e-12 * (1 + high); i += 1) {
    const middle = 0.5 * (low + high);
    if (powerAt(middle) < target) low = middle;
    else high = middle;
  }
  return 0.5 * (low + high);
}

// --- Crossing factors, and blocking across plates --------------------------

export interface FactorSpec {
  readonly name: string;
  readonly levels: readonly string[];
}

export interface Treatment {
  /** The combination, written for a label: "Glucose, 30 C". */
  readonly label: string;
  /** Level chosen for each factor, by factor name. */
  readonly levels: Readonly<Record<string, string>>;
}

/**
 * The fully crossed design: every combination of every level.
 *
 * A single factor gives back its own levels, so a one-factor experiment
 * is the same thing as a list of treatments and needs no special case.
 */
export function crossFactors(
  factors: readonly FactorSpec[],
): readonly Treatment[] {
  if (factors.length === 0) return Object.freeze([]);
  for (const factor of factors) {
    if (factor.levels.length === 0) {
      throw new RangeError(`Factor "${factor.name}" has no levels.`);
    }
  }
  let combinations: { label: string[]; levels: Record<string, string> }[] = [
    { label: [], levels: {} },
  ];
  for (const factor of factors) {
    const next: typeof combinations = [];
    for (const partial of combinations) {
      for (const level of factor.levels) {
        next.push({
          label: [...partial.label, level],
          levels: { ...partial.levels, [factor.name]: level },
        });
      }
    }
    combinations = next;
  }
  return Object.freeze(
    combinations.map((combination) =>
      Object.freeze({
        label: combination.label.join(', '),
        levels: Object.freeze(combination.levels),
      }),
    ),
  );
}

/**
 * There is no third value here on purpose.
 *
 * When one replicate of every treatment does not fit on a plate, no
 * arrangement of them avoids confounding plate with treatment, and the
 * honest designs for that case are the balanced incomplete block
 * designs, which are a real subject and not something to approximate.
 * `blockAcrossPlates` refuses that case and says what to do instead
 * rather than returning a layout labelled as compromised, which nobody
 * reads.
 */
export type BlockingVerdict =
  /** Everything fits on one plate; there is no plate effect to confound. */
  | 'single-plate'
  /** Each plate carries whole replicates, so plate is balanced. */
  | 'complete-block';

export interface BlockedDesign {
  readonly plates: readonly PlateLayout[];
  readonly verdict: BlockingVerdict;
  /** Replicates of the whole treatment set carried by each plate. */
  readonly replicatesPerPlate: number;
  readonly usableWellsPerPlate: number;
  readonly notes: readonly string[];
}

/**
 * Lay a design out over as many plates as it needs, keeping plate from
 * being confounded with treatment wherever that is possible.
 *
 * An experiment that outgrows one plate acquires a nuisance factor it
 * did not have before. Plates differ: they go into the incubator at
 * different moments, they sit in different places on the shelf, they
 * are read in sequence. If the treatments are split so that some appear
 * only on one plate and some only on another, then the difference
 * between those treatments and the difference between those plates are
 * the same number, and no amount of replication separates them.
 *
 * So the plates are filled with whole replicates. If one complete
 * replicate of every treatment fits on a plate, every plate gets the
 * same treatments and the design is a randomized complete block, with
 * plate as the block. The plate effect is then estimable and removable.
 *
 * If one replicate does not fit on a plate, no arrangement avoids the
 * confounding, and this says so rather than quietly producing a layout
 * that looks fine.
 */
/**
 * The most plates `blockAcrossPlates` will build.
 *
 * Set well past any real experiment, because it is not advice. It is the
 * point past which building the answer costs more memory than the machine
 * has, and refusing is more useful than halting.
 */
export const MOST_PLATES = 1000;

export function blockAcrossPlates(spec: {
  readonly rows: number;
  readonly columns: number;
  readonly treatments: readonly string[];
  readonly replicates: number;
  readonly edgePolicy: EdgePolicy;
  readonly seed: number;
}): BlockedDesign {
  const { rows, columns, treatments, replicates, edgePolicy, seed } = spec;
  if (treatments.length === 0) {
    throw new RangeError('At least one treatment is required.');
  }
  if (!Number.isInteger(replicates) || replicates < 1) {
    throw new RangeError(
      `replicates must be a positive integer; got ${replicates}.`,
    );
  }

  const isEdge = (row: number, column: number): boolean =>
    row === 0 || column === 0 || row === rows - 1 || column === columns - 1;
  let usable = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      if (edgePolicy !== 'use' && isEdge(row, column)) continue;
      usable += 1;
    }
  }

  const notes: string[] = [];

  // Everything on one plate: the simple case, and no blocking question.
  if (treatments.length * replicates <= usable) {
    return Object.freeze({
      plates: Object.freeze([
        plateLayout({ rows, columns, treatments, replicates, edgePolicy, seed }),
      ]),
      verdict: 'single-plate',
      replicatesPerPlate: replicates,
      usableWellsPerPlate: usable,
      notes: Object.freeze([
        'The whole design fits on one plate, so there is no plate effect ' +
          'to confound with treatment.',
      ]),
    });
  }

  const perPlate = Math.floor(usable / treatments.length);

  if (perPlate < 1) {
    throw new RangeError(
      `${treatments.length} treatments do not fit on a ${rows} by ` +
        `${columns} plate, which has ${usable} usable wells under the ` +
        `"${edgePolicy}" edge policy. One replicate of every treatment has ` +
        `to fit on a plate for the design to be blocked; split the ` +
        `treatments into separate experiments, each with its own controls, ` +
        `or use a larger plate.`,
    );
  }

  const plateCount = Math.ceil(replicates / perPlate);
  // A design needing more plates than this is refused rather than built.
  //
  // Not a judgment about experiments: it is a judgment about memory. The
  // loop below materializes every plate with every well, so a replicate
  // count entered by a slip of the keyboard asks for hundreds of millions
  // of well objects and exhausts the heap instead of returning. The
  // calling page has its own, stricter limit on wells, which is the right
  // place to catch a typo kindly; this one exists because a core function
  // must not be a memory bomb for the next caller, which may be a script
  // with no interface at all.
  if (plateCount > MOST_PLATES) {
    throw new RangeError(
      `${replicates} replicates of ${treatments.length} treatments need ` +
        `${plateCount} plates, past the ${MOST_PLATES} this will build. ` +
        `Check the replicate count: past a few dozen plates the limit on ` +
        `an experiment is incubator space and hands, not arithmetic.`,
    );
  }
  const plates: PlateLayout[] = [];
  let remaining = replicates;
  for (let index = 0; index < plateCount; index += 1) {
    const here = Math.min(perPlate, remaining);
    remaining -= here;
    plates.push(
      plateLayout({
        rows,
        columns,
        treatments,
        replicates: here,
        edgePolicy,
        // A different shuffle per plate, reproducible from the one seed.
        seed: seed + index,
      }),
    );
  }

  const even = replicates % perPlate === 0;
  notes.push(
    `${replicates} replicates of ${treatments.length} treatments need ` +
      `${treatments.length * replicates} wells and a plate holds ` +
      `${usable}, so the design runs on ${plateCount} plates with ` +
      `${perPlate} complete replicate${perPlate === 1 ? '' : 's'} on each.`,
  );
  notes.push(
    'Every plate carries every treatment, so plate is a block rather ' +
      'than a confounder: the difference between plates can be estimated ' +
      'and removed. Include the plate as a factor in the analysis, or the ' +
      'variance it contributes is left in the residual and the test loses ' +
      'power it did not have to lose.',
  );
  if (!even) {
    notes.push(
      `The last plate carries ${replicates % perPlate} replicate` +
        `${replicates % perPlate === 1 ? '' : 's'} rather than ${perPlate}, ` +
        `so the design is not quite balanced. Every treatment still ` +
        `appears on every plate, which is what matters; the unequal counts ` +
        `only cost a little precision. Using ${plateCount * perPlate} ` +
        `replicates instead would fill the plates exactly.`,
    );
  }
  notes.push(
    `Each plate has its own seed, ${seed} through ${seed + plateCount - 1}, ` +
      `so a plate can be regenerated on its own.`,
  );

  return Object.freeze({
    plates: Object.freeze(plates),
    verdict: 'complete-block',
    replicatesPerPlate: perPlate,
    usableWellsPerPlate: usable,
    notes: Object.freeze(notes),
  });
}
