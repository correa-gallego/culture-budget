/**
 * Counting cells, and the statistics of having counted them.
 *
 * Three estimators, each with its uncertainty, because every one of them is
 * routinely quoted without any:
 *
 *   calibrateOpticalDensity  OD600 against cell number or dry weight, on a
 *                            calibration the user supplies. There is no
 *                            universal conversion factor and this module
 *                            refuses to pretend otherwise.
 *   plateCount               CFU/mL from colonies on a plate, with an exact
 *                            Poisson interval.
 *   mostProbableNumber       MPN from a dilution series of replicate tubes,
 *                            by maximum likelihood, with an interval.
 *
 * The honest headline for all three: a single plate with 50 colonies gives
 * a 95% interval of roughly ±28%, and a 3-tube MPN is routinely a factor of
 * three wide. Reporting those numbers to three significant figures, as a
 * spreadsheet will happily do, is the error this module exists to prevent.
 */

import { normalQuantile, poissonCdf } from './stats.ts';

// --- Optical density -----------------------------------------------------

export type CalibrationModel =
  | 'linear-through-origin'
  | 'linear'
  | 'quadratic';

export interface CalibrationPoint {
  /** Measured optical density, dimensionless. */
  readonly opticalDensity: number;
  /**
   * The quantity it was calibrated against: cells/mL, g dry weight/L,
   * whatever was measured. The unit is the caller's and is carried through.
   */
  readonly value: number;
}

export interface Calibration {
  readonly model: CalibrationModel;
  /** Polynomial coefficients, constant term first. */
  readonly coefficients: readonly number[];
  /** Coefficient of determination. */
  readonly rSquared: number;
  /** The OD range the calibration actually covers. */
  readonly odRange: readonly [number, number];
  readonly pointCount: number;
  readonly warnings: readonly string[];
}

/** Solve a small linear system by Gauss-Jordan elimination with pivoting. */
function solve(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]]);

  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];

    const divisor = a[col][col];
    for (let k = col; k <= n; k += 1) a[col][k] /= divisor;

    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = a[row][col];
      if (factor === 0) continue;
      for (let k = col; k <= n; k += 1) a[row][k] -= factor * a[col][k];
    }
  }
  return a.map((row) => row[n]);
}

/** Evaluate a polynomial given coefficients, constant term first. */
export function evaluatePolynomial(
  coefficients: readonly number[],
  x: number,
): number {
  let total = 0;
  for (let i = coefficients.length - 1; i >= 0; i -= 1) {
    total = total * x + coefficients[i];
  }
  return total;
}

/**
 * Fit a calibration of optical density against a measured quantity.
 *
 * Why there is no default conversion factor: OD600 is turbidity, not cell
 * number. The relationship depends on the spectrophotometer's geometry, the
 * cuvette path length, and the organism's size and shape, all of which
 * differ between laboratories and between growth phases of the same strain.
 * A published "1 OD = 8 x 10^8 cells/mL" is a statement about someone
 * else's instrument.
 *
 * Why the fit is not forced through the origin by default: it often should
 * not pass through it. Blank subtraction leaves a small offset, and forcing
 * the line through zero pushes that offset into the slope, biasing every
 * estimate in the series.
 *
 * Why a quadratic is offered: above roughly OD 0.3 the relationship bends.
 * Light scattered out of the beam is scattered back into it by a second
 * cell, so the instrument under-reads, and the curve flattens. A quadratic
 * describes that over a limited range. It does not extrapolate.
 */
export function calibrateOpticalDensity(
  points: readonly CalibrationPoint[],
  model: CalibrationModel = 'linear',
): Calibration {
  const degreesNeeded =
    model === 'quadratic' ? 3 : model === 'linear' ? 2 : 1;
  if (points.length < degreesNeeded) {
    throw new RangeError(
      `A ${model} calibration needs at least ${degreesNeeded} points; ` +
        `got ${points.length}.`,
    );
  }
  for (const point of points) {
    if (!Number.isFinite(point.opticalDensity) || point.opticalDensity < 0) {
      throw new RangeError('Optical densities must be non-negative numbers.');
    }
    if (!Number.isFinite(point.value)) {
      throw new RangeError('Calibration values must be finite numbers.');
    }
  }

  // Design matrix powers: [1, x, x^2] trimmed to the model, or [x] alone
  // for a line forced through the origin.
  const powers =
    model === 'linear-through-origin'
      ? [1]
      : model === 'linear'
        ? [0, 1]
        : [0, 1, 2];

  const size = powers.length;
  const matrix: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 0),
  );
  const rhs: number[] = Array.from({ length: size }, () => 0);

  for (const { opticalDensity: x, value: y } of points) {
    for (let i = 0; i < size; i += 1) {
      for (let j = 0; j < size; j += 1) {
        matrix[i][j] += x ** powers[i] * x ** powers[j];
      }
      rhs[i] += x ** powers[i] * y;
    }
  }

  const solution = solve(matrix, rhs);
  if (solution === null) {
    throw new RangeError(
      'The calibration points are degenerate, probably all at the same ' +
        'optical density. A fit needs points spread across the range.',
    );
  }

  // Re-express as coefficients with the constant term first.
  const coefficients = [0, 0, 0].slice(
    0,
    model === 'quadratic' ? 3 : 2,
  ) as number[];
  for (const [index, power] of powers.entries()) {
    coefficients[power] = solution[index];
  }

  const mean = points.reduce((s, p) => s + p.value, 0) / points.length;
  let residual = 0;
  let total = 0;
  for (const { opticalDensity: x, value: y } of points) {
    residual += (y - evaluatePolynomial(coefficients, x)) ** 2;
    total += (y - mean) ** 2;
  }
  const rSquared = total === 0 ? 1 : 1 - residual / total;

  const ods = points.map((p) => p.opticalDensity);
  const odRange: [number, number] = [Math.min(...ods), Math.max(...ods)];

  const warnings: string[] = [];
  if (rSquared < 0.98) {
    warnings.push(
      `R-squared is ${rSquared.toFixed(4)}. For a calibration this is poor: ` +
        `either the points span a range where the relationship is not of ` +
        `this shape, or one of them is wrong.`,
    );
  }
  if (odRange[1] > 0.3 && model !== 'quadratic') {
    warnings.push(
      `The calibration extends to OD ${odRange[1].toFixed(2)}, above the ` +
        `region where turbidity is linear in cell number (roughly 0.3 on a ` +
        `1 cm path). A straight line fitted through that region ` +
        `systematically under-reads dense cultures. Either dilute into the ` +
        `linear range before reading, or fit a quadratic.`,
    );
  }
  if (model === 'linear-through-origin') {
    warnings.push(
      `Forcing the line through the origin pushes any residual blank offset ` +
        `into the slope, which biases every estimate in the series. Prefer ` +
        `a free intercept unless there is a reason not to.`,
    );
  }
  if (model !== 'linear-through-origin' && Math.abs(coefficients[0]) > 0) {
    const atZero = coefficients[0];
    const atTop = evaluatePolynomial(coefficients, odRange[1]);
    if (atTop !== 0 && Math.abs(atZero / atTop) > 0.1) {
      warnings.push(
        `The intercept is ${(100 * Math.abs(atZero / atTop)).toFixed(0)}% of ` +
          `the value at the top of the range. An intercept that large ` +
          `usually means the blank was wrong, not that there are cells at ` +
          `zero optical density.`,
      );
    }
  }

  return Object.freeze({
    model,
    coefficients: Object.freeze(coefficients),
    rSquared,
    odRange: Object.freeze(odRange) as readonly [number, number],
    pointCount: points.length,
    warnings: Object.freeze(warnings),
  });
}

export interface CalibratedReading {
  readonly opticalDensity: number;
  readonly value: number;
  /** True when the reading sits outside the calibrated range. */
  readonly extrapolated: boolean;
  readonly warnings: readonly string[];
}

/** Apply a calibration to a reading, refusing to extrapolate silently. */
export function applyCalibration(
  calibration: Calibration,
  opticalDensity: number,
): CalibratedReading {
  if (!Number.isFinite(opticalDensity) || opticalDensity < 0) {
    throw new RangeError('Optical density must be a non-negative number.');
  }
  const [low, high] = calibration.odRange;
  const extrapolated = opticalDensity < low || opticalDensity > high;
  const warnings: string[] = [];

  if (extrapolated) {
    warnings.push(
      `OD ${opticalDensity} is outside the calibrated range ` +
        `${low.toFixed(3)}-${high.toFixed(3)}. The figure is an ` +
        `extrapolation, and a quadratic in particular can turn back on ` +
        `itself outside its range. Dilute the sample into the calibrated ` +
        `range and multiply instead.`,
    );
  }

  const value = evaluatePolynomial(calibration.coefficients, opticalDensity);
  if (value < 0) {
    warnings.push(
      `The calibration returns a negative value here, which is a property ` +
        `of the fit rather than of the sample. Treat it as below the limit ` +
        `of detection.`,
    );
  }

  return Object.freeze({
    opticalDensity,
    value,
    extrapolated,
    warnings: Object.freeze(warnings),
  });
}

// --- Poisson intervals ---------------------------------------------------


/** Bisection for a monotone function on a bracketed interval. */
/**
 * An upper end for the bisection that is known to bracket the root,
 * rather than one that looks generous.
 *
 * The previous bracket, count + 10 sqrt(count) + 20, was generous and
 * was also never checked, so when the distribution function underflowed
 * and returned zero everywhere the bisection converged happily on the
 * edge of the underflow instead of on the root. Checking the sign costs
 * one evaluation and turns a silent wrong answer into a loop that
 * widens until it is right.
 */
function bracket(f: (x: number) => number, count: number): number {
  let high = count + 10 * Math.sqrt(count + 1) + 20;
  for (let i = 0; i < 60 && !(f(high) > 0); i += 1) high *= 2;
  return high;
}

function bisect(
  f: (x: number) => number,
  low: number,
  high: number,
  iterations = 200,
): number {
  let a = low;
  let b = high;
  for (let i = 0; i < iterations; i += 1) {
    const mid = (a + b) / 2;
    if (f(mid) > 0) b = mid;
    else a = mid;
  }
  return (a + b) / 2;
}

export interface Interval {
  readonly low: number;
  readonly high: number;
  readonly confidence: number;
}

/**
 * Exact (Garwood) confidence interval for a Poisson count.
 *
 * Exact in the sense that it guarantees at least the nominal coverage,
 * obtained by inverting the Poisson tail probabilities rather than by a
 * normal approximation. It is conservative: actual coverage exceeds the
 * nominal level, which is the honest direction for an interval to err.
 *
 * For a count of zero the lower bound is zero, and the upper bound is
 * -ln(alpha/2), about 3.69 at 95%. "No colonies" is not "no cells".
 */
export function poissonInterval(count: number, confidence = 0.95): Interval {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`A count must be a non-negative integer; got ${count}.`);
  }
  if (!(confidence > 0 && confidence < 1)) {
    throw new RangeError('Confidence must be between 0 and 1.');
  }
  const alpha = 1 - confidence;

  // Lower: largest lambda with P(X >= count) = alpha/2, i.e.
  // 1 - P(X <= count-1) = alpha/2.
  const low =
    count === 0
      ? 0
      : bisect(
          (lambda) => 1 - poissonCdf(count - 1, lambda) - alpha / 2,
          0,
          bracket((lambda) => 1 - poissonCdf(count - 1, lambda) - alpha / 2, count),
        );

  // Upper: smallest lambda with P(X <= count) = alpha/2.
  const high = bisect(
    (lambda) => alpha / 2 - poissonCdf(count, lambda),
    0,
    bracket((lambda) => alpha / 2 - poissonCdf(count, lambda), count),
  );

  return Object.freeze({ low, high, confidence });
}

export interface PlateCount {
  /** Colonies counted. */
  readonly colonies: number;
  /** Volume plated, mL. */
  readonly volumeMl: number;
  /** Fold dilution of the plated sample. */
  readonly dilutionFactor: number;
  /** Colony-forming units per mL of the original sample. */
  readonly cfuPerMl: number;
  readonly interval: Interval;
  /** Half-width of the interval as a fraction of the estimate. */
  readonly relativePrecision: number;
  readonly warnings: readonly string[];
}

/**
 * The countable range, which is a convention and not a fact, and on which
 * the standards bodies do not agree.
 *
 * The FDA's Bacteriological Analytical Manual sets them side by side:
 * 30 to 300 per plate by AOAC Official Method 966.23 and by the USDA
 * microbiology laboratory guidebook, 25 to 250 by the APHA compendium and
 * by Standard Methods for the Examination of Dairy Products, and 15 to 300
 * by ISO 4833. The FDA itself used 25 to 250 until March 2025 and now uses
 * 15 to 300, on the stated grounds that ISO is the internationally accepted
 * figure and that published work routinely reports lower counts.
 *
 * So there is no single number to warn against, and this module does not
 * invent one. It says which standard a count falls outside of, and leaves
 * the choice where it belongs. The computed interval never depends on any
 * of this: only the wording of the warnings does.
 */
const COUNTABLE_LOW_WIDEST = 15;
const COUNTABLE_LOW_STRICTEST = 30;
const COUNTABLE_HIGH_STRICTEST = 250;
const COUNTABLE_HIGH_WIDEST = 300;

/**
 * CFU/mL from a plate count, with its Poisson interval.
 *
 * The interval comes from the count alone. Dilution and plating volume
 * scale both the estimate and the interval by the same factor, so they
 * change the number but not its relative precision: precision is bought
 * only by counting more colonies.
 */
export function plateCount(options: {
  readonly colonies: number;
  readonly volumeMl: number;
  readonly dilutionFactor: number;
  readonly confidence?: number;
}): PlateCount {
  const { colonies, volumeMl, dilutionFactor } = options;
  const confidence = options.confidence ?? 0.95;

  if (!(volumeMl > 0)) throw new RangeError('Plated volume must be positive.');
  if (!(dilutionFactor >= 1)) {
    throw new RangeError('Dilution factor must be at least 1.');
  }

  const scale = dilutionFactor / volumeMl;
  const interval = poissonInterval(colonies, confidence);
  const cfuPerMl = colonies * scale;

  const warnings: string[] = [];
  if (colonies === 0) {
    warnings.push(
      `No colonies is not zero cells. The upper bound is the real ` +
        `result: the sample is below ${(interval.high * scale).toPrecision(2)} ` +
        `CFU/mL at ${(confidence * 100).toFixed(0)}% confidence, not free of ` +
        `them.`,
    );
  } else if (colonies < COUNTABLE_LOW_WIDEST) {
    warnings.push(
      `${colonies} colonies gives an interval of ` +
        `${((100 * (interval.high - interval.low)) / (2 * colonies)).toFixed(0)}% ` +
        `about the estimate. That is below every published countable range, ` +
        `the most permissive of which starts at ${COUNTABLE_LOW_WIDEST}, so ` +
        `the count is low by any standard and the Poisson noise dominates.`,
    );
  } else if (colonies < COUNTABLE_LOW_STRICTEST) {
    warnings.push(
      `${colonies} colonies is countable under ISO 4833 and the current FDA ` +
        `manual, which start at ${COUNTABLE_LOW_WIDEST}, and below the range ` +
        `used by the APHA compendium (25) and by AOAC and the USDA ` +
        `(${COUNTABLE_LOW_STRICTEST}). The standards disagree; the interval ` +
        `above does not, and it is the thing to report.`,
    );
  }
  if (colonies > COUNTABLE_HIGH_WIDEST) {
    warnings.push(
      `${colonies} colonies is above the upper limit of every published ` +
        `range (${COUNTABLE_HIGH_STRICTEST} by the APHA compendium, ` +
        `${COUNTABLE_HIGH_WIDEST} by AOAC, the USDA, ISO 4833 and the FDA). ` +
        `Crowded plates under-count, because colonies merge and because ` +
        `growth inhibition between neighbors suppresses small ones. The ` +
        `Poisson interval does not include that bias, so the true ` +
        `uncertainty is wider than it appears and runs one way.`,
    );
  } else if (colonies > COUNTABLE_HIGH_STRICTEST) {
    warnings.push(
      `${colonies} colonies is above the APHA compendium's upper limit of ` +
        `${COUNTABLE_HIGH_STRICTEST} and within the ` +
        `${COUNTABLE_HIGH_WIDEST} used by AOAC, the USDA, ISO 4833 and the ` +
        `FDA. Crowding begins to bias the count downwards before it becomes ` +
        `visible, and the Poisson interval does not show it.`,
    );
  }

  return Object.freeze({
    colonies,
    volumeMl,
    dilutionFactor,
    cfuPerMl,
    interval: Object.freeze({
      low: interval.low * scale,
      high: interval.high * scale,
      confidence,
    }),
    relativePrecision:
      colonies === 0
        ? Number.POSITIVE_INFINITY
        : (interval.high - interval.low) / (2 * colonies),
    warnings: Object.freeze(warnings),
  });
}

// --- Most probable number ------------------------------------------------

export interface MpnLevel {
  /** Volume of original sample in each tube at this level, mL. */
  readonly volumeMl: number;
  /** Tubes inoculated at this level. */
  readonly tubes: number;
  /** Tubes that came up positive. */
  readonly positive: number;
}

export interface MostProbableNumber {
  /** Maximum likelihood estimate, organisms per mL of the original sample. */
  readonly perMl: number | null;
  readonly interval: Interval | null;
  /**
   * Rarity of the observed pattern under the fitted model. A very small
   * value means the pattern is improbable even at its own best fit, which
   * usually means a pipetting error rather than an unusual sample.
   */
  readonly patternProbability: number | null;
  readonly warnings: readonly string[];
}

/**
 * Most probable number from a dilution series of replicate tubes.
 *
 * The maximum likelihood estimate solves
 *
 *     Σ gᵢ vᵢ / (1 − e^(−λvᵢ))  =  Σ nᵢ vᵢ
 *
 * with nᵢ tubes of volume vᵢ, gᵢ of them positive. This is the same
 * equation the published MPN tables tabulate; solving it directly removes
 * the interpolation error of reading a table and works for any combination
 * of volumes and tube counts, including ones no table covers.
 *
 * The interval is the asymptotic log-normal one, from the Fisher
 * information. It is the standard choice and it is genuinely approximate:
 * with three tubes per level it understates the width. The method is named
 * in the result so that the approximation travels with the number.
 *
 * Returns `null` for the estimate when all tubes are negative (the sample
 * is below detection) or all are positive (above it). Those are real
 * answers; a finite MPN is not available for either.
 */
export function mostProbableNumber(
  levels: readonly MpnLevel[],
  confidence = 0.95,
): MostProbableNumber {
  if (levels.length === 0) {
    throw new RangeError('An MPN needs at least one dilution level.');
  }
  for (const level of levels) {
    if (!(level.volumeMl > 0)) {
      throw new RangeError('Each level needs a positive volume.');
    }
    if (!Number.isInteger(level.tubes) || level.tubes <= 0) {
      throw new RangeError('Tube counts must be positive integers.');
    }
    if (
      !Number.isInteger(level.positive) ||
      level.positive < 0 ||
      level.positive > level.tubes
    ) {
      throw new RangeError(
        'Positive tubes must be an integer between 0 and the tube count.',
      );
    }
  }

  const totalPositive = levels.reduce((s, l) => s + l.positive, 0);
  const totalTubes = levels.reduce((s, l) => s + l.tubes, 0);
  const warnings: string[] = [];

  const alpha = 1 - confidence;

  if (totalPositive === 0) {
    // P(all negative | lambda) = exp(-lambda * total volume tested), so the
    // bound follows from the TOTAL volume across every tube, not from the
    // largest single one. Testing nine tubes beats testing one of the same
    // size, and the bound has to show that.
    const totalVolume = levels.reduce(
      (sum, level) => sum + level.tubes * level.volumeMl,
      0,
    );
    const detection = -Math.log(alpha) / totalVolume;
    return Object.freeze({
      perMl: null,
      interval: Object.freeze({ low: 0, high: detection, confidence }),
      patternProbability: null,
      warnings: Object.freeze([
        `Every tube is negative, so there is no finite estimate. The result ` +
          `is an upper bound: fewer than ${detection.toPrecision(3)} per mL ` +
          `at ${(confidence * 100).toFixed(0)}% confidence, from the ` +
          `${totalVolume.toPrecision(3)} mL tested in total. To go lower, ` +
          `test more volume, with more tubes or larger ones.`,
      ]),
    });
  }

  if (totalPositive === totalTubes) {
    // P(all positive | lambda) = product over levels of
    // (1 - e^(-lambda v))^n, increasing in lambda. Solve it rather than
    // approximating from the smallest tube: the other levels contribute.
    const allPositiveProbability = (x: number): number => {
      let product = 1;
      for (const level of levels) {
        product *= (-Math.expm1(-x * level.volumeMl)) ** level.tubes;
      }
      return product;
    };
    const smallest = Math.min(...levels.map((l) => l.volumeMl));
    const detection = bisect(
      (x) => allPositiveProbability(x) - alpha,
      1e-12,
      1000 / smallest,
    );
    return Object.freeze({
      perMl: null,
      interval: Object.freeze({
        low: detection,
        high: Number.POSITIVE_INFINITY,
        confidence,
      }),
      patternProbability: null,
      warnings: Object.freeze([
        `Every tube is positive, so there is no finite estimate. The result ` +
          `is a lower bound: more than ${detection.toPrecision(3)} per mL at ` +
          `${(confidence * 100).toFixed(0)}% confidence. Carry the dilution ` +
          `series further.`,
      ]),
    });
  }

  // Score function: zero at the maximum likelihood estimate, decreasing.
  const score = (lambda: number): number => {
    let total = 0;
    for (const level of levels) {
      const exposure = lambda * level.volumeMl;
      // (1 - e^-x) loses precision for small x; expm1 keeps it.
      const denominator = -Math.expm1(-exposure);
      total +=
        (level.positive * level.volumeMl) / denominator -
        level.tubes * level.volumeMl;
    }
    return total;
  };

  const smallestVolume = Math.min(...levels.map((l) => l.volumeMl));
  const upper = 1000 / smallestVolume;
  const lambda = bisect((x) => -score(x), 1e-12, upper);

  // Fisher information for ln(lambda), giving the asymptotic interval.
  let information = 0;
  for (const level of levels) {
    const exposure = lambda * level.volumeMl;
    const denominator = -Math.expm1(-exposure);
    information +=
      (level.tubes * exposure * exposure * Math.exp(-exposure)) / denominator;
  }
  const standardError = information > 0 ? 1 / Math.sqrt(information) : NaN;
  // 1.959964 is the two-sided normal quantile at 95%; scaled for others.
  const z = normalQuantile(1 - (1 - confidence) / 2);

  // Probability of the observed pattern at the fitted lambda, which is the
  // standard check that the series behaved.
  let probability = 1;
  for (const level of levels) {
    const p = -Math.expm1(-lambda * level.volumeMl);
    probability *=
      binomial(level.tubes, level.positive) *
      p ** level.positive *
      (1 - p) ** (level.tubes - level.positive);
  }

  if (probability < 0.01) {
    warnings.push(
      `The observed pattern has a probability of ` +
        `${probability.toExponential(2)} even at its own best-fit density. ` +
        `A pattern this unlikely usually means a pipetting or reading ` +
        `error rather than an unusual sample. Check for a positive tube ` +
        `at a higher dilution than a negative one.`,
    );
  }
  // The caveat is about tubes PER LEVEL, not the total. The classic 3x3
  // series has nine tubes in all and is exactly the design the
  // factor-of-three rule of thumb describes; a threshold on the total
  // would let it through.
  const fewestTubes = Math.min(...levels.map((level) => level.tubes));
  if (fewestTubes <= 3) {
    warnings.push(
      `With ${fewestTubes} tube${fewestTubes === 1 ? '' : 's'} per dilution ` +
        `(${totalTubes} in all) the interval is wide, and the ` +
        `asymptotic approximation used to compute it is itself optimistic. ` +
        `A three-tube MPN is conventionally treated as accurate to a factor ` +
        `of about three; five or ten tubes per level narrow it materially.`,
    );
  }
  warnings.push(
    `The interval is the asymptotic log-normal one from the Fisher ` +
      `information. It is approximate, and it understates the width at ` +
      `small tube counts.`,
  );

  return Object.freeze({
    perMl: lambda,
    interval: Object.freeze({
      low: Number.isFinite(standardError)
        ? lambda * Math.exp(-z * standardError)
        : 0,
      high: Number.isFinite(standardError)
        ? lambda * Math.exp(z * standardError)
        : Number.POSITIVE_INFINITY,
      confidence,
    }),
    patternProbability: probability,
    warnings: Object.freeze(warnings),
  });
}

function binomial(n: number, k: number): number {
  let result = 1;
  for (let i = 1; i <= k; i += 1) result = (result * (n - k + i)) / i;
  return result;
}
